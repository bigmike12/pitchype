import assert from "node:assert/strict";
import { test } from "node:test";

import sharp from "sharp";

import { processCampaignImage } from "./campaign-image.ts";

const asFile = (data: Uint8Array | string, name = "pic.png") =>
  new File([data as BlobPart], name);

const solid = (width: number, height: number) =>
  sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 20, g: 120, b: 200 },
    },
  });

test("a big picture is stored as a 2,000 px JPEG with no metadata", async () => {
  const png = await solid(4000, 3000)
    .withExif({ IFD0: { Make: "PhoneCo" } })
    .png()
    .toBuffer();
  const result = await processCampaignImage(asFile(png));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const meta = await sharp(result.jpeg).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, 2000);
  assert.equal(meta.height, 1500);
  assert.equal(meta.exif, undefined);
});

test("a small picture is not enlarged", async () => {
  const webp = await solid(300, 200).webp().toBuffer();
  const result = await processCampaignImage(asFile(webp, "pic.webp"));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const meta = await sharp(result.jpeg).metadata();
  assert.deepEqual([meta.width, meta.height], [300, 200]);
});

test("a file that is not a picture is refused", async () => {
  const result = await processCampaignImage(asFile("not a picture"));
  assert.deepEqual(result, {
    ok: false,
    message: "Images must be JPEG, PNG or WebP pictures.",
  });
});

test("a picture with too many pixels is refused", async () => {
  const png = await solid(9000, 9000).png({ compressionLevel: 9 }).toBuffer();
  const result = await processCampaignImage(asFile(png));
  assert.equal(result.ok, false);
});

test("a file over 5 MB is refused", async () => {
  const result = await processCampaignImage(
    asFile(new Uint8Array(5 * 1024 * 1024 + 1)),
  );
  assert.deepEqual(result, {
    ok: false,
    message: "Each image must be 5 MB or smaller.",
  });
});

test("a transparent PNG gets a white background, not black", async () => {
  const png = await sharp({
    create: {
      width: 20,
      height: 20,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .png()
    .toBuffer();
  const result = await processCampaignImage(asFile(png));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const { data } = await sharp(result.jpeg)
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (const channel of [data[0], data[1], data[2]]) {
    assert.ok(channel >= 250, `channel was ${channel}`);
  }
});
