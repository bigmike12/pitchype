import assert from "node:assert/strict";
import { test } from "node:test";

import { safeNext } from "./redirect.ts";

test("a path on this site is kept as given", () => {
  assert.equal(
    safeNext("/creators/ada?line=abc#request"),
    "/creators/ada?line=abc#request",
  );
  assert.equal(safeNext("/home"), "/home");
});

test("anything that could leave the site is refused", () => {
  assert.equal(safeNext("//evil.com"), null);
  assert.equal(safeNext("///evil.com"), null);
  assert.equal(safeNext("/\\evil.com"), null);
  assert.equal(safeNext("\\\\evil.com"), null);
  assert.equal(safeNext("https://evil.com"), null);
  assert.equal(safeNext("http://evil.com/creators/ada"), null);
  assert.equal(safeNext("javascript:alert(1)"), null);
  assert.equal(safeNext("evil.com"), null);
  assert.equal(safeNext("creators/ada"), null);
});

test("encoded slashes that a browser would read as protocol-relative are refused", () => {
  assert.equal(safeNext("/%2F%2Fevil.com"), null);
  assert.equal(safeNext("/%2f/evil.com"), null);
  assert.equal(safeNext("/%5Cevil.com"), null);
  assert.equal(safeNext("/%5cevil.com"), null);
  assert.equal(safeNext("/%09/evil.com"), null);
});

test("empty, missing, long or control-character values are refused", () => {
  assert.equal(safeNext(""), null);
  assert.equal(safeNext(undefined), null);
  assert.equal(safeNext(null), null);
  assert.equal(safeNext("/" + "a".repeat(300)), null);
  assert.equal(safeNext("/" + "a".repeat(299)), "/" + "a".repeat(299));
  assert.equal(safeNext("/creators/ada\nSet-Cookie: x=1"), null);
  assert.equal(safeNext("/creators/ada\r"), null);
  assert.equal(safeNext("/creators/ada\t"), null);
  assert.equal(safeNext("/creators/ada\u0000"), null);
});
