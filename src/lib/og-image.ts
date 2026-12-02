import { readFile } from "node:fs/promises";

import sharp from "sharp";

// Helpers for social cards drawn with next/og.

// The two faces social cards are drawn with (Bricolage Grotesque for display,
// Inter for text), for next/og's ImageResponse. Used by the creator profile's
// card and the hub page's card.
export async function ogFonts() {
  const [display, text] = await Promise.all([
    readFile(
      new URL("./og-fonts/bricolage-grotesque-600.ttf", import.meta.url),
    ),
    readFile(new URL("./og-fonts/inter-500.ttf", import.meta.url)),
  ]);
  return [
    {
      name: "Bricolage Grotesque",
      data: display,
      weight: 600 as const,
      style: "normal" as const,
    },
    {
      name: "Inter",
      data: text,
      weight: 500 as const,
      style: "normal" as const,
    },
  ];
}

/**
 * Our images are WebP, which the renderer can't decode: fetch one and hand it
 * over as a PNG data URL, or null if it can't be had (the card still renders).
 */
export async function asPngDataUrl(
  url: string | null,
  width: number,
  height: number,
) {
  if (!url) return null;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const png = await sharp(Buffer.from(await response.arrayBuffer()))
      .resize(width, height, { fit: "cover" })
      .png()
      .toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return null;
  }
}
