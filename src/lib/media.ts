// Rules for uploaded videos, shared by the browser and the server (pure: no
// provider imports). Design: docs/superpowers/specs/2026-12-22-media-uploads-design.md.
//
// A video is judged by its own first bytes, never by the browser's file type
// or name: a text file renamed .mp4 must not get through. We can't transcode
// or play-test a file, so this only says the container looks like an MP4 or a
// QuickTime movie.

export const MAX_VIDEO_BYTES = 20_971_520;

// One place says "90" so a paid tier can lengthen it later.
export const MEDIA_RETENTION_DAYS = 90;
export const MEDIA_WARNING_DAYS = 14;

export type VideoKind = "mp4" | "mov";

// Major brands of the ISO base media format that browsers treat as MP4. Image
// brands that share the same box ("heic", "avif") are deliberately absent.
const MP4_BRANDS = new Set([
  "isom",
  "iso2",
  "iso4",
  "iso5",
  "iso6",
  "mp41",
  "mp42",
  "avc1",
  "M4V ",
  "dash",
  "MSNV",
  "3gp4",
  "3gp5",
  "3gp6",
  "3g2a",
]);

/** What kind of video these first bytes are (12 are enough), or null. */
export function sniffVideo(head: Uint8Array): VideoKind | null {
  if (head.length < 12) return null;
  const text = (from: number, to: number) =>
    String.fromCharCode(...head.slice(from, to));
  if (text(4, 8) !== "ftyp") return null;
  const brand = text(8, 12);
  if (brand === "qt  ") return "mov";
  return MP4_BRANDS.has(brand) ? "mp4" : null;
}

export function checkVideoUpload(input: {
  bytes: number;
}): { ok: true } | { ok: false; message: string } {
  if (!Number.isInteger(input.bytes) || input.bytes <= 0) {
    return { ok: false, message: "That video is empty. Choose another file." };
  }
  if (input.bytes > MAX_VIDEO_BYTES) {
    return {
      ok: false,
      message: "Videos can be up to 20 MB. Share bigger ones as a link.",
    };
  }
  return { ok: true };
}

export function videoContentType(
  kind: VideoKind,
): "video/mp4" | "video/quicktime" {
  return kind === "mov" ? "video/quicktime" : "video/mp4";
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The day a video that stopped mattering on `from` is deleted. */
export function deletionDate(from: Date): Date {
  return new Date(from.getTime() + MEDIA_RETENTION_DAYS * DAY_MS);
}

/** The day its owner is warned. */
export function warningDate(from: Date): Date {
  return new Date(deletionDate(from).getTime() - MEDIA_WARNING_DAYS * DAY_MS);
}

export function removedAfterWords(): string {
  return `Video removed after ${MEDIA_RETENTION_DAYS} days`;
}
