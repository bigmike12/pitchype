import assert from "node:assert/strict";
import { test } from "node:test";

import {
  audienceFigures,
  audienceHref,
  describeNotification,
  type NotificationRow,
} from "./notifications.ts";

const row = (
  kind: string,
  data: Record<string, unknown> = {},
): NotificationRow => ({
  id: "n1",
  kind,
  data,
  occurredAt: "2026-11-11T10:00:00Z",
  readAt: null,
});

const campaign = { campaign_id: "k1", campaign_title: "Zobo week" };

test("application events link the business to its applicants", () => {
  const d = describeNotification(
    row("application_received", { ...campaign, name: "Tolu" }),
  );
  assert.equal(d?.title, "Tolu applied to “Zobo week”");
  assert.equal(d?.href, "/business/campaigns/k1/applications");

  const w = describeNotification(
    row("application_withdrawn", { ...campaign, name: "Tolu" }),
  );
  assert.equal(w?.href, "/business/campaigns/k1/applications?tab=closed");
});

test("decisions link the creator to the campaign, with the note", () => {
  const hired = describeNotification(
    row("application_hired", { ...campaign, name: "E2E Kitchen" }),
  );
  assert.equal(hired?.title, "E2E Kitchen hired you for “Zobo week”");
  assert.match(hired?.body ?? "", /pay/);
  assert.equal(hired?.href, "/campaigns/k1");

  const passed = describeNotification(
    row("application_passed", {
      ...campaign,
      name: "E2E Kitchen",
      note: "Went with food.",
    }),
  );
  assert.equal(passed?.body, "Went with food.");
  const noNote = describeNotification(
    row("application_passed", { ...campaign, name: "E2E Kitchen", note: null }),
  );
  assert.equal(noNote?.body, null);
});

test("a lapsed hire reads differently for each side", () => {
  const facts = { ...campaign, engagement_id: "e1", name: "Someone" };
  const forBusiness = describeNotification(
    row("hire_lapsed", facts),
    "business",
  );
  const forCreator = describeNotification(
    row("hire_lapsed", facts),
    "influencer",
  );
  assert.equal(forBusiness?.href, "/business/engagements/e1/pay");
  assert.equal(forCreator?.href, "/campaigns/k1");
  assert.notEqual(forBusiness?.title, forCreator?.title);
});

test("messages count and preview, and open the thread", () => {
  const one = describeNotification(
    row("new_message", {
      conversation_id: "c1",
      name: "Ada",
      preview: "Hi",
      count: 1,
    }),
  );
  assert.equal(one?.title, "New message from Ada");
  assert.equal(one?.body, "Hi");
  assert.equal(one?.href, "/inbox/c1");
  const three = describeNotification(
    row("new_message", {
      conversation_id: "c1",
      name: "Ada",
      preview: "Hi",
      count: 3,
    }),
  );
  assert.equal(three?.title, "3 new messages from Ada");
});

test("verification names the platform", () => {
  const d = describeNotification(
    row("verification_approved", { platform: "instagram", handle: "tolu" }),
  );
  assert.equal(d?.title, "Your Instagram account is verified");
  assert.equal(d?.href, "/profile");
});

test("missing facts never show 'undefined'", () => {
  for (const kind of [
    "application_received",
    "application_updated",
    "application_withdrawn",
    "application_shortlisted",
    "application_hired",
    "application_passed",
    "hire_cancelled",
    "hire_lapsed",
    "new_message",
    "campaign_approved",
    "campaign_sent_back",
    "campaign_taken_down",
    "verification_approved",
    "verification_rejected",
    "profile_hidden",
    "profile_restored",
    "portfolio_sample_hidden",
    "cover_removed",
    "hub_background_removed",
    "campaign_attachment_removed",
    "appeal_answered",
    "hire_funded",
    "work_started",
    "funded_hire_cancelled",
    "engagement_settled",
    "payout_paid",
    "payout_failed",
    "payout_rejected",
    "payout_reversed",
    "wallet_paid_out",
    "payment_stranded",
    "work_submitted",
    "submission_denied",
    "review_reminder",
    "dispute_opened",
    "dispute_statement",
    "dispute_withdrawn",
    "identity_verified",
    "identity_failed",
    "identity_needs_review",
    "kickoff_done",
    "checkpoint_done",
    "checkpoint_late",
    "checkpoint_reminder",
    "checkpoint_overdue",
    "checkpoint_warning",
    "checkpoint_dispute_available",
    "feedback_shipped",
    "audience_flagged",
    "audience_cleared",
    "audience_recheck_done",
    "rating_requested",
    "rating_revealed",
    "rating_reply",
    "rating_hidden",
    "media_expiring",
    "media_removed",
    "social_needs_reconnect",
    "draft_submitted",
    "draft_reminder",
    "draft_approved",
    "draft_changes_requested",
    "draft_auto_approved",
  ]) {
    const d = describeNotification(row(kind));
    assert.ok(d, kind);
    assert.doesNotMatch(
      `${d.title} ${d.body ?? ""} ${d.href}`,
      /undefined|null/,
      kind,
    );
  }
});

const hire = { ...campaign, engagement_id: "e1", name: "Ada Kitchen" };

test("a funded hire tells the creator to start, and links to the job", () => {
  const d = describeNotification(row("hire_funded", hire), "influencer");
  assert.equal(d?.title, "Ada Kitchen paid for “Zobo week”");
  assert.match(d?.body ?? "", /start work/i);
  assert.equal(d?.href, "/jobs/e1");
});

test("starting work tells the business, and links to the hire", () => {
  const d = describeNotification(
    row("work_started", { ...hire, name: "Tolu" }),
    "business",
  );
  assert.equal(d?.title, "Tolu started work on “Zobo week”");
  assert.equal(d?.href, "/business/engagements/e1");
});

test("a cancelled paid hire reads differently for each side", () => {
  const forCreator = describeNotification(
    row("funded_hire_cancelled", hire),
    "influencer",
  );
  const forBusiness = describeNotification(
    row("funded_hire_cancelled", { ...hire, name: "Tolu" }),
    "business",
  );
  assert.equal(
    forCreator?.title,
    "Ada Kitchen cancelled your paid hire for “Zobo week”",
  );
  assert.equal(forCreator?.href, "/jobs/e1");
  assert.equal(
    forBusiness?.title,
    "Tolu withdrew from your paid hire for “Zobo week”",
  );
  assert.match(forBusiness?.body ?? "", /wallet/i);
  assert.equal(forBusiness?.href, "/business/engagements/e1");
});

test("a settlement says how the money went, with a link for each side", () => {
  const release = describeNotification(
    row("engagement_settled", {
      ...hire,
      outcome: "release",
      released_kobo: 5000000,
      refunded_kobo: 0,
    }),
    "influencer",
  );
  assert.equal(release?.title, "“Zobo week” was settled");
  assert.match(release?.body ?? "", /₦50,000/);
  assert.equal(release?.href, "/jobs/e1");

  const refund = describeNotification(
    row("engagement_settled", {
      ...hire,
      outcome: "refund",
      released_kobo: 0,
      refunded_kobo: 5000000,
    }),
    "business",
  );
  assert.match(refund?.body ?? "", /₦50,000/);
  assert.match(refund?.body ?? "", /back to your wallet/i);
  assert.equal(refund?.href, "/business/engagements/e1");

  const split = describeNotification(
    row("engagement_settled", {
      ...hire,
      outcome: "split",
      released_kobo: 2000000,
      refunded_kobo: 3000000,
    }),
    "business",
  );
  assert.match(split?.body ?? "", /₦20,000/);
  assert.match(split?.body ?? "", /₦30,000/);

  const fault = describeNotification(
    row("engagement_settled", {
      ...hire,
      outcome: "refund_creator_fault",
      released_kobo: 0,
      refunded_kobo: 5154594,
    }),
    "business",
  );
  assert.match(fault?.body ?? "", /₦51,545\.94/);
});

test("a creator is told what their wallet got, not the gross release", () => {
  const release = describeNotification(
    row("engagement_settled", {
      ...hire,
      outcome: "release",
      released_kobo: 2500000,
      refunded_kobo: 0,
      creator_net_kobo: 2375000,
      creator_fee_kobo: 125000,
    }),
    "influencer",
  );
  assert.equal(
    release?.body,
    "₦23,750 was added to your wallet: the ₦25,000 job price less our ₦1,250 fee.",
  );

  const split = describeNotification(
    row("engagement_settled", {
      ...hire,
      outcome: "split",
      released_kobo: 2000000,
      refunded_kobo: 3000000,
      creator_net_kobo: 1900000,
      creator_fee_kobo: 100000,
    }),
    "influencer",
  );
  assert.equal(
    split?.body,
    "₦19,000 was added to your wallet: ₦20,000 of the job price less our ₦1,000 fee. ₦30,000 went back to the business.",
  );

  // A notice sent before the net was recorded never claims the gross amount
  // reached the wallet.
  const old = describeNotification(
    row("engagement_settled", {
      ...hire,
      outcome: "release",
      released_kobo: 2500000,
      refunded_kobo: 0,
    }),
    "influencer",
  );
  assert.equal(
    old?.body,
    "₦25,000 was released for you. Your wallet gets that less our fee: see the exact amount in your wallet.",
  );

  // The business still hears the gross release: that is what it paid for.
  const business = describeNotification(
    row("engagement_settled", {
      ...hire,
      outcome: "release",
      released_kobo: 2500000,
      refunded_kobo: 0,
      creator_net_kobo: 2375000,
    }),
    "business",
  );
  assert.equal(business?.body, "₦25,000 was released to the creator.");
});

test("payout notifications show the amount and link to the wallet", () => {
  const paid = describeNotification(
    row("payout_paid", { payout_id: "p1", amount_kobo: 4750000 }),
    "influencer",
  );
  assert.equal(paid?.title, "Your ₦47,500 payout was sent");
  // ₦47,500 is over ₦10,000 and up to ₦50,000: ₦25 tier fee + ₦50 stamp duty.
  assert.equal(
    paid?.body,
    "₦47,425 is on its way to your bank after the ₦75 transfer cost.",
  );
  assert.equal(paid?.href, "/wallet");

  const paidNoAmount = describeNotification(
    row("payout_paid", { payout_id: "p1" }),
    "influencer",
  );
  assert.equal(paidNoAmount?.title, "Your payout was sent");
  assert.equal(paidNoAmount?.body, "It’s on its way to your bank account.");

  const failed = describeNotification(
    row("payout_failed", { payout_id: "p1", amount_kobo: 4750000 }),
    "influencer",
  );
  assert.equal(failed?.title, "Your ₦47,500 payout didn’t go through");
  assert.match(failed?.body ?? "", /back in your wallet/i);
  assert.equal(failed?.href, "/wallet");

  const reversed = describeNotification(
    row("payout_reversed", { payout_id: "p1", amount_kobo: 4750000 }),
    "influencer",
  );
  assert.equal(reversed?.title, "Your ₦47,500 payout was returned");
  assert.match(reversed?.body ?? "", /in your wallet again/i);
  assert.equal(reversed?.href, "/wallet");

  const paidOut = describeNotification(
    row("wallet_paid_out", { amount_kobo: 2000000 }),
    "business",
  );
  assert.equal(paidOut?.title, "₦20,000 was paid out from your wallet");
  assert.equal(paidOut?.href, "/business/wallet");

  const rejected = describeNotification(
    row("payout_rejected", {
      payout_id: "p1",
      amount_kobo: 4750000,
      decision_reason: "The account name does not match.",
    }),
    "influencer",
  );
  assert.equal(rejected?.title, "We couldn’t approve your ₦47,500 payout");
  assert.equal(rejected?.body, "The account name does not match.");
  assert.equal(rejected?.href, "/wallet");
});

test("a stranded payment tells the business where its money is", () => {
  const d = describeNotification(
    row("payment_stranded", {
      ...campaign,
      engagement_id: "e1",
      amount_kobo: 5250000,
    }),
    "business",
  );
  assert.equal(
    d?.title,
    "Your payment of ₦52,500 arrived, but this hire could not be started",
  );
  assert.equal(d?.body, "The money is in your Pitchype wallet.");
  assert.equal(d?.href, "/business/wallet");

  const noAmount = describeNotification(row("payment_stranded"), "business");
  assert.equal(
    noAmount?.title,
    "Your payment arrived, but this hire could not be started",
  );
});

test("an extra the card payment collected is not called stranded", () => {
  const d = describeNotification(
    row("payment_stranded", {
      ...campaign,
      engagement_id: "e1",
      amount_kobo: 18528,
      extra: true,
    }),
    "business",
  );
  assert.equal(
    d?.title,
    "The extra ₦185.28 you paid is in your Pitchype wallet",
  );
  assert.match(d?.body ?? "", /^Your hire is paid\./);
  assert.equal(d?.href, "/business/wallet");
});

test("a creator's job link falls back to their applications without a hire", () => {
  for (const kind of ["hire_funded", "engagement_settled"]) {
    const d = describeNotification(row(kind, campaign), "influencer");
    assert.equal(d?.href, "/applications", kind);
  }
});

test("a submission tells the business to review, with the deadline", () => {
  const d = describeNotification(
    row("work_submitted", {
      ...hire,
      name: "Tolu",
      review_deadline_at: "2026-11-24T10:00:00Z",
    }),
    "business",
  );
  assert.equal(d?.title, "Tolu submitted work for “Zobo week”");
  assert.match(d?.body ?? "", /24 Nov/);
  assert.match(d?.body ?? "", /automatically/);
  assert.equal(d?.href, "/business/engagements/e1");
});

test("a denial gives the creator the reasons and the rounds left", () => {
  const d = describeNotification(
    row("submission_denied", {
      ...hire,
      reasons: ["Wrong hashtag", "Post is too short"],
      rounds_left: 3,
    }),
    "influencer",
  );
  assert.equal(d?.title, "Ada Kitchen sent back your work for “Zobo week”");
  assert.match(d?.body ?? "", /Wrong hashtag/);
  assert.match(d?.body ?? "", /Post is too short/);
  assert.match(d?.body ?? "", /3 times left/);
  assert.equal(d?.href, "/jobs/e1");

  const last = describeNotification(
    row("submission_denied", {
      ...hire,
      reasons: ["Off brief"],
      rounds_left: 0,
    }),
    "influencer",
  );
  assert.match(last?.body ?? "", /can’t resubmit/);
  const one = describeNotification(
    row("submission_denied", {
      ...hire,
      reasons: ["Off brief"],
      rounds_left: 1,
    }),
    "influencer",
  );
  assert.match(one?.body ?? "", /1 time left/);
});

test("a review reminder says how long is left, with the date", () => {
  const facts = {
    ...hire,
    name: "Tolu",
    review_deadline_at: "2026-11-24T10:00:00Z",
  };
  const last = describeNotification(
    row("review_reminder", { ...facts, days_left: 1 }),
    "business",
  );
  assert.match(last?.title ?? "", /about a day left/i);
  assert.match(last?.body ?? "", /24 Nov/);
  assert.equal(last?.href, "/business/engagements/e1");

  const earlier = describeNotification(
    row("review_reminder", { ...facts, days_left: 3 }),
    "business",
  );
  assert.match(earlier?.title ?? "", /3 days left/);
});

test("dispute notices go to the dispute page for each role", () => {
  const facts = { ...hire, dispute_id: "d1", name: "Tolu" };
  for (const kind of [
    "dispute_opened",
    "dispute_statement",
    "dispute_withdrawn",
  ]) {
    const forBusiness = describeNotification(row(kind, facts), "business");
    const forCreator = describeNotification(row(kind, facts), "influencer");
    assert.equal(forBusiness?.href, "/business/engagements/e1/dispute", kind);
    assert.equal(forCreator?.href, "/jobs/e1/dispute", kind);
    assert.match(forBusiness?.title ?? "", /Tolu/, kind);
  }
  assert.match(
    describeNotification(row("dispute_opened", facts), "business")?.title ?? "",
    /opened a dispute/,
  );
  assert.match(
    describeNotification(row("dispute_withdrawn", facts), "business")?.title ??
      "",
    /withdrew/,
  );
});

test("a creator withdrawing after starting reads as a withdrawal for the business", () => {
  const withdrew = describeNotification(
    row("engagement_settled", {
      ...hire,
      name: "Tolu",
      status: "refunded",
      outcome: "refund_creator_fault",
      settled_by: "influencer",
      released_kobo: 0,
      refunded_kobo: 5154594,
    }),
    "business",
  );
  assert.equal(withdrew?.title, "Tolu withdrew from “Zobo week”");
  assert.match(withdrew?.body ?? "", /₦51,545\.94/);
  assert.equal(withdrew?.href, "/business/engagements/e1");

  // An admin refunding at the creator's fault is not a withdrawal.
  const adminFault = describeNotification(
    row("engagement_settled", {
      ...hire,
      name: "Tolu",
      status: "refunded",
      outcome: "refund_creator_fault",
      settled_by: "admin",
      released_kobo: 0,
      refunded_kobo: 5154594,
    }),
    "business",
  );
  assert.equal(adminFault?.title, "“Zobo week” was settled");
  assert.match(adminFault?.body ?? "", /₦51,545\.94/);

  // Any other settlement keeps the settled wording.
  const refund = describeNotification(
    row("engagement_settled", {
      ...hire,
      name: "Tolu",
      status: "refunded",
      outcome: "refund",
      released_kobo: 0,
      refunded_kobo: 5000000,
    }),
    "business",
  );
  assert.equal(refund?.title, "“Zobo week” was settled");
});

test("an automatic release reads differently from a settlement", () => {
  const auto = describeNotification(
    row("engagement_settled", {
      ...hire,
      status: "auto_released",
      outcome: "release",
      released_kobo: 5000000,
      refunded_kobo: 0,
    }),
    "business",
  );
  assert.equal(auto?.title, "“Zobo week” was released automatically");
  assert.match(auto?.body ?? "", /₦50,000/);
  assert.equal(auto?.href, "/business/engagements/e1");

  const accepted = describeNotification(
    row("engagement_settled", {
      ...hire,
      status: "accepted",
      outcome: "release",
      released_kobo: 5000000,
      refunded_kobo: 0,
    }),
    "influencer",
  );
  assert.equal(accepted?.title, "“Zobo week” was settled");
});

test("unknown kinds are skipped, not shown blank", () => {
  assert.equal(describeNotification(row("payment_received")), null);
});

// Pay per click ----------------------------------------------------------------------------

test("the creator hears their link reached its cap", () => {
  const d = describeNotification(
    row("click_cap_reached", { ...hire, cap: 500, earned_kobo: 2500000 }),
    "influencer",
  );
  assert.equal(d?.title, "Your link for “Zobo week” reached 500 clicks");
  assert.match(d?.body ?? "", /₦25,000/);
  assert.equal(d?.href, "/jobs/e1");
});

test("both sides hear the clicks are in, and when it settles", () => {
  const facts = {
    ...hire,
    settles_at: "2026-12-28T00:00:00+01:00",
    billable: 200,
    earned_kobo: 1000000,
  };
  const creator = describeNotification(
    row("click_hold_started", facts),
    "influencer",
  );
  assert.equal(creator?.title, "Clicks are in for “Zobo week”");
  assert.match(creator?.body ?? "", /200 clicks/);
  assert.match(creator?.body ?? "", /You’ll be paid on/);
  assert.equal(creator?.href, "/jobs/e1");

  const business = describeNotification(
    row("click_hold_started", facts),
    "business",
  );
  assert.equal(business?.title, "Clicks are in for “Zobo week”");
  assert.match(business?.body ?? "", /settles on/);
  assert.match(business?.body ?? "", /raise it before then/i);
  assert.equal(business?.href, "/business/engagements/e1");
});

test("the business hears a per-click creator withdrew", () => {
  const d = describeNotification(
    row("clicks_stopped", { ...hire, settles_at: "2026-12-28T00:00:00+01:00" }),
    "business",
  );
  assert.equal(d?.title, "Ada Kitchen withdrew from “Zobo week”");
  assert.match(d?.body ?? "", /stopped counting/);
  assert.equal(d?.href, "/business/engagements/e1");
});

test("a taken-down sample and a removed cover say why, and link to the editor", () => {
  const sample = describeNotification(
    row("portfolio_sample_hidden", {
      note: "Shows a phone number",
      caption: "Party jollof",
    }),
  );
  assert.equal(sample?.title, "We took down a work sample: “Party jollof”");
  assert.equal(sample?.body, "Shows a phone number");
  assert.equal(sample?.href, "/profile#samples");

  const untitled = describeNotification(
    row("portfolio_sample_hidden", { note: "Not your work" }),
  );
  assert.equal(untitled?.title, "We took down one of your work samples");

  const cover = describeNotification(
    row("cover_removed", { note: "Shows a phone number" }),
  );
  assert.equal(cover?.title, "We removed your cover picture");
  assert.equal(cover?.body, "Shows a phone number");
  assert.equal(cover?.href, "/profile#cover");

  const background = describeNotification(
    row("hub_background_removed", { note: "Shows a phone number" }),
  );
  assert.equal(background?.title, "We removed your page background");
  assert.equal(background?.body, "Shows a phone number");
  assert.equal(background?.href, "/my-page#hub-look");
});

test("a removed attachment names the campaign, says why, and links to it", () => {
  const d = describeNotification(
    row("campaign_attachment_removed", {
      campaign_id: "c1",
      campaign_title: "Zobo week",
      what: "pdf",
      label: "brief.pdf",
      note: "Shows a phone number",
    }),
    "business",
  );
  assert.equal(d?.title, "We removed an attachment from “Zobo week”");
  assert.equal(d?.body, "Shows a phone number");
  assert.equal(d?.href, "/business/campaigns/c1");
});

test("a confirmed identity says so and links to the account page", () => {
  const d = describeNotification(
    row("identity_verified", { kind: "creator_nin" }),
    "influencer",
  );
  assert.equal(d?.title, "Your identity is confirmed");
  assert.equal(d?.href, "/account#identity");
});

test("a check in review says how long it usually takes, without saying why", () => {
  const d = describeNotification(row("identity_needs_review", {}), "business");
  assert.equal(d?.title, "We’re taking a closer look");
  assert.match(d?.body ?? "", /1–2 working days/);
  assert.doesNotMatch(`${d?.title} ${d?.body}`, /duplicate|sanction|match/i);
});

test("a failed identity check says what to fix for each reason", () => {
  const cases: [string, string, RegExp][] = [
    ["creator_nin", "name_mismatch", /NIN/],
    ["owner_nin", "name_mismatch", /NIN/],
    ["business_cac", "name_mismatch", /CAC/],
    ["creator_nin", "selfie_mismatch", /light/i],
    ["creator_nin", "liveness_failed", /light/i],
    ["creator_nin", "id_not_found", /NIN/],
    ["owner_nin", "id_not_found", /NIN/],
    ["business_cac", "company_not_found", /registration number/i],
    ["business_cac", "company_inactive", /not active/i],
    ["director_nin", "not_a_director", /director/i],
    ["creator_nin", "provider_unavailable", /try again/i],
    ["creator_nin", "other", /try again/i],
    ["creator_nin", "something_new", /try again/i],
  ];
  for (const [kind, reason, expected] of cases) {
    const d = describeNotification(
      row("identity_failed", { kind, reason }),
      "influencer",
    );
    assert.equal(d?.title, "We couldn’t confirm your identity", reason);
    assert.match(d?.body ?? "", expected, `${kind} ${reason}`);
    assert.equal(d?.href, "/account#identity");
  }
});

test("a duplicate-identity rejection stays neutral about why", () => {
  const d = describeNotification(
    row("identity_failed", {
      kind: "creator_nin",
      reason: "duplicate_identity",
    }),
    "influencer",
  );
  assert.match(d?.body ?? "", /contact us/i);
  assert.doesNotMatch(d?.body ?? "", /another account|duplicate/i);
});

test("checkpoint notices tell the business who sent what, and link to the hire", () => {
  const kickoff = describeNotification(
    row("kickoff_done", { ...hire, name: "Tolu", kickoff: true }),
    "business",
  );
  assert.equal(kickoff?.title, "Tolu confirmed the kickoff for “Zobo week”");
  assert.equal(kickoff?.href, "/business/engagements/e1");

  const done = describeNotification(
    row("checkpoint_done", { ...hire, name: "Tolu", due_on: "2026-12-08" }),
    "business",
  );
  assert.equal(done?.title, "Tolu sent a progress checkpoint for “Zobo week”");
  assert.match(done?.body ?? "", /8 Dec 2026/);

  const late = describeNotification(
    row("checkpoint_late", { ...hire, name: "Tolu", due_on: "2026-12-08" }),
    "business",
  );
  assert.match(late?.title ?? "", /late/);
  assert.match(late?.body ?? "", /No money is held back/);

  const lateKickoff = describeNotification(
    row("checkpoint_late", { ...hire, name: "Tolu", kickoff: true }),
    "business",
  );
  assert.match(lateKickoff?.title ?? "", /kickoff/);
  assert.match(lateKickoff?.title ?? "", /after it was due/);
});

test("the reminder and warning go to the creator and never threaten money", () => {
  const reminder = describeNotification(
    row("checkpoint_reminder", {
      ...hire,
      kickoff: true,
      due_at: "2026-12-07T09:00:00Z",
    }),
    "influencer",
  );
  assert.match(reminder?.title ?? "", /Your kickoff/);
  assert.equal(reminder?.href, "/jobs/e1");

  const warning = describeNotification(
    row("checkpoint_warning", {
      ...hire,
      dispute_from: "2026-12-12T09:00:00Z",
    }),
    "influencer",
  );
  assert.match(warning?.body ?? "", /open a dispute/);
  assert.match(warning?.body ?? "", /No money is held back/);
  assert.equal(warning?.href, "/jobs/e1");
});

test("an overdue checkpoint reads differently for each side", () => {
  const forBusiness = describeNotification(
    row("checkpoint_overdue", { ...hire, name: "Tolu" }),
    "business",
  );
  const forCreator = describeNotification(
    row("checkpoint_overdue", { ...hire, name: "Ada Kitchen" }),
    "influencer",
  );
  assert.match(forBusiness?.title ?? "", /Tolu’s checkpoint/);
  assert.equal(forBusiness?.href, "/business/engagements/e1");
  assert.match(forCreator?.title ?? "", /Your checkpoint/);
  assert.equal(forCreator?.href, "/jobs/e1");
});

test("dispute available tells the business, and leads to the dispute page", () => {
  const d = describeNotification(
    row("checkpoint_dispute_available", { ...hire, name: "Tolu" }),
    "business",
  );
  assert.match(d?.title ?? "", /open a dispute about missing work/);
  assert.equal(d?.href, "/business/engagements/e1/dispute");
});

test("a shipped request names it and carries the admin's note", () => {
  const d = describeNotification(
    row("feedback_shipped", {
      number: 42,
      title: "Dark mode",
      note: "In your settings",
    }),
    "influencer",
  );
  assert.equal(d?.title, "Something you asked for is live");
  assert.equal(d?.body, "#42 Dark mode. In your settings");
  assert.equal(d?.href, "/feedback");
});

test("a shipped request without a note ends at its title", () => {
  const d = describeNotification(
    row("feedback_shipped", { number: 42, title: "Dark mode", note: null }),
  );
  assert.equal(d?.body, "#42 Dark mode");
});

test("a Hype tells the creator who sent it, their share and when they can withdraw it", () => {
  const view = describeNotification(
    row("hype_received", {
      supporterName: "Ada",
      amountKobo: 100_000,
      netKobo: 95_000,
      clearsAt: "2026-12-09T09:00:00Z",
    }),
    "influencer",
  );
  assert.deepEqual(view, {
    title: "Ada sent you a ₦1,000 Hype",
    body: "₦950 is yours after our 5%. You can withdraw it from 9 Dec 2026.",
    href: "/hypes",
  });
});

test("an anonymous Hype comes from someone", () => {
  const view = describeNotification(
    row("hype_received", { supporterName: null, amountKobo: 50_000 }),
    "influencer",
  );
  assert.equal(view?.title, "Someone sent you a ₦500 Hype");
});

test("a reversed Hype says what was taken and what's owed, plainly", () => {
  const owed = describeNotification(
    row("hype_reversed", {
      amountKobo: 100_000,
      takenKobo: 30_000,
      debtKobo: 65_000,
    }),
    "influencer",
  );
  assert.deepEqual(owed, {
    title: "A ₦1,000 Hype was reversed by the fan’s bank",
    body: "₦300 was taken back from your balance. You owe ₦650. Withdrawals are paused until it’s cleared.",
    href: "/wallet",
  });
  const settled = describeNotification(
    row("hype_reversed", {
      amountKobo: 100_000,
      takenKobo: 95_000,
      debtKobo: 0,
    }),
    "influencer",
  );
  assert.equal(settled?.body, "₦950 was taken back from your balance.");
});

test("clearing the debt reopens withdrawals", () => {
  assert.deepEqual(
    describeNotification(row("hype_debt_cleared"), "influencer"),
    {
      title: "You’re all clear",
      body: "Withdrawals are open again.",
      href: "/wallet",
    },
  );
});

const REQUEST = {
  request_id: "r1",
  name: "Tolu Eats",
  line: "2 Instagram reels",
  total_kobo: 8_000_000,
};

test("a rate request tells the creator who wants what, what they'd earn, and leads to their requests", () => {
  assert.deepEqual(
    describeNotification(row("rate_request_received", REQUEST), "influencer"),
    {
      title: "Tolu Eats requested 2 Instagram reels",
      body: "You’d earn ₦80,000 before our fee. Answer within 5 days.",
      href: "/requests",
    },
  );
});

test("an accepted request leads the brand to the hire, where it pays", () => {
  assert.deepEqual(
    describeNotification(
      row("rate_request_accepted", { ...REQUEST, engagement_id: "e1" }),
      "business",
    ),
    {
      title: "Tolu Eats accepted your request for 2 Instagram reels",
      body: "Pay within 48 hours to start the work.",
      href: "/business/engagements/e1",
    },
  );
});

test("a declined request carries the creator's reason when there is one", () => {
  const withReason = describeNotification(
    row("rate_request_declined", { ...REQUEST, reason: "Fully booked" }),
    "business",
  );
  assert.equal(
    withReason?.title,
    "Tolu Eats declined your request for 2 Instagram reels",
  );
  assert.equal(withReason?.body, "Fully booked");
  assert.equal(withReason?.href, "/business/requests");
  const without = describeNotification(
    row("rate_request_declined", REQUEST),
    "business",
  );
  assert.equal(without?.body, null);
});

test("a lapsed request says so and sends the brand back to its requests", () => {
  assert.deepEqual(
    describeNotification(row("rate_request_lapsed", REQUEST), "business"),
    {
      title: "Tolu Eats didn’t answer your request for 2 Instagram reels",
      body: "It lapsed after 5 days. You can send another.",
      href: "/business/requests",
    },
  );
});

test("rate request notifications cope with missing facts", () => {
  for (const kind of [
    "rate_request_received",
    "rate_request_accepted",
    "rate_request_declined",
    "rate_request_lapsed",
  ]) {
    const view = describeNotification(row(kind), "business");
    assert.ok(view, kind);
    assert.ok(
      !/undefined|null|NaN/.test(`${view.title} ${view.body ?? ""}`),
      kind,
    );
  }
});

test("a lapsed rate-card order sends the brand to ask again and the creator to their requests", () => {
  const facts = {
    ...campaign,
    engagement_id: "e1",
    name: "Someone",
    rate_card: true,
  };
  const forBusiness = describeNotification(
    row("hire_lapsed", facts),
    "business",
  );
  const forCreator = describeNotification(
    row("hire_lapsed", facts),
    "influencer",
  );
  assert.match(forBusiness?.body ?? "", /new request/);
  assert.doesNotMatch(forBusiness?.body ?? "", /place is open/);
  assert.equal(forCreator?.href, "/requests");
});

test("a views flag gives the figures and the way out, in neutral words", () => {
  const d = describeNotification(
    row("audience_flagged", {
      platform: "tiktok",
      median_views: 260,
      follower_count: 7394,
    }),
    "influencer",
  );
  assert.equal(
    d?.title,
    "Views on your TikTok posts look low for your audience size",
  );
  assert.equal(
    d?.body,
    "Your recent posts got a median of 260 views for 7,394 followers. If that’s changed, ask for a recheck on your profile.",
  );
  assert.equal(d?.href, "/profile#audience-tiktok");
  assert.doesNotMatch(`${d?.title} ${d?.body}`, /fake|bought|fraud/i);

  const noFigures = describeNotification(
    row("audience_flagged", { platform: "tiktok" }),
  );
  assert.equal(
    noFigures?.body,
    "If that’s changed, ask for a recheck on your profile.",
  );
});

test("a views flag says 1 view and 1 follower in the singular", () => {
  assert.equal(
    audienceFigures({ median_views: 1, follower_count: 1 }),
    "Your recent posts got a median of 1 view for 1 follower.",
  );
  assert.equal(
    audienceFigures({ median_views: 0, follower_count: 1200 }),
    "Your recent posts got a median of 0 views for 1,200 followers.",
  );
});

test("a cleared flag and a finished recheck name the platform", () => {
  const cleared = describeNotification(
    row("audience_cleared", { platform: "tiktok" }),
    "influencer",
  );
  assert.equal(cleared?.title, "Your TikTok views now fit your audience size");
  assert.equal(cleared?.href, "/profile#audience-tiktok");

  const done = (state: string) =>
    describeNotification(
      row("audience_recheck_done", { platform: "tiktok", state }),
      "influencer",
    );
  assert.equal(done("fits")?.title, "We’ve rechecked your TikTok views");
  assert.equal(done("fits")?.href, "/profile#audience-tiktok");
  assert.equal(
    done("low_views")?.body,
    "They’re still low for your audience size.",
  );
  assert.equal(done("fits")?.body, "They fit your audience size.");
  assert.equal(
    done("not_enough_posts")?.body,
    "There weren’t enough recent posts to check.",
  );
  assert.equal(done("something_new")?.body, null);
});

test("a cleared note says why it went, and never claims we looked again", () => {
  const cleared = (data: Record<string, unknown>) =>
    describeNotification(row("audience_cleared", data), "influencer");
  assert.equal(
    cleared({ platform: "tiktok", state: "fits" })?.title,
    "Your TikTok views now fit your audience size",
  );
  const few = cleared({ platform: "tiktok", state: "not_enough_posts" });
  assert.equal(
    few?.title,
    "We couldn’t find enough recent TikTok posts to check your views",
  );
  assert.equal(
    few?.body,
    "The note about low views is off your profile for now.",
  );
  const cutoff = cleared({
    platform: "tiktok",
    state: "fits",
    reason: "cutoff",
  });
  assert.equal(
    cutoff?.title,
    "The note about low views on your TikTok posts no longer applies",
  );
  assert.doesNotMatch(`${cutoff?.title} ${cutoff?.body}`, /fit|look|check/i);
  // A notice from before the state was recorded keeps its words.
  assert.equal(
    cleared({ platform: "tiktok" })?.title,
    "Your TikTok views now fit your audience size",
  );
});

test("audience notices link to the platform's figures", () => {
  assert.equal(audienceHref("instagram"), "/profile#audience-instagram");
  assert.equal(audienceHref("toString"), "/profile");
  assert.equal(audienceHref(undefined), "/profile");
  assert.equal(
    describeNotification(row("audience_flagged", {}), "influencer")?.href,
    "/profile",
  );
});

test("asked to rate: each side reads the other's name and goes to its own hire page", () => {
  const business = describeNotification(
    row("rating_requested", {
      engagement_id: "e1",
      role: "business",
      name: "Tolu Eats",
    }),
    "business",
  );
  assert.equal(business?.title, "Rate your work with Tolu Eats");
  assert.equal(business?.href, "/business/engagements/e1");

  const creator = describeNotification(
    row("rating_requested", {
      engagement_id: "e1",
      role: "influencer",
      name: "Ada Kitchen",
    }),
    "influencer",
  );
  assert.equal(creator?.title, "Rate Ada Kitchen");
  assert.equal(creator?.href, "/jobs/e1");
});

test("a revealed rating and a reply lead to the reader's hire page", () => {
  const revealed = describeNotification(
    row("rating_revealed", { engagement_id: "e1" }),
    "influencer",
  );
  assert.equal(revealed?.title, "You have a new rating");
  assert.equal(revealed?.href, "/jobs/e1");
  assert.equal(
    describeNotification(
      row("rating_revealed", { engagement_id: "e1" }),
      "business",
    )?.href,
    "/business/engagements/e1",
  );

  const reply = describeNotification(
    row("rating_reply", { engagement_id: "e1", name: "Tolu Eats" }),
    "business",
  );
  assert.equal(reply?.title, "Tolu Eats replied to your rating");
  assert.equal(reply?.href, "/business/engagements/e1");
});

test("a removed rating gives the reason and never says whose it was", () => {
  for (const role of ["business", "influencer"] as const) {
    const d = describeNotification(
      row("rating_hidden", {
        engagement_id: "e1",
        reason: "It named a private person.",
      }),
      role,
    );
    assert.equal(
      d?.title,
      role === "business"
        ? "A rating on one of your hires was removed"
        : "A rating on one of your jobs was removed",
    );
    assert.equal(d?.body, "It named a private person.");
    assert.equal(
      d?.href,
      role === "business" ? "/business/engagements/e1" : "/jobs/e1",
    );
    assert.doesNotMatch(`${d?.title} ${d?.body}`, /your rating|their rating/i);
  }
});

test("a TikTok connection that needs reconnecting leads to the platforms tab", () => {
  const d = describeNotification(
    row("social_needs_reconnect", { platform: "tiktok" }),
    "influencer",
  );
  assert.equal(d?.title, "Your TikTok connection needs you");
  assert.equal(
    d?.body,
    "Reconnect TikTok to keep your figures up to date. Your campaigns and applications are not affected.",
  );
  assert.equal(d?.href, "/profile#platforms");
});

const OFFER = {
  offer_id: "o1",
  name: "Tolu Eats",
  title: "Dry season reels",
  price_kobo: 8_000_000,
  deliver_by: "2026-12-30",
};

test("a rehire offer tells the creator who offered what, for how much and by when", () => {
  assert.deepEqual(
    describeNotification(row("rehire_offer_received", OFFER), "influencer"),
    {
      title: "Tolu Eats offered you “Dry season reels”: ₦80,000 by 30 Dec 2026",
      body: "You’d receive ₦76,000 after our fee. Answer within 5 days.",
      href: "/requests",
    },
  );
});

test("an accepted offer sends the brand to pay within 48 hours, saying the price is before our fee", () => {
  const view = describeNotification(
    row("rehire_offer_accepted", {
      ...OFFER,
      total_kobo: 8_000_000,
      engagement_id: "e1",
    }),
    "business",
  );
  assert.equal(
    view?.title,
    "Tolu Eats accepted your offer for “Dry season reels”",
  );
  assert.match(view?.body ?? "", /Pay within 48 hours/);
  assert.match(view?.body ?? "", /₦80,000/);
  assert.match(view?.body ?? "", /plus our fee/);
  assert.equal(view?.href, "/business/engagements/e1");
  // No hire to go to yet: the brand's own list.
  assert.equal(
    describeNotification(row("rehire_offer_accepted", OFFER), "business")?.href,
    "/business/requests",
  );
});

test("a declined offer carries the creator's reason when there is one", () => {
  const withReason = describeNotification(
    row("rehire_offer_declined", { ...OFFER, reason: "Fully booked" }),
    "business",
  );
  assert.equal(
    withReason?.title,
    "Tolu Eats declined your offer for “Dry season reels”",
  );
  assert.equal(withReason?.body, "Fully booked");
  assert.equal(withReason?.href, "/business/requests");
  assert.equal(
    describeNotification(row("rehire_offer_declined", OFFER), "business")?.body,
    null,
  );
});

test("a lapsed offer says so and sends the brand back to its requests", () => {
  assert.deepEqual(
    describeNotification(row("rehire_offer_lapsed", OFFER), "business"),
    {
      title: "Tolu Eats didn’t answer your offer for “Dry season reels”",
      body: "It lapsed after 5 days. You can send another.",
      href: "/business/requests",
    },
  );
});

test("rehire offer notifications cope with missing facts", () => {
  for (const kind of [
    "rehire_offer_received",
    "rehire_offer_accepted",
    "rehire_offer_declined",
    "rehire_offer_lapsed",
  ]) {
    const view = describeNotification(row(kind), "business");
    assert.ok(view, kind);
    assert.ok(
      !/undefined|null|NaN/.test(`${view.title} ${view.body ?? ""}`),
      kind,
    );
  }
});

test("a lapsed hire from a direct request or offer says send a new request or offer", () => {
  const facts = {
    ...campaign,
    engagement_id: "e1",
    name: "Someone",
    rate_card: true,
  };
  const forBusiness = describeNotification(
    row("hire_lapsed", facts),
    "business",
  );
  assert.match(forBusiness?.body ?? "", /new request or offer/);
});

const DRAFT = {
  ...campaign,
  engagement_id: "e1",
  name: "Tolu Eats",
  review_by: "2026-12-24T10:00:00Z",
};

test("a draft sent for approval tells the business who sent it and by when to answer", () => {
  const view = describeNotification(row("draft_submitted", DRAFT), "business");
  assert.equal(view?.title, "Tolu Eats sent a draft for “Zobo week”");
  assert.match(view?.body ?? "", /Answer by /);
  assert.match(view?.body ?? "", /approved automatically/);
  assert.equal(view?.href, "/business/engagements/e1");
});

test("the reminder says about a day is left and leads to the hire", () => {
  const view = describeNotification(row("draft_reminder", DRAFT), "business");
  assert.match(view?.title ?? "", /About a day left/);
  assert.match(view?.title ?? "", /“Zobo week”/);
  assert.match(view?.body ?? "", /approved automatically/);
  assert.equal(view?.href, "/business/engagements/e1");
});

test("an approved draft tells the creator they can post, and leads to the job", () => {
  const view = describeNotification(row("draft_approved", DRAFT), "influencer");
  assert.equal(view?.title, "Your draft for “Zobo week” was approved");
  assert.match(view?.body ?? "", /post/i);
  assert.equal(view?.href, "/jobs/e1");
});

test("a draft sent back carries the reasons", () => {
  const view = describeNotification(
    row("draft_changes_requested", {
      ...DRAFT,
      reasons: ["Cut the intro", "Add the hashtag"],
    }),
    "influencer",
  );
  assert.equal(
    view?.title,
    "Tolu Eats asked for changes to your draft for “Zobo week”",
  );
  assert.equal(view?.body, "Cut the intro · Add the hashtag");
  assert.equal(view?.href, "/jobs/e1");
  assert.equal(
    describeNotification(row("draft_changes_requested", DRAFT), "influencer")
      ?.body,
    "You can send a new draft.",
  );
});

test("an automatic approval reads differently for each side and links to their own page", () => {
  const business = describeNotification(
    row("draft_auto_approved", DRAFT),
    "business",
  );
  const creator = describeNotification(
    row("draft_auto_approved", DRAFT),
    "influencer",
  );
  assert.match(business?.title ?? "", /approved automatically/);
  assert.match(business?.body ?? "", /didn’t answer/);
  assert.match(business?.body ?? "", /Tolu Eats can post/);
  assert.equal(business?.href, "/business/engagements/e1");
  assert.match(creator?.body ?? "", /business didn’t answer/);
  assert.match(creator?.body ?? "", /you can post/);
  assert.equal(creator?.href, "/jobs/e1");
});

test("draft notifications cope with missing facts", () => {
  for (const kind of [
    "draft_submitted",
    "draft_reminder",
    "draft_approved",
    "draft_changes_requested",
    "draft_auto_approved",
  ]) {
    for (const role of ["business", "influencer"] as const) {
      const view = describeNotification(row(kind), role);
      assert.ok(view, kind);
      assert.ok(
        !/undefined|null|NaN/.test(`${view.title} ${view.body ?? ""}`),
        `${kind}/${role}`,
      );
    }
  }
});

test("a creator is told which video goes, when, and that it is theirs to keep", () => {
  const d = describeNotification(
    row("media_expiring", {
      audience: "creator",
      count: 1,
      date: "2027-03-20",
      engagement_id: "e1",
      campaign_id: "c1",
      campaign_title: "Zobo week",
    }),
    "influencer",
  );
  assert.equal(
    d?.title,
    "Your video for “Zobo week” will be removed on 20 Mar 2027",
  );
  assert.match(d?.body ?? "", /download/i);
  assert.equal(d?.href, "/jobs/e1");
});

test("a business is told about a creator's video on a hire, and about its own brief video", () => {
  const hire = describeNotification(
    row("media_expiring", {
      audience: "business",
      count: 2,
      date: "2027-03-20",
      engagement_id: "e1",
      campaign_id: "c1",
      campaign_title: "Zobo week",
    }),
    "business",
  );
  assert.equal(
    hire?.title,
    "2 videos on a hire for “Zobo week” will be removed on 20 Mar 2027",
  );
  assert.equal(hire?.href, "/business/engagements/e1");
  const brief = describeNotification(
    row("media_expiring", {
      audience: "business",
      count: 1,
      date: "2027-03-20",
      campaign_id: "c1",
      campaign_title: "Zobo week",
    }),
    "business",
  );
  assert.equal(
    brief?.title,
    "The video on “Zobo week” will be removed on 20 Mar 2027",
  );
  assert.equal(brief?.href, "/business/campaigns/c1");
});

test("a removal after the retention period says so; an admin's removal says why", () => {
  const aged = describeNotification(
    row("media_removed", {
      audience: "creator",
      count: 1,
      engagement_id: "e1",
      campaign_title: "Zobo week",
    }),
    "influencer",
  );
  assert.equal(aged?.title, "Your video for “Zobo week” was removed");
  assert.equal(aged?.body, "Video removed after 90 days");
  const admin = describeNotification(
    row("media_removed", {
      audience: "business",
      count: 1,
      engagement_id: "e1",
      campaign_title: "Zobo week",
      note: "Shows a phone number",
    }),
    "business",
  );
  assert.equal(admin?.title, "We removed a video on a hire for “Zobo week”");
  assert.equal(admin?.body, "Shows a phone number");
  assert.equal(admin?.href, "/business/engagements/e1");
});
