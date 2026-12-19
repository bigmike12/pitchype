import assert from "node:assert/strict";
import { test } from "node:test";

import {
  hostMatches,
  linkHost,
  normalizeDomain,
  verificationRecord,
} from "./domain-verify.ts";

test("the record carries the token", () => {
  assert.equal(verificationRecord("abc"), "pitchype-verification=abc");
});

test("normalizeDomain keeps just the domain", () => {
  assert.equal(
    normalizeDomain("https://www.Example.com/shop?x=1"),
    "example.com",
  );
  assert.equal(normalizeDomain("shop.example.com:8080"), "shop.example.com");
  assert.equal(normalizeDomain("example.com."), "example.com");
});

test("normalizeDomain refuses what isn't a domain", () => {
  for (const bad of [
    "",
    "localhost",
    "example",
    "192.168.0.1",
    "a b.com",
    "-x.com",
    "x..com",
  ]) {
    assert.equal(normalizeDomain(bad), null, bad);
  }
});

test("hostMatches covers subdomains and www, never look-alikes", () => {
  assert.equal(hostMatches("example.com", "example.com"), true);
  assert.equal(hostMatches("www.example.com", "example.com"), true);
  assert.equal(hostMatches("shop.example.com", "example.com"), true);
  assert.equal(hostMatches("notexample.com", "example.com"), false);
  assert.equal(hostMatches("example.com.evil.io", "example.com"), false);
});

test("linkHost reads https links only", () => {
  assert.equal(linkHost("https://Shop.Example.com/a"), "shop.example.com");
  assert.equal(linkHost("http://example.com"), null);
  assert.equal(linkHost("nonsense"), null);
});
