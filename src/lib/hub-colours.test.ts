import assert from "node:assert/strict";
import { test } from "node:test";

import {
  checkHubColours,
  contrastRatio,
  hubColourVariables,
  readableTextOn,
} from "./hub.ts";

const good = {
  background: "#1d3fd1",
  text: "#ffffff",
  button: "#f4e7c3",
  buttonText: "#1d3fd1",
};

test("four readable colours are accepted, lowercased", () => {
  const result = checkHubColours({ ...good, background: "#1D3FD1" });
  assert.deepEqual(result, { ok: true, value: good });
});

test("every colour must be a #rrggbb hex", () => {
  for (const bad of ["red", "#fff", "#12345g", "1d3fd1", "", "#1d3fd1 "]) {
    const result = checkHubColours({ ...good, button: bad });
    assert.deepEqual(result, { ok: false, error: "format" }, bad);
  }
});

test("text must reach 4.5:1 on the background", () => {
  const result = checkHubColours({ ...good, text: "#3355dd" });
  assert.deepEqual(result, { ok: false, error: "text_contrast" });
});

test("button text must reach 4.5:1 on the button", () => {
  const result = checkHubColours({ ...good, buttonText: "#e0d3b0" });
  assert.deepEqual(result, { ok: false, error: "button_contrast" });
});

test("the readable text on a colour is white or black, whichever contrasts more", () => {
  assert.equal(readableTextOn("#1d3fd1"), "#ffffff");
  assert.equal(readableTextOn("#f4e7c3"), "#000000");
  assert.equal(readableTextOn("#ffeb3b"), "#000000");
  assert.equal(readableTextOn("#000000"), "#ffffff");
  for (const colour of [
    "#777777",
    "#808080",
    "#ff0000",
    "#00ff00",
    "#0000ff",
  ]) {
    assert.ok(contrastRatio(readableTextOn(colour), colour) >= 4.5, colour);
  }
});

test("the page variables put the button colours on links and the accent", () => {
  const vars = hubColourVariables(good);
  assert.equal(vars["--hub-bg"], "#1d3fd1");
  assert.equal(vars["--hub-ink"], "#ffffff");
  assert.equal(vars["--hub-muted"], "#ffffff");
  assert.equal(vars["--hub-accent"], "#f4e7c3");
  assert.equal(vars["--hub-accent-text"], "#1d3fd1");
  assert.equal(vars["--hub-link-bg"], "#f4e7c3");
  assert.equal(vars["--hub-link-text"], "#1d3fd1");
  assert.equal(vars.background, "#1d3fd1");
});
