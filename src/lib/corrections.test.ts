import assert from "node:assert/strict";
import { test } from "node:test";

import {
  correctionKindWords,
  parseCorrectionText,
  parseReturnedAmount,
} from "./corrections.ts";

test("a reason and a reference are trimmed and bounded", () => {
  const ok = parseCorrectionText({
    reason: "  Paystack reversed the transfer  ",
    reference: " TRF_abc ",
  });
  assert.deepEqual(ok, {
    ok: true,
    reason: "Paystack reversed the transfer",
    reference: "TRF_abc",
  });

  const short = parseCorrectionText({ reason: "too short", reference: "ab" });
  assert.equal(short.ok, false);
  if (!short.ok) {
    assert.ok(short.errors.reason);
    assert.ok(short.errors.reference);
  }
  assert.equal(
    parseCorrectionText({ reason: "x".repeat(501), reference: "TRF_abc" }).ok,
    false,
  );
  assert.equal(
    parseCorrectionText({ reason: "x".repeat(10), reference: "r".repeat(101) })
      .ok,
    false,
  );
  assert.equal(
    parseCorrectionText({ reason: "x".repeat(10), reference: "r".repeat(100) })
      .ok,
    true,
  );
});

test("the returned amount lies between the net sent and the gross", () => {
  const payout = { amountKobo: 4_750_000, transferFeeKobo: 7_500 };
  assert.deepEqual(parseReturnedAmount("47,500", payout), {
    ok: true,
    kobo: 4_750_000,
  });
  assert.deepEqual(parseReturnedAmount("47,425", payout), {
    ok: true,
    kobo: 4_742_500,
  });
  assert.equal(parseReturnedAmount("47,424", payout).ok, false);
  assert.equal(parseReturnedAmount("47,501", payout).ok, false);
  assert.equal(parseReturnedAmount("", payout).ok, false);
  assert.equal(parseReturnedAmount("47.5", payout).ok, false);
});

test("each kind has its own words", () => {
  assert.equal(
    correctionKindWords("payout_reversed"),
    "Payout reversed by Paystack",
  );
  assert.equal(
    correctionKindWords("business_wallet_paid_out"),
    "Business wallet paid out by hand",
  );
  assert.equal(correctionKindWords("anything else"), "Correction");
});
