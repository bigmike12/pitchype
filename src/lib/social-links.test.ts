import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  instagramShortcode,
  isInstagramLink,
  isYoutubeLink,
  tiktokVideoId,
  youtubeVideoId,
} from "./social-links.ts";

describe("tiktokVideoId", () => {
  it("reads the canonical form", () => {
    assert.equal(
      tiktokVideoId(
        "https://www.tiktok.com/@ada.l_1/video/7301234567890123456",
      ),
      "7301234567890123456",
    );
  });

  it("accepts the mobile host, a trailing slash and a query string", () => {
    assert.equal(tiktokVideoId("https://m.tiktok.com/@ada/video/123/"), "123");
    assert.equal(
      tiktokVideoId("https://tiktok.com/@ada/video/123?lang=en"),
      "123",
    );
    assert.equal(tiktokVideoId("https://WWW.TIKTOK.COM/@ada/video/123"), "123");
  });

  it("does not resolve short links", () => {
    assert.equal(tiktokVideoId("https://vt.tiktok.com/ZSabc/"), null);
  });

  it("refuses other hosts, plain http, non-numeric IDs and missing handles", () => {
    assert.equal(tiktokVideoId("http://www.tiktok.com/@ada/video/123"), null);
    assert.equal(tiktokVideoId("https://www.youtube.com/@ada/video/123"), null);
    assert.equal(tiktokVideoId("https://www.tiktok.com/@ada/video/abc"), null);
    assert.equal(tiktokVideoId("https://www.tiktok.com/video/123"), null);
    assert.equal(tiktokVideoId("not a url"), null);
  });
});

describe("youtubeVideoId", () => {
  const ID = "dQw4w9WgXcQ";

  it("reads every video form", () => {
    for (const url of [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?v=${ID}`,
      `https://m.youtube.com/watch?v=${ID}`,
      `https://youtu.be/${ID}`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://youtube.com/shorts/${ID}`,
      `https://m.youtube.com/shorts/${ID}`,
    ]) {
      assert.equal(youtubeVideoId(url), ID, url);
      assert.equal(isYoutubeLink(url), true, url);
    }
  });

  it("ignores extra parameters and trailing slashes, and the case of the host", () => {
    assert.equal(
      youtubeVideoId(
        `https://www.youtube.com/watch?feature=share&v=${ID}&t=9s`,
      ),
      ID,
    );
    assert.equal(youtubeVideoId(`https://youtu.be/${ID}?si=abc&t=3`), ID);
    assert.equal(youtubeVideoId(`https://youtu.be/${ID}/`), ID);
    assert.equal(youtubeVideoId(`https://www.youtube.com/shorts/${ID}/`), ID);
    assert.equal(youtubeVideoId(`https://WWW.YouTube.COM/watch?v=${ID}`), ID);
  });

  it("keeps the case of the ID", () => {
    assert.equal(youtubeVideoId("https://youtu.be/AbC_-0xYzQq"), "AbC_-0xYzQq");
  });

  it("refuses everything that isn't one video", () => {
    for (const url of [
      `http://www.youtube.com/watch?v=${ID}`,
      `http://youtu.be/${ID}`,
      "https://www.youtube.com/@ada",
      "https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv",
      "https://www.youtube.com/playlist?list=PLabcdefghijk",
      `https://www.youtube.com/watch?list=PLabcdefghijk`,
      "https://www.youtube.com/watch",
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube.com/shorts/${ID}/extra`,
      "https://www.youtube.com/shorts/short",
      "https://www.youtube.com/watch?v=tooshort",
      "https://www.youtube.com/watch?v=waytoolongforanid",
      "https://www.youtube.com/watch?v=bad!chars!!",
      `https://youtube.com.evil.example/watch?v=${ID}`,
      `https://notyoutube.com/watch?v=${ID}`,
      `https://music.youtube.com/watch?v=${ID}`,
      `https://youtu.be.evil.example/${ID}`,
      `https://www.tiktok.com/watch?v=${ID}`,
      "not a url",
    ]) {
      assert.equal(youtubeVideoId(url), null, url);
      assert.equal(isYoutubeLink(url), false, url);
    }
  });
});

describe("instagramShortcode", () => {
  it("reads a reel, a post and an older video link", () => {
    for (const [url, code] of [
      ["https://www.instagram.com/reel/Abc_-1/", "Abc_-1"],
      ["https://instagram.com/reel/Abc_-1", "Abc_-1"],
      ["https://www.instagram.com/p/XyZ/?igsh=1", "XyZ"],
      ["https://WWW.Instagram.COM/p/XyZ/", "XyZ"],
      ["https://www.instagram.com/tv/T1/", "T1"],
    ] as const) {
      assert.equal(instagramShortcode(url), code, url);
      assert.equal(isInstagramLink(url), true, url);
    }
  });

  it("refuses look-alike hosts, plain http and pages that aren't one post", () => {
    for (const url of [
      "https://notinstagram.com/p/abc/",
      "https://instagram.com.evil.com/p/abc/",
      "https://evil.com/instagram.com/p/abc/",
      "https://www.instagram.com/x/instagram.com/p/abc/",
      "https://www.instagram.com/explore/?u=instagram.com/p/abc/",
      "https://l.instagram.com/p/abc/",
      "http://www.instagram.com/p/abc/",
      "https://www.instagram.com/ada.lagos/",
      "https://www.instagram.com/stories/ada/123/",
      "https://www.tiktok.com/p/abc/",
      "not a url",
    ]) {
      assert.equal(instagramShortcode(url), null, url);
      assert.equal(isInstagramLink(url), false, url);
    }
  });
});
