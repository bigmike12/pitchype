import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  DEFAULT_EMAIL_PREFERENCES,
  EMAIL_POLICY,
  parseEmailPreferences,
  wantsEmail,
} from "./notification-email.ts";
import { describeNotification } from "./notifications.ts";

const ALL_OFF = {
  applications: false,
  campaigns: false,
  messages: false,
  hypes: false,
};
const ALL_EMAILS_ON = {
  applications: true,
  campaigns: true,
  messages: true,
  hypes: true,
};

const describes = (kind: string) =>
  describeNotification(
    {
      id: "n1",
      kind,
      data: {},
      occurredAt: "2026-11-18T10:00:00Z",
      readAt: null,
    },
    "business",
  ) !== null;

// The kinds describeNotification names in its case labels, read from the
// source so a new kind added there without a policy here fails this test.
const handledKinds = [
  ...readFileSync(
    new URL("./notifications.ts", import.meta.url),
    "utf8",
  ).matchAll(/case "([a-z_]+)":/g),
].map((match) => match[1]);

test("every kind describeNotification handles has a policy", () => {
  assert.ok(handledKinds.length > 20);
  for (const kind of handledKinds) {
    assert.ok(kind in EMAIL_POLICY, `${kind} has no email policy`);
  }
});

test("every kind with a policy is handled by describeNotification", () => {
  for (const kind of Object.keys(EMAIL_POLICY)) {
    assert.ok(describes(kind), `${kind} is not handled`);
  }
});

test("money and deadline kinds always send", () => {
  const always = [
    "hire_funded",
    "engagement_settled",
    "payout_paid",
    "payout_failed",
    "payout_reversed",
    "wallet_paid_out",
    "payout_rejected",
    "payment_stranded",
    "review_reminder",
    "work_submitted",
    "submission_denied",
    "dispute_opened",
    "hire_lapsed",
    "application_hired",
    "campaign_taken_down",
    "verification_approved",
    "profile_hidden",
    "portfolio_sample_hidden",
    "cover_removed",
    "hub_background_removed",
    "campaign_attachment_removed",
    "appeal_answered",
    "click_cap_reached",
    "click_hold_started",
    "checkpoint_reminder",
    "checkpoint_overdue",
    "checkpoint_warning",
    "checkpoint_dispute_available",
    "clicks_stopped",
    "identity_verified",
    "identity_failed",
    "identity_needs_review",
    "feedback_shipped",
    "hype_reversed",
    "hype_debt_cleared",
    "rate_request_received",
    "rate_request_accepted",
    "rate_request_declined",
    "rate_request_lapsed",
    "rehire_offer_received",
    "rehire_offer_accepted",
    "rehire_offer_declined",
    "rehire_offer_lapsed",
    "audience_flagged",
    "audience_cleared",
    "audience_recheck_done",
    "rating_hidden",
    "media_expiring",
    "media_removed",
    "social_needs_reconnect",
    "draft_submitted",
    "draft_reminder",
    "draft_approved",
    "draft_changes_requested",
    "draft_auto_approved",
  ];
  for (const kind of always) {
    assert.equal(wantsEmail(kind, ALL_OFF), true, kind);
  }
});

test("switches control their group", () => {
  const only = (group: keyof typeof ALL_OFF) => ({ ...ALL_OFF, [group]: true });

  const groups = {
    applications: [
      "application_received",
      "work_started",
      "hire_cancelled",
      "kickoff_done",
      "checkpoint_done",
      "checkpoint_late",
      "rating_requested",
      "rating_revealed",
      "rating_reply",
    ],
    campaigns: ["campaign_approved", "campaign_sent_back"],
    messages: ["new_message"],
    hypes: ["hype_received"],
  } as const;

  for (const [group, kinds] of Object.entries(groups)) {
    for (const kind of kinds) {
      assert.equal(wantsEmail(kind, ALL_OFF), false, `${kind} off`);
      assert.equal(
        wantsEmail(kind, only(group as keyof typeof ALL_OFF)),
        true,
        `${kind} on`,
      );
      assert.equal(wantsEmail(kind, ALL_EMAILS_ON), true, `${kind} all on`);
    }
  }
});

test("a switch does not control another group", () => {
  assert.equal(
    wantsEmail("new_message", { ...ALL_EMAILS_ON, messages: false }),
    false,
  );
  assert.equal(
    wantsEmail("application_received", { ...ALL_OFF, messages: true }),
    false,
  );
});

test("an unknown kind is not emailed", () => {
  assert.equal(wantsEmail("kind_from_the_future", ALL_EMAILS_ON), false);
});

test("parseEmailPreferences reads checkboxes", () => {
  const form = new FormData();
  form.set("messages", "on");
  form.set("hypes", "on");
  assert.deepEqual(parseEmailPreferences(form), {
    applications: false,
    campaigns: false,
    messages: true,
    hypes: true,
  });
});

test("a person who has chosen nothing gets no chat email, but does hear about Hypes", () => {
  assert.deepEqual(DEFAULT_EMAIL_PREFERENCES, {
    applications: true,
    campaigns: true,
    messages: false,
    hypes: true,
  });
  assert.equal(wantsEmail("hype_received", DEFAULT_EMAIL_PREFERENCES), true);
  assert.equal(wantsEmail("new_message", DEFAULT_EMAIL_PREFERENCES), false);
  assert.equal(
    wantsEmail("application_received", DEFAULT_EMAIL_PREFERENCES),
    true,
  );
});
