import assert from "node:assert/strict";
import { test } from "node:test";

import { findOrphans, publicKeysInUse } from "./orphan-media.ts";

const DAY = 24 * 3600 * 1000;
const now = new Date("2026-12-23T12:00:00Z");
const old = new Date(now.getTime() - 3 * DAY);
const fresh = new Date(now.getTime() - 3600 * 1000);

test("public keys in use follow the layout the app writes", () => {
  const keys = publicKeysInUse({
    profiles: [
      { mediaKey: "mk1", photoVersion: 3, coverVersion: null, hubBackgroundVersion: 2 },
      { mediaKey: "mk2", photoVersion: null, coverVersion: 5, hubBackgroundVersion: null },
    ],
    samples: [{ mediaKey: "mk1", id: "s1", imageVersion: 4 }],
    thumbnails: [{ mediaKey: "mk1", linkId: "l1", version: 7 }],
  });
  assert.deepEqual(
    [...keys].sort(),
    [
      "mk1/3.webp",
      "mk1/hub-bg-2.webp",
      "mk1/link-l1-7.webp",
      "mk1/sample-s1-4.webp",
      "mk2/cover-5.webp",
    ],
  );
});

test("a row with no version references no file", () => {
  const keys = publicKeysInUse({
    profiles: [{ mediaKey: "mk", photoVersion: null, coverVersion: null, hubBackgroundVersion: null }],
    samples: [{ mediaKey: "mk", id: "s", imageVersion: null }],
    thumbnails: [{ mediaKey: "mk", linkId: "l", version: null }],
  });
  assert.equal(keys.size, 0);
});

test("an old object no row points to is an orphan", () => {
  const stored = [
    { key: "mk1/3.webp", lastModified: old },
    { key: "mk1/2.webp", lastModified: old },
  ];
  assert.deepEqual(findOrphans(stored, new Set(["mk1/3.webp"]), now), ["mk1/2.webp"]);
});

test("an object uploaded in the last day is never reported", () => {
  const stored = [{ key: "mk1/9.webp", lastModified: fresh }];
  assert.deepEqual(findOrphans(stored, new Set(), now), []);
});

test("everything referenced means no orphans", () => {
  const stored = [{ key: "a", lastModified: old }];
  assert.deepEqual(findOrphans(stored, new Set(["a"]), now), []);
});
