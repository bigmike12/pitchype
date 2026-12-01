// The one pipeline every campaign image goes through on the server. The
// browser's file type and size are not trusted: the contents are checked, the
// picture is turned upright, shrunk to 2,000 pixels on its longest side and
// saved as an sRGB JPEG with no metadata (EXIF holds GPS and camera details).
// Only that output is stored; the upload is dropped. Mirrors lib/proof-image.ts.

import sharp from "sharp";

import {
  hasAcceptedFormat,
  MAX_INPUT_PIXELS,
  MAX_PHOTO_BYTES,
} from "./profile-photo.ts";

export const CAMPAIGN_IMAGE_LONGEST_SIDE = 2000;

export type CampaignImageResult =
  { ok: true; jpeg: Buffer } | { ok: false; message: string };

export async function processCampaignImage(
  file: File,
): Promise<CampaignImageResult> {
  if (file.size > MAX_PHOTO_BYTES) {
    return { ok: false, message: "Each image must be 5 MB or smaller." };
  }
  const input = new Uint8Array(await file.arrayBuffer());
  if (!(await hasAcceptedFormat(input))) {
    return {
      ok: false,
      message: "Images must be JPEG, PNG or WebP pictures.",
    };
  }

  try {
    const jpeg = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
      // Apply the camera's rotation before the metadata that records it goes.
      .autoOrient()
      .resize(CAMPAIGN_IMAGE_LONGEST_SIDE, CAMPAIGN_IMAGE_LONGEST_SIDE, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .toColourspace("srgb")
      // JPEG has no transparency; without this a transparent PNG goes black.
      .flatten({ background: "#ffffff" })
      // sharp writes no metadata unless asked, so EXIF is gone.
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();
    // The bucket and the database both stop at 5 MB.
    if (jpeg.byteLength > MAX_PHOTO_BYTES) {
      return {
        ok: false,
        message: "That image is too detailed to store. Try a smaller one.",
      };
    }
    return { ok: true, jpeg };
  } catch {
    return {
      ok: false,
      message: "We couldn’t read that picture. Try another.",
    };
  }
}
