import assert from "node:assert/strict";
import { test } from "node:test";

import { splitRepeated, typedValues } from "./form-data.ts";

test("typedValues trims every value, the first and the repeats", () => {
  const form = new FormData();
  form.append("title", "  A title ");
  form.append("dos", " first ");
  form.append("dos", "  second  ");
  form.append("dos", "third ");
  assert.deepEqual(typedValues(form), {
    title: "A title",
    dos: "first\nsecond\nthird",
  });
});

test("typedValues repeats a name that looks like an Object.prototype key", () => {
  const form = new FormData();
  form.append("constructor", "a");
  form.append("constructor", "b");
  assert.deepEqual(typedValues(form), { constructor: "a\nb" });
});

test("typedValues skips action fields and files", () => {
  const form = new FormData();
  form.append("$ACTION_ID_1", "x");
  form.append("upload", new Blob(["x"]), "x.txt");
  form.append("name", "kept");
  assert.deepEqual(typedValues(form), { name: "kept" });
});

test("splitRepeated gives the rows back, blank rows included", () => {
  const form = new FormData();
  form.append("points", "one");
  form.append("points", "");
  form.append("points", "three");
  assert.deepEqual(splitRepeated(typedValues(form).points), [
    "one",
    "",
    "three",
  ]);
});

test("splitRepeated gives no rows for nothing", () => {
  assert.deepEqual(splitRepeated(undefined), []);
  assert.deepEqual(splitRepeated(""), []);
});
