// One-off: copies every object in the three Supabase Storage buckets to
// Cloudflare R2, under the keys the R2 driver (src/lib/object-store-r2.ts)
// will look for, so flipping STORAGE_PROVIDER to "r2" finds every file.
// The plan and run order are in docs/cloudflare-migration.md, section 2.6.
//
//   Supabase bucket   ->  R2 bucket and key
//   profile-photos    ->  R2_PUBLIC_BUCKET,  <key>
//   work-proof        ->  R2_PRIVATE_BUCKET, work-proof/<key>
//   campaign-files    ->  R2_PRIVATE_BUCKET, campaign-files/<key>
//
//   node --env-file=<env file> scripts/copy-storage-to-r2.mjs            dry run: counts only, nothing written
//   node --env-file=<env file> scripts/copy-storage-to-r2.mjs --apply    copy what is missing
//   node --env-file=<env file> scripts/copy-storage-to-r2.mjs --verify   compare size and SHA-256 of every object
//   add --bucket=profile-photos (or work-proof, campaign-files) to do one bucket
//
// Needs NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY and the six R2_*
// variables from .env.example (R2_PUBLIC_BASE_URL is not used here).
//
// Safe by design:
// - Reads Supabase and writes only R2. It never deletes anything anywhere.
// - Never overwrites: an object already in R2 is skipped, and one that is there
//   with a different size is reported as a conflict and left alone.
// - Repeatable and resumable: run it again after a failure, and once more just
//   after switching providers to catch anything uploaded in between.
// - Prints counts only, never keys: private keys can carry ids.

import { createHash } from "node:crypto";

import { createClient } from "@supabase/supabase-js";
import { AwsClient } from "aws4fetch";

const PAGE = 1000;
const IMMUTABLE = "public, max-age=31536000, immutable";

// Source bucket -> where it goes in R2 (the same mapping as the R2 driver).
const BUCKETS = {
  "profile-photos": { target: "public", prefix: "" },
  "work-proof": { target: "private", prefix: "work-proof/" },
  "campaign-files": { target: "private", prefix: "campaign-files/" },
};

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const verify = args.includes("--verify");
const only = args.find((a) => a.startsWith("--bucket="))?.slice("--bucket=".length);
for (const arg of args) {
  if (!["--apply", "--verify"].includes(arg) && !arg.startsWith("--bucket=")) {
    console.error(`Unknown option ${arg}. Use --apply, --verify and/or --bucket=<name>.`);
    process.exit(1);
  }
}
if (apply && verify) {
  console.error("Use --apply or --verify, not both.");
  process.exit(1);
}
if (only && !BUCKETS[only]) {
  console.error(`--bucket must be one of: ${Object.keys(BUCKETS).join(", ")}.`);
  process.exit(1);
}

const need = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_PUBLIC_BUCKET",
  "R2_PRIVATE_BUCKET",
];
const missing = need.filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(`Missing ${missing.join(", ")} (pass --env-file=<file>).`);
  process.exit(1);
}
const env = process.env;

const local = /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(env.NEXT_PUBLIC_SUPABASE_URL);
console.log(
  `Source: ${local ? "local Supabase" : "REMOTE Supabase project"}. Target: R2 account ${env.R2_ACCOUNT_ID.slice(0, 4)}…. ` +
    `Mode: ${apply ? "COPY" : verify ? "verify (read only)" : "dry run (read only)"}.`,
);

const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false },
});
const aws = new AwsClient({
  accessKeyId: env.R2_ACCESS_KEY_ID,
  secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  service: "s3",
  region: "auto",
});
const endpoint = `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;

function r2Url(target, key) {
  const bucket = target === "public" ? env.R2_PUBLIC_BUCKET : env.R2_PRIVATE_BUCKET;
  return `${endpoint}/${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

async function r2(method, url, options = {}) {
  return aws.fetch(url, { method, ...options });
}

/** Every file in a bucket with its size and type, walking folders. */
async function listAll(bucket) {
  const files = [];
  const walk = async (folder) => {
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await supabase.storage
        .from(bucket)
        .list(folder, { limit: PAGE, offset, sortBy: { column: "name", order: "asc" } });
      if (error) throw new Error(`list ${bucket}: ${error.message}`);
      for (const entry of data) {
        const path = folder ? `${folder}/${entry.name}` : entry.name;
        if (entry.id === null) {
          await walk(path); // a folder
        } else {
          files.push({
            path,
            size: Number(entry.metadata?.size ?? 0),
            type: entry.metadata?.mimetype ?? "application/octet-stream",
            cache: entry.metadata?.cacheControl ?? null,
          });
        }
      }
      if (data.length < PAGE) return;
    }
  };
  await walk("");
  return files;
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function download(bucket, path) {
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error) throw new Error(`download failed: ${error.message}`);
  return new Uint8Array(await data.arrayBuffer());
}

const totals = { found: 0, there: 0, copied: 0, missing: 0, conflict: 0, mismatch: 0, failed: 0 };

for (const [bucket, { target, prefix }] of Object.entries(BUCKETS)) {
  if (only && only !== bucket) continue;
  const files = await listAll(bucket);
  const counts = { found: files.length, there: 0, copied: 0, missing: 0, conflict: 0, mismatch: 0, failed: 0 };

  for (const file of files) {
    const key = `${prefix}${file.path}`;
    try {
      const head = await r2("HEAD", r2Url(target, key));
      if (head.status !== 404 && !head.ok) throw new Error(`R2 lookup failed (${head.status})`);
      const exists = head.ok;
      const r2Size = exists ? Number(head.headers.get("content-length") ?? 0) : null;

      if (verify) {
        if (!exists) counts.missing++;
        else if (r2Size !== file.size) counts.mismatch++;
        else {
          const [a, b] = await Promise.all([
            download(bucket, file.path),
            r2("GET", r2Url(target, key)).then(async (r) => new Uint8Array(await r.arrayBuffer())),
          ]);
          if (sha256(a) === sha256(b)) counts.there++;
          else counts.mismatch++;
        }
      } else if (exists) {
        // Never overwrite. A different size means two versions of one key.
        if (r2Size === file.size) counts.there++;
        else counts.conflict++;
      } else if (!apply) {
        counts.missing++;
      } else {
        const bytes = await download(bucket, file.path);
        const headers = { "Content-Type": file.type, "If-None-Match": "*" };
        const cache = target === "public" ? IMMUTABLE : file.cache;
        if (cache) headers["Cache-Control"] = cache;
        const put = await r2("PUT", r2Url(target, key), { headers, body: bytes });
        if (put.status === 412) counts.there++; // written by someone since the lookup
        else if (!put.ok) throw new Error(`R2 upload failed (${put.status})`);
        else counts.copied++;
      }
    } catch (error) {
      counts.failed++;
      console.error(`  ${bucket}: one object failed: ${error.message}`);
    }
  }

  console.log(
    `${bucket}: ${counts.found} in Supabase` +
      `, ${counts.there} already in R2` +
      (apply ? `, ${counts.copied} copied` : "") +
      (!apply && !verify ? `, ${counts.missing} would be copied` : "") +
      (verify ? `, ${counts.missing} missing, ${counts.mismatch} differ` : "") +
      (counts.conflict ? `, ${counts.conflict} CONFLICT (in R2 with another size, left alone)` : "") +
      (counts.failed ? `, ${counts.failed} FAILED` : "") +
      ".",
  );
  for (const name of Object.keys(totals)) totals[name] += counts[name];
}

const bad = totals.failed + totals.conflict + totals.mismatch + (verify ? totals.missing : 0);
console.log(
  bad === 0
    ? apply
      ? "Done. Run with --verify before switching STORAGE_PROVIDER."
      : verify
        ? "Verified: every object in Supabase is in R2 with the same bytes."
        : "Dry run only. Nothing was written."
    : "Not clean: fix the lines above and run again.",
);
process.exit(bad === 0 ? 0 : 1);
