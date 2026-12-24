import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ALERT_KINDS,
  alertWords,
  currencyMismatchDetail,
  isAlertKind,
  jobFailedDetail,
  paymentReviewDetail,
  reconciliationDetail,
} from "./admin-alerts.ts";

test("every kind has words an admin can act on", () => {
  for (const kind of ALERT_KINDS) {
    const words = alertWords(kind);
    assert.ok(words.title.length > 0, kind);
    assert.ok(words.help.length > 0, kind);
    assert.ok(
      words.href === "/admin" || words.href.startsWith("/admin/"),
      kind,
    );
    assert.ok(words.linkLabel.length > 0, kind);
  }
});

test("an unknown kind still reads, and isAlertKind says it isn't one of ours", () => {
  assert.equal(isAlertKind("payment_needs_review"), true);
  assert.equal(isAlertKind("made_up"), false);
  assert.equal(alertWords("made_up").title, "Something needs a look");
});

test("the stored details are our own words, from safe parts only", () => {
  assert.equal(
    currencyMismatchDetail("usd"),
    "Paid in USD. Pitchype takes naira only, so nothing was recorded.",
  );
  // Anything that isn't a plain three-letter code is not echoed.
  assert.ok(!currencyMismatchDetail("<script>").includes("script"));
  assert.ok(!paymentReviewDetail("a@b.com secret").includes("a@b.com"));
  assert.ok(
    paymentReviewDetail("payment_total_wrong").includes("payment_total_wrong"),
  );
});

test("a reconciliation detail names the day and what differed", () => {
  assert.equal(
    reconciliationDetail({
      day: "2026-12-18",
      differenceKobo: -250,
      ledgerBalanced: true,
    }),
    "Checked 2026-12-18. Paystack and the ledger differed by ₦2.50.",
  );
  assert.equal(
    reconciliationDetail({
      day: "2026-12-18",
      differenceKobo: 0,
      ledgerBalanced: false,
    }),
    "Checked 2026-12-18. The ledger’s accounts don’t sum to zero.",
  );
  assert.equal(
    reconciliationDetail({
      day: "2026-12-18",
      differenceKobo: 1_000_000,
      ledgerBalanced: false,
    }),
    "Checked 2026-12-18. Paystack and the ledger differed by ₦10,000. The ledger’s accounts don’t sum to zero.",
  );
});

test("a failed job's detail names the job and step, and nothing else", () => {
  assert.equal(isAlertKind("job_failed"), true);
  assert.equal(
    jobFailedDetail("money-checks", "hypes"),
    "The money-checks job couldn’t finish this step: hypes.",
  );
  assert.equal(
    jobFailedDetail("social-reads", null),
    "The social-reads job stopped before it finished.",
  );
});
