import assert from "node:assert/strict";
import { test } from "node:test";

import {
  moveObject,
  videoHead,
  videoObjectSize,
  videoUploadUrl,
  videoUrls,
} from "./media-storage.ts";
import type { ObjectStore } from "./object-store.ts";

/** An in-memory store: just enough behaviour for these functions. */
function memoryStore(initial: Record<string, number[]> = {}) {
  const objects = new Map<string, Uint8Array>(
    Object.entries(initial).map(([key, bytes]) => [key, Uint8Array.from(bytes)]),
  );
  const log: string[] = [];
  const store = {
    async head(_area, key) {
      const object = objects.get(key);
      return object ? { bytes: object.length } : null;
    },
    async getRange(_area, key, length) {
      log.push(`range ${key} ${length}`);
      return objects.get(key)?.slice(0, length) ?? null;
    },
    async copy(_area, from, to) {
      const source = objects.get(from);
      if (!source) throw new Error("copy failed (404)");
      if (objects.has(to)) throw new Error("object already exists");
      objects.set(to, source);
    },
    async remove(_area, keys) {
      for (const key of keys) objects.delete(key);
    },
    async signedPutUrl(_area, key, seconds, options) {
      return `put://${key}?s=${seconds}&t=${options.contentType}&n=${options.bytes}`;
    },
    async signedGetUrl(_area, key, seconds, options) {
      if (key.startsWith("bad")) throw new Error("cannot sign");
      return `get://${key}?s=${seconds}&d=${options?.downloadName ?? ""}`;
    },
  } as Partial<ObjectStore> as ObjectStore;
  return { store, objects, log };
}

test("videoUploadUrl signs the declared size and always video/mp4 for 10 minutes", async () => {
  const { store } = memoryStore();
  assert.equal(
    await videoUploadUrl(store, "campaign", "incoming/a.mp4", 5_000_000),
    "put://incoming/a.mp4?s=600&t=video/mp4&n=5000000",
  );
});

test("videoObjectSize is the stored size, or null when nothing arrived", async () => {
  const { store } = memoryStore({ "a.mp4": [1, 2, 3] });
  assert.equal(await videoObjectSize(store, "campaign", "a.mp4"), 3);
  assert.equal(await videoObjectSize(store, "campaign", "missing.mp4"), null);
});

test("videoHead reads only 12 bytes", async () => {
  const { store, log } = memoryStore({
    "a.mp4": Array.from({ length: 100 }, (_, i) => i),
  });
  const head = await videoHead(store, "campaign", "a.mp4");
  assert.equal(head?.length, 12);
  assert.deepEqual(log, ["range a.mp4 12"]);
});

test("moveObject copies then removes the original", async () => {
  const { store, objects } = memoryStore({ "incoming/a.mp4": [1] });
  await moveObject(store, "campaign", "incoming/a.mp4", "a.mp4");
  assert.equal(objects.has("incoming/a.mp4"), false);
  assert.equal(objects.has("a.mp4"), true);
});

test("moveObject twice leaves one object and no error", async () => {
  const { store, objects } = memoryStore({ "incoming/a.mp4": [1] });
  await moveObject(store, "campaign", "incoming/a.mp4", "a.mp4");
  await moveObject(store, "campaign", "incoming/a.mp4", "a.mp4");
  assert.deepEqual([...objects.keys()], ["a.mp4"]);
});

test("moveObject finishes a move that crashed after the copy", async () => {
  const { store, objects } = memoryStore({
    "incoming/a.mp4": [1],
    "a.mp4": [1],
  });
  await moveObject(store, "campaign", "incoming/a.mp4", "a.mp4");
  assert.deepEqual([...objects.keys()], ["a.mp4"]);
});

test("moveObject says so when neither object exists", async () => {
  const { store } = memoryStore();
  await assert.rejects(
    moveObject(store, "campaign", "incoming/a.mp4", "a.mp4"),
    /copy failed/,
  );
});

test("videoUrls signs a view and a named download, and skips what can't be signed", async () => {
  const { store } = memoryStore();
  const urls = await videoUrls(store, "proof", [
    { path: "o/a.mp4", downloadName: "work.mp4" },
    { path: "bad/b.mp4", downloadName: "x.mp4" },
  ]);
  assert.deepEqual([...urls.keys()], ["o/a.mp4"]);
  assert.equal(urls.get("o/a.mp4")?.view, "get://o/a.mp4?s=600&d=");
  assert.equal(urls.get("o/a.mp4")?.download, "get://o/a.mp4?s=600&d=work.mp4");
});
