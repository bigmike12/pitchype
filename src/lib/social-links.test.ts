import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { tiktokVideoId } from "./social-links.ts";

describe("tiktokVideoId", () => {
  it("reads the canonical form", () => {
    assert.equal(tiktokVideoId("https://www.tiktok.com/@ada.l_1/video/7301234567890123456"), "7301234567890123456");
  });

  it("accepts the mobile host, a trailing slash and a query string", () => {
    assert.equal(tiktokVideoId("https://m.tiktok.com/@ada/video/123/"), "123");
    assert.equal(tiktokVideoId("https://tiktok.com/@ada/video/123?lang=en"), "123");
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
