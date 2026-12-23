import assert from "node:assert/strict";
import { test } from "node:test";

import { REFUSALS, isRefusal, refusalText, type Refusal } from "./refusals.ts";

test("every refusal the database can give has words", () => {
  for (const reason of REFUSALS) {
    assert.ok(refusalText(reason).length > 10, reason);
  }
});

test("only known codes count as refusals", () => {
  assert.equal(isRefusal("campaign_full"), true);
  assert.equal(isRefusal("appeal_too_soon"), true);
  assert.equal(isRefusal("payment_in_progress"), true);
  assert.equal(isRefusal("payment_mismatch"), true);
  assert.equal(isRefusal("not_enough_balance"), true);
  assert.equal(isRefusal("wallet_covers_total"), true);
  assert.equal(isRefusal("release_invalid"), true);
  assert.equal(isRefusal("settle_reason_required"), true);
  assert.equal(isRefusal("fee_notice_required"), true);
  for (const code of [
    "feedback_invalid",
    "no_such_feedback",
    "is_duplicate",
    "main_is_duplicate",
    "has_duplicates",
    "identity_required",
    "already_verified",
    "check_in_review",
    "attempt_limit",
    "screening_hold",
    "no_bank_account",
    "payout_too_small",
    "payout_fee_too_high",
    "payout_not_enough_balance",
    "no_such_payout",
    "payout_not_pending",
    "payout_reason_required",
    "no_rounds_left",
    "review_closed",
    "proof_required",
    "proof_invalid",
    "reasons_required",
    "dispute_open",
    "not_your_file",
    "dispute_not_allowed_yet",
    "dispute_reason_invalid",
    "statement_invalid",
    "no_such_dispute",
    "dispute_closed",
    "kickoff_confirmations_required",
    "checkpoint_evidence_missing",
    "checkpoint_not_yours",
    "checkpoint_closed",
    "hire_not_running",
    "checkpoints_outstanding",
    "final_requirements_missing",
    "not_verified",
    "not_checked",
    "recheck_open",
    "recheck_too_soon",
    "not_party",
    "not_rateable",
    "rating_closed",
    "rating_contact_details",
    "reply_closed",
    "report_open",
    "no_such_rating",
    "rating_not_revealed",
    "no_such_report",
  ]) {
    assert.equal(isRefusal(code), true, code);
  }
  assert.equal(isRefusal("invalid_bank_account"), false);
  assert.equal(isRefusal("invalid_outcome"), false);
  assert.equal(isRefusal("duplicate key value"), false);
});

test("the fee notice refusal tells the business what to tick", () => {
  assert.match(refusalText("fee_notice_required"), /fee/i);
});

test("an escrow that does not match the price points to the money trail", () => {
  assert.equal(isRefusal("escrow_mismatch"), true);
  assert.match(refusalText("escrow_mismatch"), /money trail/);
});

test("the Hype refusals have words", () => {
  for (const code of [
    "debt_outstanding",
    "early_release_blocked",
    "nothing_held",
    "amount_changed",
    "no_debt",
    "nothing_to_pay",
    "block_reason_required",
    "no_such_creator",
    "no_such_hype",
  ]) {
    assert.equal(isRefusal(code), true, code);
  }
});

test("the rate card request refusals have words", () => {
  for (const code of [
    "line_unavailable",
    "request_open",
    "too_many_requests",
    "request_limit_reached",
    "quantity_invalid",
    "brief_invalid",
    "reason_invalid",
    "no_such_request",
    "request_closed",
  ]) {
    assert.equal(isRefusal(code), true, code);
  }
  assert.match(refusalText("request_open"), /already have a request waiting/);
});

test("the rehire offer refusals have words", () => {
  for (const code of [
    "offer_closed",
    "offer_limit_reached",
    "offer_dates_passed",
    "offer_not_allowed",
    "hire_not_rehireable",
    "open_offer_exists",
    "no_such_offer",
    "offer_terms_invalid",
  ]) {
    assert.equal(isRefusal(code), true, code);
  }
});

test("the UGC campaign refusals have words and make no legal claim", () => {
  for (const code of [
    "wrong_campaign_type",
    "ugc_terms_invalid",
    "ugc_terms_incomplete",
    "campaign_not_draft",
    "usage_terms_not_accepted",
    "samples_required",
    "samples_invalid",
  ]) {
    assert.equal(isRefusal(code), true, code);
    assert.doesNotMatch(
      refusalText(code as Refusal),
      /legal|licen[cs]e|binding/i,
    );
  }
  assert.match(refusalText("usage_terms_not_accepted"), /usage terms/);
});

test("rating refusals say what went wrong", () => {
  assert.equal(refusalText("not_party"), "This isn’t your hire.");
  assert.equal(refusalText("not_rateable"), "This hire can’t be rated.");
  assert.equal(
    refusalText("rating_closed"),
    "Ratings for this hire are closed.",
  );
  assert.equal(
    refusalText("rating_contact_details"),
    "Keep contact details out of ratings.",
  );
  assert.equal(
    refusalText("reply_closed"),
    "Replies can be changed for 7 days.",
  );
  assert.equal(
    refusalText("report_open"),
    "You’ve already reported this rating.",
  );
  assert.equal(refusalText("no_such_rating"), "We couldn’t find that rating.");
  assert.match(refusalText("rating_not_revealed"), /revealed/);
  assert.equal(refusalText("no_such_report"), "That report is already closed.");
});

test("the connected account refusals have words", () => {
  for (const reason of ["handle_not_verified", "account_connected_elsewhere"]) {
    assert.ok(isRefusal(reason), reason);
  }
});

test("the post draft refusals have words that say what to do", () => {
  for (const code of [
    "draft_not_approved",
    "drafts_not_required",
    "draft_pending",
    "no_drafts_left",
    "draft_invalid",
    "approval_only",
    "draft_decided",
    "no_such_draft",
    "drafts_not_available",
    "draft_already_approved",
  ] as const) {
    assert.equal(isRefusal(code), true, code);
  }
  assert.match(refusalText("draft_not_approved"), /approved/);
  assert.match(
    refusalText("draft_pending"),
    /still waiting for the business to answer\. If they send it back, you can send another\./,
  );
  assert.doesNotMatch(refusalText("draft_pending"), /once they do/);
  assert.match(
    refusalText("approval_only"),
    /can only be approved\. It can’t be sent back/,
  );
  assert.match(refusalText("drafts_not_available"), /pay-per-click campaigns/);
});

test("contact_details words suit a draft caption as well as a dispute", () => {
  assert.doesNotMatch(refusalText("contact_details"), /disputes/);
});
