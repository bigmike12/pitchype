import "server-only";

// File storage boundary (CLAUDE.md §2a): the only code that knows photos live
// in Supabase Storage. Moving to S3, R2 or a disk means rewriting this file;
// callers pass a creator's media key and a version and get a URL back. See
// docs/PROVIDERS.md.

import { registerProofFile } from "@/lib/db/proof-files";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseEnv } from "@/lib/supabase/env";

// Created by supabase/migrations/20261109133550_create_profile_photos_bucket.sql.
const BUCKET = "profile-photos";

// Each creator's pictures sit in a folder named by their media key
// (influencer_profiles.media_key), a random id that is not their user id, so
// public image addresses don't carry user ids (migration 20261127100200).
// A new version gets a new name, so an image's URL never changes content and
// can be cached for good.
const photoPath = (mediaKey: string, version: number) =>
  `${mediaKey}/${version}.webp`;
const coverPath = (mediaKey: string, version: number) =>
  `${mediaKey}/cover-${version}.webp`;
const samplePath = (mediaKey: string, sampleId: string, version: number) =>
  `${mediaKey}/sample-${sampleId}-${version}.webp`;

function publicUrl(path: string): string {
  const { url } = supabaseEnv();
  return `${url}/storage/v1/object/public/${BUCKET}/${path}`;
}

async function uploadImage(path: string, webp: Buffer): Promise<void> {
  const { error } = await createAdminClient()
    .storage.from(BUCKET)
    .upload(path, webp, {
      contentType: "image/webp",
      cacheControl: "31536000",
      upsert: false,
    });
  if (error) throw new Error(`image upload failed: ${error.message}`);
}

async function deleteImage(path: string): Promise<void> {
  const { error } = await createAdminClient()
    .storage.from(BUCKET)
    .remove([path]);
  if (error) throw new Error(`image delete failed: ${error.message}`);
}

export function profilePhotoUrl(
  mediaKey: string,
  version: number | null,
): string | null {
  return version === null ? null : publicUrl(photoPath(mediaKey, version));
}

/** Stores an already-processed photo (lib/profile-photo.ts). */
export function saveProfilePhoto(
  mediaKey: string,
  version: number,
  webp: Buffer,
): Promise<void> {
  return uploadImage(photoPath(mediaKey, version), webp);
}

export function deleteProfilePhoto(
  mediaKey: string,
  version: number,
): Promise<void> {
  return deleteImage(photoPath(mediaKey, version));
}

// Covers and work samples live in the same public bucket, beside the photo.

export function coverUrl(
  mediaKey: string,
  version: number | null,
): string | null {
  return version === null ? null : publicUrl(coverPath(mediaKey, version));
}

export function saveCover(
  mediaKey: string,
  version: number,
  webp: Buffer,
): Promise<void> {
  return uploadImage(coverPath(mediaKey, version), webp);
}

export function deleteCover(mediaKey: string, version: number): Promise<void> {
  return deleteImage(coverPath(mediaKey, version));
}

export function sampleUrl(
  mediaKey: string,
  sampleId: string,
  version: number,
): string {
  return publicUrl(samplePath(mediaKey, sampleId, version));
}

export function saveSampleImage(
  mediaKey: string,
  sampleId: string,
  version: number,
  webp: Buffer,
): Promise<void> {
  return uploadImage(samplePath(mediaKey, sampleId, version), webp);
}

export function deleteSampleImage(
  mediaKey: string,
  sampleId: string,
  version: number,
): Promise<void> {
  return deleteImage(samplePath(mediaKey, sampleId, version));
}

// A Hub background (the hero's tall picture) sits beside the cover.

const hubBackgroundPath = (mediaKey: string, version: number) =>
  `${mediaKey}/hub-bg-${version}.webp`;

export function hubBackgroundUrl(
  mediaKey: string,
  version: number | null,
): string | null {
  return version === null
    ? null
    : publicUrl(hubBackgroundPath(mediaKey, version));
}

export function saveHubBackground(
  mediaKey: string,
  version: number,
  webp: Buffer,
): Promise<void> {
  return uploadImage(hubBackgroundPath(mediaKey, version), webp);
}

export function deleteHubBackground(
  mediaKey: string,
  version: number,
): Promise<void> {
  return deleteImage(hubBackgroundPath(mediaKey, version));
}

// Hub link thumbnails (lib/link-thumbnails.ts) sit in the same folder too.

const linkThumbnailPath = (mediaKey: string, linkId: string, version: number) =>
  `${mediaKey}/link-${linkId}-${version}.webp`;

export function linkThumbnailUrl(
  mediaKey: string,
  linkId: string,
  version: number,
): string {
  return publicUrl(linkThumbnailPath(mediaKey, linkId, version));
}

export function saveLinkThumbnail(
  mediaKey: string,
  linkId: string,
  version: number,
  webp: Buffer,
): Promise<void> {
  return uploadImage(linkThumbnailPath(mediaKey, linkId, version), webp);
}

export function deleteLinkThumbnail(
  mediaKey: string,
  linkId: string,
  version: number,
): Promise<void> {
  return deleteImage(linkThumbnailPath(mediaKey, linkId, version));
}

/**
 * Deletes a creator's link thumbnails that belong to none of `keep` (link id
 * and version pairs): pictures of links they've removed. Returns how many.
 */
export async function deleteOtherLinkThumbnails(
  mediaKey: string,
  keep: { linkId: string; version: number }[],
): Promise<number> {
  const storage = createAdminClient().storage.from(BUCKET);
  const { data, error } = await storage.list(mediaKey, {
    search: "link-",
    limit: 1000,
  });
  if (error) throw new Error(`image list failed: ${error.message}`);
  const wanted = new Set(
    keep.map((k) => linkThumbnailPath(mediaKey, k.linkId, k.version)),
  );
  const extra = data
    .map((file) => `${mediaKey}/${file.name}`)
    .filter(
      (path) => path.startsWith(`${mediaKey}/link-`) && !wanted.has(path),
    );
  if (extra.length === 0) return 0;
  const removed = await storage.remove(extra);
  if (removed.error) {
    throw new Error(`image delete failed: ${removed.error.message}`);
  }
  return extra.length;
}

// Proof of work (screenshots) -------------------------------------------------------------------------------------

// Private bucket, created by supabase/migrations/20261117100000_create_submissions.sql.
// Nothing here is public: pages get short-lived signed URLs.
const PROOF_BUCKET = "work-proof";

// Long enough to read a page and open a picture, short enough that a copied
// link soon stops working.
const PROOF_URL_SECONDS = 10 * 60;

/**
 * Stores an already-processed screenshot (lib/proof-image.ts) at
 * `<owner id>/<uuid>.webp` and registers it for that owner; returns the proof
 * file's id, which submitting work or a dispute statement then attaches.
 * Screenshots of one form are ordered by when they were registered, so the
 * caller uploads them one after another.
 */
export async function saveProofFile(
  ownerId: string,
  webp: Buffer,
): Promise<string> {
  const path = `${ownerId}/${crypto.randomUUID()}.webp`;
  const bucket = createAdminClient().storage.from(PROOF_BUCKET);
  const { error } = await bucket.upload(path, webp, {
    contentType: "image/webp",
    upsert: false,
  });
  if (error) throw new Error(`proof upload failed: ${error.message}`);
  try {
    return await registerProofFile(ownerId, path, webp.byteLength);
  } catch (registerError) {
    // Don't leave a file nothing points to; the daily clean-up only knows
    // files that have a row.
    await bucket.remove([path]);
    throw registerError;
  }
}

/**
 * A signed URL for each path that could be signed, valid for 10 minutes.
 * Signing skips row level security, so pass only paths read back through the
 * signed-in person's own session client (which RLS has already filtered),
 * never a path that came from a request.
 */
export async function proofFileUrls(
  paths: string[],
): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  if (paths.length === 0) return urls;
  const { data, error } = await createAdminClient()
    .storage.from(PROOF_BUCKET)
    .createSignedUrls(paths, PROOF_URL_SECONDS);
  if (error) throw new Error(`proof urls failed: ${error.message}`);
  for (const entry of data) {
    if (entry.path && entry.signedUrl) urls.set(entry.path, entry.signedUrl);
  }
  return urls;
}

/** Deletes screenshots from the bucket (their rows are removed elsewhere). */
export async function deleteProofObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const { error } = await createAdminClient()
    .storage.from(PROOF_BUCKET)
    .remove(paths);
  if (error) throw new Error(`proof delete failed: ${error.message}`);
}

// Campaign attachments (PDF brief, reference images) --------------------------------------------------------------

// Private bucket, created by supabase/migrations/20261206100000_campaign_attachments.sql
// (5 MB limit, PDF and JPEG only). Paths are opaque: a file id and an
// extension, never a user id. Read access is only through signed URLs for
// paths that campaign_attachments() returned.
const CAMPAIGN_BUCKET = "campaign-files";

// Same reasoning as proof screenshots.
const CAMPAIGN_URL_SECONDS = 10 * 60;

/**
 * A one-time URL the browser PUTs a PDF to, straight into storage, so the file
 * never passes through a Server Action body (which is capped well below 5 MB).
 * The object lands at `incoming/<id>.pdf` and is checked and moved by
 * finishCampaignPdfAction before anyone can see it.
 */
export async function campaignPdfUploadUrl(
  fileId: string,
): Promise<{ path: string; url: string }> {
  const path = `incoming/${fileId}.pdf`;
  const { data, error } = await createAdminClient()
    .storage.from(CAMPAIGN_BUCKET)
    .createSignedUploadUrl(path);
  if (error) throw new Error(`campaign upload url failed: ${error.message}`);
  return { path, url: data.signedUrl };
}

/**
 * The bytes of an uploaded object, or null when nothing is there. Any other
 * failure (an outage, a timeout) throws: it must not read as "never arrived",
 * because the caller discards an upload that never arrived.
 */
export async function readCampaignUpload(
  path: string,
): Promise<Uint8Array | null> {
  const { data, error } = await createAdminClient()
    .storage.from(CAMPAIGN_BUCKET)
    .download(path);
  if (error) {
    // Supabase answers a missing object with statusCode "404"; a missing
    // bucket is the same code but a setup fault, not a missing upload.
    const status = "statusCode" in error ? error.statusCode : undefined;
    if (status === "404" && !/bucket/i.test(error.message)) return null;
    throw new Error(`campaign upload read failed: ${error.message}`);
  }
  return new Uint8Array(await data.arrayBuffer());
}

/** Stores an already-processed PDF or image at `path`. */
export async function saveCampaignFile(
  path: string,
  bytes: Uint8Array,
  contentType: "application/pdf" | "image/jpeg",
): Promise<void> {
  const { error } = await createAdminClient()
    .storage.from(CAMPAIGN_BUCKET)
    .upload(path, bytes, { contentType, upsert: false });
  if (error) throw new Error(`campaign upload failed: ${error.message}`);
}

/** Deletes objects from the bucket (their rows are removed elsewhere). */
export async function deleteCampaignObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const { error } = await createAdminClient()
    .storage.from(CAMPAIGN_BUCKET)
    .remove(paths);
  if (error) throw new Error(`campaign delete failed: ${error.message}`);
}

/**
 * Two signed URLs per path, valid for 10 minutes: one to view in the browser
 * and one that downloads under `downloadName`. A file that can't be signed is
 * left out of the map (the caller shows it as missing), so one bad object
 * never takes a whole page down; only a count is logged. Signing skips row
 * level security, so pass only paths read back from campaign_attachments()
 * through the signed-in person's session client, never a path from a request.
 */
export async function campaignFileUrls(
  files: { path: string; downloadName: string }[],
): Promise<Map<string, { view: string; download: string }>> {
  const urls = new Map<string, { view: string; download: string }>();
  const bucket = createAdminClient().storage.from(CAMPAIGN_BUCKET);
  let unsigned = 0;
  for (const file of files) {
    const [view, download] = await Promise.all([
      bucket.createSignedUrl(file.path, CAMPAIGN_URL_SECONDS),
      bucket.createSignedUrl(file.path, CAMPAIGN_URL_SECONDS, {
        download: file.downloadName,
      }),
    ]);
    if (view.error || download.error) {
      unsigned += 1;
      continue;
    }
    urls.set(file.path, {
      view: view.data.signedUrl,
      download: download.data.signedUrl,
    });
  }
  if (unsigned > 0) console.error(`campaign file urls failed for ${unsigned}`);
  return urls;
}
