import assert from "node:assert/strict";
import { test } from "node:test";

import {
  checkVideoUpload,
  deletionDate,
  MAX_VIDEO_BYTES,
  MEDIA_RETENTION_DAYS,
  MEDIA_WARNING_DAYS,
  removedAfterWords,
  sniffVideo,
  videoContentType,
  warningDate,
} from "./media.ts";

// An ISO base media file starts with a box: 4 bytes of size, "ftyp", then the
// major brand.
const header = (brand: string) =>
  Uint8Array.from([
    0,
    0,
    0,
    0x18,
    ...Buffer.from("ftyp"),
    ...Buffer.from(brand),
    0,
    0,
    0,
    0,
  ]);

test("constants are the owner's numbers", () => {
  assert.equal(MAX_VIDEO_BYTES, 20_971_520);
  assert.equal(MEDIA_RETENTION_DAYS, 90);
  assert.equal(MEDIA_WARNING_DAYS, 14);
});

test("sniffVideo reads an mp4 brand", () => {
  assert.equal(sniffVideo(header("isom")), "mp4");
  assert.equal(sniffVideo(header("mp42")), "mp4");
});

test("sniffVideo reads a quicktime brand as mov", () => {
  assert.equal(sniffVideo(header("qt  ")), "mov");
});

test("sniffVideo refuses a PNG, text renamed .mp4, and short or empty input", () => {
  const png = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
  ]);
  assert.equal(sniffVideo(png), null);
  assert.equal(sniffVideo(Buffer.from("hello, this is just text")), null);
  assert.equal(sniffVideo(new Uint8Array(0)), null);
  assert.equal(sniffVideo(header("isom").slice(0, 8)), null);
});

test("sniffVideo refuses an ftyp box with an unknown brand", () => {
  assert.equal(sniffVideo(header("heic")), null);
});

test("checkVideoUpload accepts exactly 20 MB", () => {
  assert.deepEqual(checkVideoUpload({ bytes: 20_971_520 }), { ok: true });
});

test("checkVideoUpload refuses one byte more and says to share a link", () => {
  const result = checkVideoUpload({ bytes: 20_971_521 });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.message, /link/i);
});

test("checkVideoUpload refuses an empty file", () => {
  assert.equal(checkVideoUpload({ bytes: 0 }).ok, false);
});

test("videoContentType names each kind", () => {
  assert.equal(videoContentType("mp4"), "video/mp4");
  assert.equal(videoContentType("mov"), "video/quicktime");
});

test("deletionDate is 90 days on and warningDate is 14 days before that", () => {
  const from = new Date("2026-01-01T00:00:00Z");
  assert.equal(deletionDate(from).toISOString(), "2026-04-01T00:00:00.000Z");
  assert.equal(warningDate(from).toISOString(), "2026-03-18T00:00:00.000Z");
});

test("removedAfterWords is the line pages show", () => {
  assert.equal(removedAfterWords(), "Video removed after 90 days");
});
