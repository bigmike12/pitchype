import assert from "node:assert/strict";
import { test } from "node:test";

import { ratingRefused, refused } from "./refusal.ts";

test("a rating the caller can't act on (P0002) is no_such_rating", () => {
  assert.deepEqual(
    ratingRefused({ code: "P0002", message: "no data found" }, "rating reply"),
    { ok: false, reason: "no_such_rating" },
  );
  assert.deepEqual(
    ratingRefused({ code: "P0001", message: "reply_closed" }, "rating reply"),
    { ok: false, reason: "reply_closed" },
  );
  assert.throws(
    () => ratingRefused({ code: "08006", message: "lost" }, "rating reply"),
    /rating reply failed \(08006\)/,
  );
});

test("a known P0001 code is a refusal", () => {
  assert.deepEqual(
    refused({ code: "P0001", message: "campaign_full" }, "apply"),
    {
      ok: false,
      reason: "campaign_full",
    },
  );
});

test("only fee_notice_required is a refusal among 22023 errors", () => {
  assert.deepEqual(
    refused({ code: "22023", message: "fee_notice_required" }, "pay"),
    { ok: false, reason: "fee_notice_required" },
  );
  assert.throws(
    () => refused({ code: "22023", message: "invalid_outcome" }, "settle"),
    /settle failed \(22023\)/,
  );
  assert.throws(
    () =>
      refused({ code: "P0001", message: "fee_notice_required_extra" }, "pay"),
    /pay failed/,
  );
});

test("unknown errors throw with the code only", () => {
  assert.throws(
    () =>
      refused({ code: "08006", message: "connection lost: secret" }, "apply"),
    (error: Error) => error.message === "apply failed (08006)",
  );
});
