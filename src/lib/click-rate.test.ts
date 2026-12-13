import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CLICK_RATE_MIN_FOLLOWERS,
  CLICK_RATE_MIN_HIRES,
  clickRateLabel,
  clickRateNamed,
  clickRateNote,
  clickRateText,
  type ClickRate,
} from "./click-rate.ts";

const rate = (rateTenths: number | null, hires = 3): ClickRate => ({
  clicks: 140,
  hires,
  followers: 10000,
  rateTenths,
});

test("the figure is worded to one decimal, always plural", () => {
  assert.equal(clickRateText(rate(140)), "14.0 clicks per 1,000 followers");
  assert.equal(clickRateText(rate(5)), "0.5 clicks per 1,000 followers");
  assert.equal(clickRateText(rate(10)), "1.0 clicks per 1,000 followers");
});

test("no figure reads as not enough hires", () => {
  assert.equal(clickRateText(rate(null, 2)), "Not enough hires yet");
});

test("the note counts hires and followers", () => {
  assert.match(clickRateNote(rate(140)), /From 3 settled pay-per-click hires/);
  assert.match(
    clickRateNote(rate(140, 1)),
    /From 1 settled pay-per-click hire(?!s)/,
  );
  assert.match(clickRateNote(rate(140)), /10,000 verified followers/);
  const none = clickRateNote(rate(null, 2));
  assert.match(none, /2 settled pay-per-click hires/);
  assert.match(none, new RegExp(`${CLICK_RATE_MIN_HIRES}`));
});

test("the label has no decoration", () => {
  const label = clickRateLabel(rate(140));
  assert.ok(!label.includes("·") && !label.includes("★"));
  assert.match(label, /14\.0 clicks per 1,000 followers/);
  assert.equal(CLICK_RATE_MIN_FOLLOWERS, 1000);
});

test("fix round 1: exact wording for each case", () => {
  const few: ClickRate = {
    clicks: 10,
    hires: 2,
    followers: 5000,
    rateTenths: null,
  };
  const small: ClickRate = {
    clicks: 10,
    hires: 3,
    followers: 999,
    rateTenths: null,
  };
  assert.equal(clickRateText(few), "Not enough hires yet");
  assert.equal(clickRateLabel(few), "Not enough hires yet");
  assert.equal(
    clickRateNote(few),
    "From 2 settled pay-per-click hires. At least 3 are needed.",
  );
  assert.equal(clickRateText(small), "Not enough followers yet");
  assert.equal(clickRateLabel(small), "Not enough followers yet");
  assert.equal(
    clickRateNote(small),
    "From 3 settled pay-per-click hires. Needs at least 1,000 verified followers.",
  );
  assert.equal(
    clickRateLabel(rate(140)),
    "14.0 clicks per 1,000 followers across hires",
  );
  assert.equal(
    clickRateNote(rate(140)),
    "From 3 settled pay-per-click hires, on 10,000 verified followers.",
  );
});

test("clickRateNamed names the figure and the empty states", () => {
  const name = "Clicks per 1,000 followers";
  assert.equal(clickRateNamed(rate(140), name), `${name}: 14.0`);
  assert.equal(
    clickRateNamed(rate(140), `${name}, all platforms`),
    `${name}, all platforms: 14.0`,
  );
  assert.equal(
    clickRateNamed({ ...rate(140), rateTenths: null, hires: 2 }, name),
    `${name}: not enough hires yet`,
  );
  assert.equal(
    clickRateNamed({ ...rate(140), rateTenths: null, hires: 3 }, name),
    `${name}: not enough followers yet`,
  );
});
