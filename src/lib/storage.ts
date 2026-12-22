import "server-only";

// File storage boundary (CLAUDE.md §2a): the only code that stores, reads or
// deletes files. Where they live (Supabase Storage or Cloudflare R2) is chosen
// by STORAGE_PROVIDER in lib/object-store-select.ts; callers pass a creator's
// media key and a version, or a path, and get a URL or bytes back. See
// docs/PROVIDERS.md and docs/cloudflare-migration.md.

import { registerProofFile } from "@/lib/db/proof-files";
import {
  moveObject,
  videoHead,
  videoObjectSize,
  videoUploadUrl,
  videoUrls,
} from "@/lib/media-storage";
import { getStore, publicObjectUrl } from "@/lib/object-store-select";

// Public pictures are cached for ever: a new version is a new name.
const IMMUTABLE = "public, max-age=31536000, immutable";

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

const publicUrl = (path: string) => publicObjectUrl(path);

async function uploadImage(path: string, webp: Buffer): Promise<void> {
  await (
    await getStore()
  ).put("public", path, webp, {
    contentType: "image/webp",
    cacheControl: IMMUTABLE,
  });
}

async function deleteImage(path: string): Promise<void> {
  await (await getStore()).remove("public", [path]);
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
  const store = await getStore();
  const wanted = new Set(
    keep.map((k) => linkThumbnailPath(mediaKey, k.linkId, k.version)),
  );
  const extra = (await store.list("public", `${mediaKey}/link-`)).filter(
    (path) => !wanted.has(path),
  );
  if (extra.length === 0) return 0;
  await store.remove("public", extra);
  return extra.length;
}

// Proof of work (screenshots) -------------------------------------------------------------------------------------

// Private area ("work-proof" bucket on Supabase). Nothing here is public:
// pages get short-lived signed URLs.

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
  const store = await getStore();
  await store.put("proof", path, webp, { contentType: "image/webp" });
  try {
    return await registerProofFile(ownerId, path, webp.byteLength);
  } catch (registerError) {
    // Don't leave a file nothing points to; the daily clean-up only knows
    // files that have a row.
    await store.remove("proof", [path]);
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
  const store = await getStore();
  await Promise.all(
    paths.map(async (path) => {
      urls.set(path, await store.signedGetUrl("proof", path, PROOF_URL_SECONDS));
    }),
  );
  return urls;
}

/** Deletes screenshots from the bucket (their rows are removed elsewhere). */
export async function deleteProofObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await (await getStore()).remove("proof", paths);
}

// Campaign attachments (PDF brief, reference images) --------------------------------------------------------------

// Private area ("campaign-files" bucket on Supabase). Paths are opaque: a file
// id and an extension, never a user id. Read access is only through signed
// URLs for paths that campaign_attachments() returned. R2 has no per-bucket
// type or size limits, so the checks in lib/campaign-pdf.ts, campaign-image.ts
// and lib/media.ts are the only ones.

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
  // The PDF's size isn't known when the link is made, so only its type is
  // signed in; finishCampaignPdfAction checks the stored size.
  const url = await (
    await getStore()
  ).signedPutUrl("campaign", path, CAMPAIGN_URL_SECONDS, {
    contentType: "application/pdf",
  });
  return { path, url };
}

/**
 * The bytes of an uploaded object, or null when nothing is there. Any other
 * failure (an outage, a timeout) throws: it must not read as "never arrived",
 * because the caller discards an upload that never arrived.
 */
export async function readCampaignUpload(
  path: string,
): Promise<Uint8Array | null> {
  return (await getStore()).get("campaign", path);
}

/** Stores an already-processed PDF or image at `path`. */
export async function saveCampaignFile(
  path: string,
  bytes: Uint8Array,
  contentType: "application/pdf" | "image/jpeg",
): Promise<void> {
  await (await getStore()).put("campaign", path, bytes, { contentType });
}

/** Deletes objects from the bucket (their rows are removed elsewhere). */
export async function deleteCampaignObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await (await getStore()).remove("campaign", paths);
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
  // Same signing as a video's (lib/media-storage.ts). R2 signs without
  // checking the object exists, so a missing file shows as a dead link, not
  // as "missing".
  return videoUrls(await getStore(), "campaign", files);
}

// Videos (docs/superpowers/specs/2026-12-22-media-uploads-design.md) ----------------------------------------------
//
// A video goes browser to storage on a signed link (a Server Action body is
// capped far below 20 MB), is checked by a finish action (size, then the file's
// own first bytes, lib/media.ts), then moved to its final path. Both areas are
// private; pages get 10-minute signed links for paths an authorised read
// returned, never one from a request.

type VideoArea = "campaign" | "proof";

/** The one-time link for the browser's PUT. `bytes` is signed in on R2. */
export async function mediaVideoUploadUrl(
  area: VideoArea,
  path: string,
  bytes: number,
): Promise<string> {
  return videoUploadUrl(await getStore(), area, path, bytes);
}

/** The stored size, or null when nothing arrived. */
export async function mediaObjectSize(
  area: VideoArea,
  path: string,
): Promise<number | null> {
  return videoObjectSize(await getStore(), area, path);
}

/** The first 12 bytes of the stored video, or null when it isn't there. */
export async function mediaObjectHead(
  area: VideoArea,
  path: string,
): Promise<Uint8Array | null> {
  return videoHead(await getStore(), area, path);
}

/** Moves an upload from its incoming path to its final one (safe to repeat). */
export async function moveMediaObject(
  area: VideoArea,
  from: string,
  to: string,
): Promise<void> {
  return moveObject(await getStore(), area, from, to);
}

/** View and download links for videos, valid 10 minutes. */
export async function mediaVideoUrls(
  area: VideoArea,
  files: { path: string; downloadName: string }[],
): Promise<Map<string, { view: string; download: string }>> {
  return videoUrls(await getStore(), area, files);
}

// Business logos (private; the same area as campaign attachments, under logos/) -------------------------------------

/** Stores an already-processed logo (lib/logo-image.ts) at `path`. */
export async function saveLogoObject(path: string, webp: Buffer): Promise<void> {
  await (
    await getStore()
  ).put("campaign", path, webp, { contentType: "image/webp" });
}

/** Deletes a logo object (its row is changed elsewhere). */
export async function deleteLogoObject(path: string): Promise<void> {
  await (await getStore()).remove("campaign", [path]);
}

/** A 10-minute link for each logo path. Pass only paths an authorised read returned. */
export async function logoUrls(paths: string[]): Promise<Map<string, string>> {
  const store = await getStore();
  const urls = new Map<string, string>();
  await Promise.all(
    paths.map(async (path) => {
      urls.set(path, await store.signedGetUrl("campaign", path, CAMPAIGN_URL_SECONDS));
    }),
  );
  return urls;
}
