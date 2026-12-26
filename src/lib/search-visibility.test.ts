import assert from "node:assert/strict";
import { test } from "node:test";

import { hideFromSearch, searchHeaderRules } from "./search-visibility.ts";

test("a copy is hidden only when HIDE_FROM_SEARCH is exactly true", () => {
  assert.equal(hideFromSearch({ HIDE_FROM_SEARCH: "true" }), true);
  assert.equal(hideFromSearch({ HIDE_FROM_SEARCH: "false" }), false);
  assert.equal(hideFromSearch({ HIDE_FROM_SEARCH: "TRUE" }), false);
  assert.equal(hideFromSearch({}), false);
});

test("a hidden copy answers every path with a noindex header", () => {
  const [rule] = searchHeaderRules({ HIDE_FROM_SEARCH: "true" });
  assert.equal(rule.source, "/:path*");
  assert.deepEqual(rule.headers, [
    { key: "X-Robots-Tag", value: "noindex, nofollow" },
  ]);
});

test("the live site adds no noindex header", () => {
  assert.deepEqual(searchHeaderRules({}), []);
});
