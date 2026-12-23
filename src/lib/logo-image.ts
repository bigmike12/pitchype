// A business logo: the middle square of the picture, shrunk to 512 px (never
// enlarged) and saved as WebP with no metadata. Checked on the server like
// every picture: the browser's file type and size are not trusted.

import sharp from "sharp";

import {
  hasAcceptedFormat,
  MAX_INPUT_PIXELS,
  MAX_PHOTO_BYTES,
} from "./profile-photo.ts";

export const LOGO_SIDE = 512;

export type LogoImageResult =
  { ok: true; webp: Buffer } | { ok: false; message: string };

export async function processLogo(file: File): Promise<LogoImageResult> {
  if (file.size > MAX_PHOTO_BYTES) {
    return { ok: false, message: "The logo must be 5 MB or smaller." };
  }
  const input = new Uint8Array(await file.arrayBuffer());
  if (!(await hasAcceptedFormat(input))) {
    return {
      ok: false,
      message: "Logos must be JPEG, PNG or WebP pictures.",
    };
  }

  try {
    const upright = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
      .autoOrient()
      .toBuffer({ resolveWithObject: true });
    const { width, height } = upright.info;
    const side = Math.min(width, height);
    const webp = await sharp(upright.data)
      .extract({
        left: Math.floor((width - side) / 2),
        top: Math.floor((height - side) / 2),
        width: side,
        height: side,
      })
      .resize(LOGO_SIDE, LOGO_SIDE, { withoutEnlargement: true })
      .toColourspace("srgb")
      .webp({ quality: 88 })
      .toBuffer();
    return { ok: true, webp };
  } catch {
    return {
      ok: false,
      message: "We couldn’t read that picture. Try another.",
    };
  }
}
