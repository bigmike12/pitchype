import assert from "node:assert/strict";
import { test } from "node:test";

import {
  isPublicAddress,
  needsThumbnailCheck,
  previewImageFromHtml,
  youtubeThumbnail,
} from "./link-preview.ts";

test("a YouTube video's thumbnail comes from its id, in every address form", () => {
  const hq = "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg";
  assert.equal(
    youtubeThumbnail("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    hq,
  );
  assert.equal(
    youtubeThumbnail("https://youtube.com/watch?v=dQw4w9WgXcQ&t=42"),
    hq,
  );
  assert.equal(
    youtubeThumbnail("https://m.youtube.com/watch?v=dQw4w9WgXcQ"),
    hq,
  );
  assert.equal(youtubeThumbnail("https://youtu.be/dQw4w9WgXcQ?si=abc"), hq);
  assert.equal(
    youtubeThumbnail("https://www.youtube.com/shorts/dQw4w9WgXcQ"),
    hq,
  );
  assert.equal(
    youtubeThumbnail("https://www.youtube.com/live/dQw4w9WgXcQ"),
    hq,
  );
  assert.equal(
    youtubeThumbnail("https://www.youtube.com/embed/dQw4w9WgXcQ"),
    hq,
  );
});

test("a YouTube address without a video, or another site, has no id thumbnail", () => {
  assert.equal(youtubeThumbnail("https://www.youtube.com/@amakacooks"), null);
  assert.equal(youtubeThumbnail("https://www.youtube.com/watch?v=short"), null);
  assert.equal(
    youtubeThumbnail("https://notyoutube.com/watch?v=dQw4w9WgXcQ"),
    null,
  );
  assert.equal(youtubeThumbnail("https://youtu.be.evil.com/dQw4w9WgXcQ"), null);
  assert.equal(youtubeThumbnail("not a url"), null);
});

test("the preview image is the page's og:image, made absolute", () => {
  const html = `<html><head>
    <meta property="og:title" content="Recipe book">
    <meta property="og:image" content="/images/cover.jpg">
  </head><body></body></html>`;
  assert.equal(
    previewImageFromHtml(html, "https://shop.example.com/books/jollof"),
    "https://shop.example.com/images/cover.jpg",
  );
});

test("attribute order, quotes and case don't matter", () => {
  const html = `<HEAD><meta content='https://cdn.example.com/a.png' PROPERTY='og:image'/></HEAD>`;
  assert.equal(
    previewImageFromHtml(html, "https://example.com/"),
    "https://cdn.example.com/a.png",
  );
});

test("og:image:secure_url wins, then og:image, then twitter:image", () => {
  const all = `<meta name="twitter:image" content="https://x.example.com/t.png">
    <meta property="og:image" content="https://x.example.com/o.png">
    <meta property="og:image:secure_url" content="https://x.example.com/s.png">`;
  assert.equal(
    previewImageFromHtml(all, "https://x.example.com/"),
    "https://x.example.com/s.png",
  );
  const twitterOnly = `<meta name="twitter:image" content="https://x.example.com/t.png">`;
  assert.equal(
    previewImageFromHtml(twitterOnly, "https://x.example.com/"),
    "https://x.example.com/t.png",
  );
});

test("HTML entities in the address are decoded", () => {
  const html = `<meta property="og:image" content="https://cdn.example.com/i.jpg?w=1200&amp;h=630">`;
  assert.equal(
    previewImageFromHtml(html, "https://example.com/"),
    "https://cdn.example.com/i.jpg?w=1200&h=630",
  );
});

test("a page with no preview image, or one that isn't https, gives none", () => {
  assert.equal(
    previewImageFromHtml("<html><head></head></html>", "https://a.example/"),
    null,
  );
  assert.equal(
    previewImageFromHtml(
      `<meta property="og:image" content="http://a.example/i.jpg">`,
      "https://a.example/",
    ),
    null,
  );
  assert.equal(
    previewImageFromHtml(
      `<meta property="og:image" content="data:image/png;base64,AAAA">`,
      "https://a.example/",
    ),
    null,
  );
  assert.equal(
    previewImageFromHtml(
      `<meta property="og:image" content="">`,
      "https://a.example/",
    ),
    null,
  );
});

test("public addresses pass; private, local and reserved ones don't", () => {
  for (const ip of ["8.8.8.8", "102.89.32.10", "2606:4700:4700::1111"]) {
    assert.equal(isPublicAddress(ip), true, ip);
  }
  for (const ip of [
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254", // cloud metadata
    "100.64.0.1", // carrier-grade NAT
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fc00::1",
    "fd12:3456::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "ff02::1",
    "not an ip",
  ]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
});

test("a link is looked at when it's new, its address changed, or nothing was found a day ago", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  const url = "https://shop.example.com/book";
  const base = {
    url,
    thumbnailUrl: url,
    version: 1000,
    checkedAt: "2026-12-01T12:00:00Z",
  };
  assert.equal(needsThumbnailCheck(base, now), false, "found, same address");
  assert.equal(
    needsThumbnailCheck(
      { ...base, thumbnailUrl: null, version: null, checkedAt: null },
      now,
    ),
    true,
    "never looked at",
  );
  assert.equal(
    needsThumbnailCheck(
      { ...base, thumbnailUrl: "https://shop.example.com/old" },
      now,
    ),
    true,
    "address changed",
  );
  assert.equal(
    needsThumbnailCheck(
      { ...base, version: null, checkedAt: "2026-12-08T09:00:00Z" },
      now,
    ),
    false,
    "nothing found 3 hours ago: not yet",
  );
  assert.equal(
    needsThumbnailCheck(
      { ...base, version: null, checkedAt: "2026-12-07T11:59:00Z" },
      now,
    ),
    true,
    "nothing found over a day ago: look again",
  );
});
