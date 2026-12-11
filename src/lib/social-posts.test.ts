// Run with: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

import { matchPosts } from "./social-posts.ts";
import type { TikTokVideo } from "./tiktok.ts";

const video: TikTokVideo = {
  id: "7300000000000000001",
  createdAt: new Date("2026-12-01T10:00:00Z"),
  views: 1200,
  likes: 80,
  comments: 6,
  shares: 3,
};
const own = new Map([[video.id, video]]);
const link = `https://www.tiktok.com/@ada/video/${video.id}`;

test("a link to one of the creator's own videos is matched", () => {
  assert.deepEqual(matchPosts([link], own), {
    matched: [{ url: link, video }],
    unmatched: [],
  });
});

test("the same ID on another host is not matched", () => {
  const elsewhere = `https://example.com/@ada/video/${video.id}`;
  assert.deepEqual(matchPosts([elsewhere], own), {
    matched: [],
    unmatched: [elsewhere],
  });
});

test("a video that isn't the creator's is unmatched", () => {
  const other = "https://www.tiktok.com/@bola/video/7300000000000000002";
  assert.deepEqual(matchPosts([other], own), {
    matched: [],
    unmatched: [other],
  });
});

test("a short link is unmatched", () => {
  const short = "https://vt.tiktok.com/ZSabc123/";
  assert.deepEqual(matchPosts([short], own), {
    matched: [],
    unmatched: [short],
  });
});

test("a repeated link counts once", () => {
  const short = "https://vt.tiktok.com/ZSabc123/";
  assert.deepEqual(matchPosts([link, short, link, short], own), {
    matched: [{ url: link, video }],
    unmatched: [short],
  });
});

test("two addresses of one video are matched once, by the first", () => {
  const mobile = `https://m.tiktok.com/@ada/video/${video.id}?is_from_webapp=1`;
  assert.deepEqual(matchPosts([mobile, link], own), {
    matched: [{ url: mobile, video }],
    unmatched: [],
  });
});
