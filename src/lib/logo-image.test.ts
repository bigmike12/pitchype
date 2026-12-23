import assert from "node:assert/strict";
import { test } from "node:test";

import sharp from "sharp";

import { processLogo } from "./logo-image.ts";

const asFile = (data: Uint8Array | string, name = "logo.png") =>
  new File([data as BlobPart], name);

const solid = (width: number, height: number) =>
  sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 200, g: 40, b: 90 },
    },
  });

test("a big wide logo becomes a 512 px square WebP with no metadata", async () => {
  const jpeg = await solid(3000, 2000)
    .withExif({ IFD0: { Make: "PhoneCo" } })
    .jpeg()
    .toBuffer();
  const result = await processLogo(asFile(jpeg, "logo.jpg"));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const meta = await sharp(result.webp).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.width, 512);
  assert.equal(meta.height, 512);
  assert.equal(meta.exif, undefined);
});

test("a small logo is squared but not enlarged", async () => {
  const png = await solid(100, 60).png().toBuffer();
  const result = await processLogo(asFile(png));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const meta = await sharp(result.webp).metadata();
  assert.equal(meta.width, 60);
  assert.equal(meta.height, 60);
});

test("a PDF renamed .png is refused", async () => {
  const result = await processLogo(asFile("%PDF-1.7 not a picture"));
  assert.equal(result.ok, false);
});

test("a logo over 5 MB is refused", async () => {
  const result = await processLogo(
    new File([new Uint8Array(5 * 1024 * 1024 + 1)], "logo.png"),
  );
  assert.equal(result.ok, false);
});
