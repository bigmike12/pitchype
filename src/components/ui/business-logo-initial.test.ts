import assert from "node:assert/strict";
import { test } from "node:test";

import { logoInitial } from "./business-logo-initial.ts";

test("the initial is the first letter of the name, upper-cased", () => {
  assert.equal(logoInitial("acme foods"), "A");
  assert.equal(logoInitial("Zuri Beauty"), "Z");
});

test("spaces and punctuation in front are skipped", () => {
  assert.equal(logoInitial("  the bakery"), "T");
  assert.equal(logoInitial("“Quote” Co"), "Q");
  assert.equal(logoInitial("& Sons"), "S");
});

test("a digit counts as a first character", () => {
  assert.equal(logoInitial("360 Media"), "3");
});

test("an accented or non-Latin first letter is kept whole", () => {
  assert.equal(logoInitial("élan"), "É");
  assert.equal(logoInitial("Ọlá Stores"), "Ọ");
});

test("a name with no letter or digit still gives a character", () => {
  assert.equal(logoInitial(""), "?");
  assert.equal(logoInitial("   "), "?");
  assert.equal(logoInitial("&&&"), "?");
});
