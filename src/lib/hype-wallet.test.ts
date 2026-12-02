import assert from "node:assert/strict";
import { test } from "node:test";

import {
  debtOutstandingText,
  earlyReleaseLine,
  hypeStatusWords,
} from "./hype-wallet.ts";

test("the payout refusal for debt says how much is owed", () => {
  assert.equal(
    debtOutstandingText(87850),
    "You owe ₦878.50 from a reversed Hype. Clear it first.",
  );
});

test("the early-release line gives what's held and what they'd get", () => {
  assert.equal(
    earlyReleaseLine({ heldKobo: 237500, releasedKobo: 230375 }),
    "₦2,375 is on hold. Release it now for ₦2,303.75.",
  );
});

test("each status has words", () => {
  assert.equal(hypeStatusWords("held", false), "On hold");
  assert.equal(
    hypeStatusWords("held", true),
    "On hold while the fan’s bank checks it",
  );
  assert.equal(hypeStatusWords("cleared", false), "Available");
  assert.equal(hypeStatusWords("released_early", false), "Released early");
  assert.equal(
    hypeStatusWords("reversed", false),
    "Reversed by the fan’s bank",
  );
});
