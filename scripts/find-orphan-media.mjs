// Read-only: lists stored files in R2 that no database row points to, for
// example after a delete that failed once its row was already gone. It never
// deletes anything; removing what it finds is a separate, deliberate step.
//
//   node --env-file=<env file> scripts/find-orphan-media.mjs            counts only
//   node --env-file=<env file> scripts/find-orphan-media.mjs --list     also print the keys
//
// Needs NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY and the R2_* variables.
// An object uploaded in the last day is never reported: an upload lands before
// its row is saved, so a young "orphan" may just be in flight.
//
// Keys are printed only with --list: private ones are opaque ids but still
// belong to people's files.

import { createClient } from "@supabase/supabase-js";
import { AwsClient } from "aws4fetch";

import { findOrphans, publicKeysInUse } from "../src/lib/orphan-media.ts";

const list = process.argv.includes("--list");
for (const arg of process.argv.slice(2)) {
  if (arg !== "--list") {
    console.error(`Unknown option ${arg}. Use --list.`);
    process.exit(1);
  }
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
const PAGE = 1000;

/** Every row of a table, a page at a time. */
async function all(table, columns) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

const xml = (text, tag) => [...text.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, "g"))].map((m) => m[1]);
const unescape = (s) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** Every object in a bucket with when it was last written. */
async function listBucket(bucket) {
  const objects = [];
  let token = null;
  do {
    const url = new URL(`${endpoint}/${bucket}`);
    url.searchParams.set("list-type", "2");
    if (token) url.searchParams.set("continuation-token", token);
    const response = await aws.fetch(url, { method: "GET" });
    if (!response.ok) throw new Error(`R2 list failed (${response.status})`);
    const body = await response.text();
    const keys = xml(body, "Key").map(unescape);
    const times = xml(body, "LastModified");
    keys.forEach((key, i) => objects.push({ key, lastModified: new Date(times[i]) }));
    token = xml(body, "IsTruncated")[0] === "true" ? (xml(body, "NextContinuationToken")[0] ?? null) : null;
  } while (token);
  return objects;
}

const now = new Date();

// The public bucket: creator pictures, keyed by media key and version.
const profiles = await all("influencer_profiles", "user_id, media_key, photo_version, cover_version, hub_background_version");
const keyOf = new Map(profiles.map((p) => [p.user_id, p.media_key]));
const samples = await all("portfolio_samples", "id, user_id, image_version");
const links = await all("hub_links", "id, user_id");
const linkOwner = new Map(links.map((l) => [l.id, l.user_id]));
const thumbs = await all("hub_link_thumbnails", "link_id, version");

const inUsePublic = publicKeysInUse({
  profiles: profiles.map((p) => ({
    mediaKey: p.media_key,
    photoVersion: p.photo_version,
    coverVersion: p.cover_version,
    hubBackgroundVersion: p.hub_background_version,
  })),
  samples: samples.flatMap((s) =>
    keyOf.has(s.user_id) ? [{ mediaKey: keyOf.get(s.user_id), id: s.id, imageVersion: s.image_version }] : [],
  ),
  thumbnails: thumbs.flatMap((t) => {
    const mediaKey = keyOf.get(linkOwner.get(t.link_id));
    return mediaKey ? [{ mediaKey, linkId: t.link_id, version: t.version }] : [];
  }),
});

// The private bucket: campaign files and logos, and work proof, each under its prefix.
const campaignFiles = await all("campaign_files", "path");
const logos = await all("business_profiles", "logo_path");
const proofFiles = await all("proof_files", "path");
const inUsePrivate = new Set([
  ...campaignFiles.map((f) => `campaign-files/${f.path}`),
  ...logos.filter((b) => b.logo_path).map((b) => `campaign-files/${b.logo_path}`),
  ...proofFiles.map((f) => `work-proof/${f.path}`),
]);

const results = [
  ["public bucket", await listBucket(env.R2_PUBLIC_BUCKET), inUsePublic],
  ["private bucket", await listBucket(env.R2_PRIVATE_BUCKET), inUsePrivate],
];

let total = 0;
for (const [name, stored, inUse] of results) {
  const orphans = findOrphans(stored, inUse, now);
  total += orphans.length;
  console.log(`${name}: ${stored.length} stored, ${orphans.length} not referenced by any row.`);
  if (list) for (const key of orphans) console.log(`  ${key}`);
}
console.log(total === 0 ? "No orphans found." : "Read-only: nothing was deleted.");
