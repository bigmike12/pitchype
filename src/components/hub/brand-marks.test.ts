import assert from "node:assert/strict";
import { test } from "node:test";

import { PLATFORMS } from "../../lib/creator-profile.ts";
import { HUB_SOCIAL_LABELS, HUB_SOCIAL_PLATFORMS } from "../../lib/hub.ts";
import { BRAND_MARKS, isBrandName } from "./brand-marks.ts";

const socialBrands = HUB_SOCIAL_PLATFORMS.filter((p) => p !== "website");

test("every marketplace platform and hub social (but the website) has a brand mark", () => {
  for (const name of [...PLATFORMS, ...socialBrands]) {
    assert.ok(isBrandName(name), `${name} has no brand mark`);
    const mark = BRAND_MARKS[name];
    assert.ok(mark.label.length > 0, `${name} has no label`);
    assert.match(mark.path, /^M/, `${name} has no path`);
    assert.ok(mark.background.length > 0 && mark.glyph.length > 0);
  }
});

test("labels match the hub's names for the same platforms", () => {
  for (const platform of socialBrands) {
    assert.equal(BRAND_MARKS[platform].label, HUB_SOCIAL_LABELS[platform]);
  }
});

test("isBrandName refuses unknown names", () => {
  assert.equal(isBrandName("website"), false);
  assert.equal(isBrandName("myspace"), false);
  assert.equal(isBrandName("toString"), false);
});
