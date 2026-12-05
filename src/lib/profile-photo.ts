// The one pipeline every profile photo, cover and work sample goes through on
// the server. The
// browser shrinks photos before upload too, but that can be skipped, so this
// is the check that counts. Only its output is stored; the upload is dropped.

import sharp, { type ResizeOptions } from "sharp";

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const PHOTO_SIZE = 512;
export const COVER_WIDTH = 1600;
export const COVER_HEIGHT = 900;
// A Hub background: the hero's 4:5 at twice a 30rem column.
export const HUB_BACKGROUND_WIDTH = 1200;
export const HUB_BACKGROUND_HEIGHT = 1500;
export const SAMPLE_EDGE = 1200;
export const THUMBNAIL_EDGE = 800;

// The profile-photos bucket refuses objects over 1MB
// (20261109133550_create_profile_photos_bucket.sql).
export const MAX_STORED_BYTES = 1024 * 1024;

export type ImageKind =
  "photo" | "cover" | "hub_background" | "sample" | "thumbnail";

const RESIZE: Record<ImageKind, ResizeOptions> = {
  photo: {
    width: PHOTO_SIZE,
    height: PHOTO_SIZE,
    fit: "cover",
    position: "centre",
  },
  cover: {
    width: COVER_WIDTH,
    height: COVER_HEIGHT,
    fit: "cover",
    position: "attention",
  },
  // The browser crops it to 4:5 first; centred if that step was skipped.
  hub_background: {
    width: HUB_BACKGROUND_WIDTH,
    height: HUB_BACKGROUND_HEIGHT,
    fit: "cover",
    position: "centre",
  },
  // Keeps the shape; never enlarges a small image.
  sample: {
    width: SAMPLE_EDGE,
    height: SAMPLE_EDGE,
    fit: "inside",
    withoutEnlargement: true,
  },
  // A Hub link's picture: shape kept, cropped on the page.
  thumbnail: {
    width: THUMBNAIL_EDGE,
    height: THUMBNAIL_EDGE,
    fit: "inside",
    withoutEnlargement: true,
  },
};

// Tried in turn until the result fits the bucket; real photos fit at the first.
const QUALITIES = [80, 65, 50];

// Detected from the file's contents, never its name or declared type.
const ACCEPTED_FORMATS = new Set(["jpeg", "png", "webp"]);

// Refuses "decompression bombs": small files that expand to huge images.
export const MAX_INPUT_PIXELS = 50_000_000;

/** True when the file's contents (not its name) are a JPEG, PNG or WebP. */
export async function hasAcceptedFormat(input: Uint8Array): Promise<boolean> {
  try {
    const { format } = await sharp(input, {
      limitInputPixels: MAX_INPUT_PIXELS,
    }).metadata();
    return format !== undefined && ACCEPTED_FORMATS.has(format);
  } catch {
    return false;
  }
}

export type PhotoResult =
  | { ok: true; webp: Buffer }
  | { ok: false; reason: "too_large" | "unsupported" | "unreadable" };

export function processProfilePhoto(input: Uint8Array): Promise<PhotoResult> {
  return processImage(input, "photo");
}

export async function processImage(
  input: Uint8Array,
  kind: ImageKind,
): Promise<PhotoResult> {
  if (input.byteLength > MAX_PHOTO_BYTES) {
    return { ok: false, reason: "too_large" };
  }

  if (!(await hasAcceptedFormat(input))) {
    return { ok: false, reason: "unsupported" };
  }

  try {
    for (const quality of QUALITIES) {
      const webp = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
        // Apply the camera's rotation before the metadata that records it goes.
        .autoOrient()
        .resize(RESIZE[kind])
        // sharp writes no metadata unless asked, so EXIF (GPS, camera) is gone.
        .webp({ quality })
        .toBuffer();
      if (webp.byteLength <= MAX_STORED_BYTES) return { ok: true, webp };
    }
    return { ok: false, reason: "unreadable" };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}

/**
 * The version for a newly stored image. Files are cached for a year under
 * their version, so a version must never come back: counting on from the
 * previous one would reuse 1 after a removal (or an admin's takedown) and
 * show the old picture from caches. Minutes since 1970 always move on, and
 * stay far inside a Postgres integer.
 */
export function nextImageVersion(
  previous: number | null,
  now = new Date(),
): number {
  return Math.max((previous ?? 0) + 1, Math.floor(now.getTime() / 60_000));
}
