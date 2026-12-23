import assert from "node:assert/strict";
import { test } from "node:test";

import {
  describeEmail,
  emailText,
  type EmailCopy,
} from "./notification-email-copy.ts";
import { DRAFT_SILENCE_NOTICE } from "./drafts.ts";
import { EMAIL_POLICY } from "./notification-email.ts";
import { describeNotification, type NotificationRow } from "./notifications.ts";

const ROLES = ["business", "influencer"] as const;

const row = (
  kind: string,
  data: Record<string, unknown> = {},
): NotificationRow => ({
  id: "n1",
  kind,
  data,
  occurredAt: "2026-11-27T10:00:00Z",
  readAt: null,
});

// Facts every kind might carry, so the "typical" pass exercises the full copy.
const TYPICAL = {
  name: "Tolu Eats",
  campaign_title: "Summer launch",
  campaign_id: "c1",
  engagement_id: "e1",
  conversation_id: "m1",
  note: "Please remove the phone number.",
  preview: "Can we move the post to Friday?",
  count: 2,
  reasons: ["The caption is missing the hashtag", "The video is 10s, not 30s"],
  rounds_left: 2,
  review_deadline_at: "2026-12-04T10:00:00Z",
  amount_kobo: 2_500_000,
  released_kobo: 5_000_000,
  refunded_kobo: 0,
  creator_net_kobo: 4_750_000,
  creator_fee_kobo: 250_000,
  status: "accepted",
  settled_by: "business",
  outcome: "release",
  days_left: 2,
  due_on: "2026-11-30",
  due_at: "2026-11-30T22:59:59Z",
  dispute_from: "2026-12-02T10:00:00Z",
  settles_at: "2026-12-05T10:00:00Z",
  billable: 420,
  earned_kobo: 2_100_000,
  cap: 500,
  platform: "instagram",
  caption: "Jollof taste test",
  decision_reason: "The bank account name doesn’t match.",
  title: "Dark mode",
  number: 12,
  kind: "creator_nin",
  reason: "selfie_mismatch",
  supporterName: "Ada",
  amountKobo: 100_000,
  netKobo: 95_000,
  clearsAt: "2026-12-09T09:00:00Z",
  message: "Love the recipes!",
  takenKobo: 30_000,
  debtKobo: 65_000,
  request_id: "r1",
  line: "2 Instagram reels",
  total_kobo: 8_000_000,
  median_views: 260,
  follower_count: 7394,
  state: "low_views",
  review_by: "2026-12-24T10:00:00Z",
};

const all = (copy: EmailCopy) => emailText(copy);

test("every emailed kind has its own copy for both sides, with or without facts", () => {
  for (const kind of Object.keys(EMAIL_POLICY)) {
    for (const role of ROLES) {
      for (const data of [{}, TYPICAL]) {
        const copy = describeEmail(row(kind, data), role);
        assert.ok(copy, `${kind}/${role} has copy`);
        assert.ok(copy.subject.trim() !== "", `${kind} subject`);
        assert.ok(copy.blocks.length > 0, `${kind} has a body`);
        // "See it on Pitchype" is the fallback to the bell's words, used only
        // for a kind with no email copy yet: every emailed kind needs its own.
        assert.ok(
          !["Open in Pitchype", "See it on Pitchype"].includes(copy.button),
          `${kind} has its own email copy and names its action`,
        );
        assert.ok(
          !/undefined|null|NaN|\[object/.test(all(copy)),
          `${kind}/${role}: ${all(copy)}`,
        );
        // The link is the bell's link: one place decides where a kind leads.
        assert.equal(
          copy.href,
          describeNotification(row(kind, data), role)?.href,
        );
      }
    }
  }
});

test("a kind the app doesn't know is left out, as in the bell", () => {
  assert.equal(describeEmail(row("from_the_future"), "business"), null);
});

test("the preview is the first paragraph on one line", () => {
  const copy = describeEmail(row("hire_funded", TYPICAL), "influencer")!;
  const first = copy.blocks.find((b) => b.type === "p");
  assert.equal(first?.type === "p" ? first.text : null, copy.preview);
});

test("hired: 48 hours to pay, and don't start before then", () => {
  const text = all(
    describeEmail(row("application_hired", TYPICAL), "influencer")!,
  );
  assert.match(text, /48 hours/);
  assert.match(text, /don’t start/i);
});

test("a dispute asks for a reply within 3 days and says an admin decides", () => {
  for (const role of ROLES) {
    const text = all(describeEmail(row("dispute_opened", TYPICAL), role)!);
    assert.match(text, /3 days/);
    assert.match(text, /admin/);
    assert.match(text, /escrow/);
  }
});

test("a denial lists each reason and the resubmissions left", () => {
  const copy = describeEmail(row("submission_denied", TYPICAL), "influencer")!;
  const list = copy.blocks.find((b) => b.type === "list");
  assert.deepEqual(list?.type === "list" ? list.items : null, TYPICAL.reasons);
  assert.match(all(copy), /2 more times/);
  const last = all(
    describeEmail(
      row("submission_denied", { ...TYPICAL, rounds_left: 0 }),
      "influencer",
    )!,
  );
  assert.match(last, /used all your resubmissions/);
});

test("checkpoint emails never tie a missed checkpoint to money", () => {
  for (const kind of [
    "checkpoint_late",
    "checkpoint_overdue",
    "checkpoint_warning",
    "checkpoint_reminder",
  ]) {
    for (const role of ROLES) {
      const text = all(describeEmail(row(kind, TYPICAL), role)!);
      assert.ok(
        !/forfeit|deduct|lose (your|the) (money|payment)|withheld/i.test(text),
        `${kind}/${role}`,
      );
    }
  }
});

test("identity review stays neutral", () => {
  const text = all(
    describeEmail(row("identity_needs_review", TYPICAL), "influencer")!,
  );
  assert.ok(!/match/i.test(text));
  assert.match(text, /1–2 working days/);
});

test("a creator's payment email shows the net and our fee, never the gross as the credit", () => {
  const copy = describeEmail(row("engagement_settled", TYPICAL), "influencer")!;
  assert.match(copy.subject, /paid/i);
  assert.match(all(copy), /₦47,500 was added to your wallet/);
  assert.match(all(copy), /₦2,500 fee/);
});

test("a full refund to the business is not worded as the creator being paid", () => {
  const data = {
    ...TYPICAL,
    released_kobo: 0,
    refunded_kobo: 5_000_000,
    status: "refunded",
    outcome: "refund",
    settled_by: "admin",
  };
  const creator = describeEmail(row("engagement_settled", data), "influencer")!;
  assert.ok(!/paid/i.test(creator.subject));
  const business = describeEmail(row("engagement_settled", data), "business")!;
  assert.match(all(business), /₦50,000 went back to your wallet/);
});

test("admin notes and message previews are quoted with a label", () => {
  const sentBack = describeEmail(
    row("campaign_sent_back", TYPICAL),
    "business",
  )!;
  const quote = sentBack.blocks.find((b) => b.type === "quote");
  assert.equal(quote?.type === "quote" ? quote.text : null, TYPICAL.note);
  const message = describeEmail(row("new_message", TYPICAL), "business")!;
  assert.ok(
    message.blocks.some(
      (b) => b.type === "quote" && b.text === TYPICAL.preview,
    ),
  );
  // Without a note there is no empty quote.
  const bare = describeEmail(row("campaign_sent_back", {}), "business")!;
  assert.ok(!bare.blocks.some((b) => b.type === "quote"));
});

test("a removed attachment says what went, why, and that the rest is unchanged", () => {
  const copy = describeEmail(
    row("campaign_attachment_removed", {
      campaign_id: "c1",
      campaign_title: "Summer launch",
      what: "link",
      label: "Mood board",
      note: "Leads to a shop elsewhere",
    }),
    "business",
  )!;
  assert.equal(copy.subject, "We removed an attachment from your campaign");
  assert.equal(copy.button, "See your campaign");
  assert.equal(copy.href, "/business/campaigns/c1");
  const text = all(copy);
  assert.match(text, /Mood board/);
  assert.match(text, /Summer launch/);
  assert.match(text, /rest of your campaign is unchanged/);
  const quote = copy.blocks.find((b) => b.type === "quote");
  assert.equal(
    quote?.type === "quote" ? quote.text : null,
    "Leads to a shop elsewhere",
  );
});

test("chat emails steer the deal back onto Pitchype", () => {
  assert.match(
    all(describeEmail(row("new_message", TYPICAL), "influencer")!),
    /escrow/,
  );
});

test("no emoji anywhere in the copy", () => {
  for (const kind of Object.keys(EMAIL_POLICY)) {
    for (const role of ROLES) {
      const text = all(describeEmail(row(kind, TYPICAL), role)!);
      assert.ok(
        !/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u.test(text),
        kind,
      );
    }
  }
});

test("a subject that starts with the fallback title is capitalised", () => {
  const copy = describeEmail(row("campaign_approved", {}), "business")!;
  assert.match(copy.subject, /^Your campaign/);
});

test("a Hype email names the fan, the amount, the creator's share and the fan's message", () => {
  const copy = describeEmail(row("hype_received", TYPICAL), "influencer");
  assert.ok(copy);
  assert.equal(copy.subject, "Ada sent you a ₦1,000 Hype");
  const words = emailText(copy);
  assert.match(words, /₦950 is yours after our 5%/);
  assert.match(words, /9 Dec 2026/);
  assert.match(words, /Love the recipes!/);
  assert.equal(copy.href, "/hypes");
});

test("an anonymous Hype email says someone", () => {
  const copy = describeEmail(
    row("hype_received", { ...TYPICAL, supporterName: null }),
    "influencer",
  );
  assert.equal(copy?.subject, "Someone sent you a ₦1,000 Hype");
});

test("a reversed Hype email says what was taken, what's owed and that withdrawals are paused", () => {
  const copy = describeEmail(row("hype_reversed", TYPICAL), "influencer");
  assert.ok(copy);
  assert.equal(copy.subject, "A ₦1,000 Hype was reversed by the fan’s bank");
  const words = emailText(copy);
  assert.match(words, /₦300/);
  assert.match(
    words,
    /You owe ₦650\. Withdrawals are paused until it’s cleared\./,
  );
});

test("a rate request email tells the creator what they'd earn and to answer within 5 days", () => {
  const copy = describeEmail(
    row("rate_request_received", TYPICAL),
    "influencer",
  );
  assert.ok(copy);
  const words = emailText(copy);
  assert.match(words, /Tolu Eats/);
  assert.match(words, /2 Instagram reels/);
  assert.match(words, /₦80,000/);
  assert.match(words, /5 days/);
  // The fee is the 5% with a ₦500 minimum, so the copy doesn't name a rate.
  assert.ok(!/5%/.test(words));
  assert.equal(copy.href, "/requests");
});

test("an accepted request email gives the brand 48 hours and the total with our fee, in naira", () => {
  const copy = describeEmail(row("rate_request_accepted", TYPICAL), "business");
  assert.ok(copy);
  const words = emailText(copy);
  assert.match(words, /48 hours/);
  assert.match(words, /₦84,000/);
  assert.ok(!/8000000|8400000/.test(words), "no raw kobo");
});

test("a declined request email quotes the reason only when there is one", () => {
  const withReason = describeEmail(
    row("rate_request_declined", { ...TYPICAL, reason: "Fully booked" }),
    "business",
  );
  assert.match(emailText(withReason!), /Fully booked/);
  const without = describeEmail(
    row("rate_request_declined", { ...TYPICAL, reason: undefined }),
    "business",
  );
  assert.ok(!without!.blocks.some((b) => b.type === "quote"));
});

test("a lapsed request email is plain and invites another request", () => {
  const words = emailText(
    describeEmail(row("rate_request_lapsed", TYPICAL), "business")!,
  );
  assert.match(words, /didn’t answer/);
  assert.match(words, /another/);
});

test("a rate-card order's lapse and cancel emails never talk about applying or applicants", () => {
  const facts = { ...TYPICAL, rate_card: true };
  const words = (kind: string, role: (typeof ROLES)[number], extra = {}) => {
    const copy = describeEmail(row(kind, { ...facts, ...extra }), role);
    return copy ? emailText(copy) : "";
  };
  const business = words("hire_lapsed", "business");
  const creator = words("hire_lapsed", "influencer");
  assert.match(business, /new request/i);
  assert.match(creator, /new request/i);
  assert.doesNotMatch(business, /place is open|applies again|applicants/i);
  assert.doesNotMatch(creator, /apply again|campaign page/i);
  assert.equal(
    describeEmail(row("hire_lapsed", facts), "influencer")?.href,
    "/requests",
  );
  assert.doesNotMatch(
    words("funded_hire_cancelled", "business"),
    /applicants/i,
  );
  assert.doesNotMatch(
    words("engagement_settled", "business", {
      status: "refunded",
      outcome: "refund_creator_fault",
      settled_by: "influencer",
    }),
    /applicants/i,
  );
});
test("audience emails stay neutral and point to a recheck", () => {
  for (const kind of [
    "audience_flagged",
    "audience_cleared",
    "audience_recheck_done",
  ]) {
    for (const extra of [
      {},
      { reason: "cutoff" },
      { state: "not_enough_posts" },
    ]) {
      const copy = describeEmail(
        row(kind, { ...TYPICAL, ...extra }),
        "influencer",
      )!;
      assert.doesNotMatch(all(copy), /fake|bought|fraud/i, kind);
      // Straight to the platform's figures on the profile.
      assert.equal(copy.href, "/profile#audience-instagram");
    }
  }
  const flagged = all(
    describeEmail(row("audience_flagged", TYPICAL), "influencer")!,
  );
  assert.match(flagged, /median of 260 views/);
  assert.match(flagged, /7,394 followers/);
  assert.match(flagged, /recheck/);
  const stillLow = all(
    describeEmail(row("audience_recheck_done", TYPICAL), "influencer")!,
  );
  assert.match(stillLow, /still low/);
});

test("a flag email never promises a recheck the creator may not have yet", () => {
  const checked = describeEmail(
    row("audience_flagged", TYPICAL),
    "influencer",
  )!;
  assert.equal(checked.button, "See your figures");
  assert.match(all(checked), /We looked at your recent Instagram posts/);

  // A cut-off change looked at nobody's posts.
  const cutoff = describeEmail(
    row("audience_flagged", { ...TYPICAL, reason: "cutoff" }),
    "influencer",
  )!;
  assert.equal(cutoff.button, "See your figures");
  assert.doesNotMatch(all(cutoff), /we looked/i);
  assert.match(all(cutoff), /latest check/);
  assert.match(all(cutoff), /median of 260 views/);
});

test("a cleared email says why the note went", () => {
  const cleared = (data: Record<string, unknown>) =>
    describeEmail(row("audience_cleared", data), "influencer")!;
  const fits = cleared({ platform: "instagram", state: "fits" });
  assert.equal(fits.subject, "Your Instagram views now fit your audience size");

  const few = cleared({ platform: "instagram", state: "not_enough_posts" });
  assert.equal(
    few.subject,
    "We couldn’t find enough recent Instagram posts to check your views",
  );
  assert.doesNotMatch(all(few), /now fit|in line with/);
  assert.match(all(few), /for now/);

  const cutoff = cleared({
    platform: "instagram",
    state: "fits",
    reason: "cutoff",
  });
  assert.equal(
    cutoff.subject,
    "The note about low views on your Instagram posts no longer applies",
  );
  assert.doesNotMatch(all(cutoff), /we looked|again|in line with/i);

  // A notice from before the state was recorded keeps today's words.
  assert.equal(
    cleared({ platform: "instagram" }).subject,
    "Your Instagram views now fit your audience size",
  );
});

test("rating emails name the other side and lead to the hire", () => {
  const business = describeEmail(
    row("rating_requested", {
      engagement_id: "e1",
      role: "business",
      name: "Tolu Eats",
    }),
    "business",
  )!;
  assert.match(business.subject, /Tolu Eats/);
  assert.match(all(business), /14 days/);
  assert.equal(business.href, "/business/engagements/e1");

  const creator = describeEmail(
    row("rating_requested", {
      engagement_id: "e1",
      role: "influencer",
      name: "Ada Kitchen",
    }),
    "influencer",
  )!;
  assert.match(creator.subject, /Ada Kitchen/);
  assert.equal(creator.href, "/jobs/e1");

  const reply = describeEmail(
    row("rating_reply", { engagement_id: "e1", name: "Tolu Eats" }),
    "influencer",
  )!;
  assert.match(reply.subject, /Tolu Eats replied/);
});

test("a removed rating email quotes the reason and never says whose it was", () => {
  for (const role of ROLES) {
    const text = all(
      describeEmail(
        row("rating_hidden", {
          engagement_id: "e1",
          reason: "It named a private person.",
        }),
        role,
      )!,
    );
    assert.match(text, /Why: It named a private person\./);
    assert.doesNotMatch(text, /your rating|their rating|you wrote|about you/i);
  }
});

test("rating emails call it a hire for businesses and a job for creators", () => {
  for (const kind of ["rating_revealed", "rating_hidden"]) {
    const business = all(
      describeEmail(
        row(kind, { engagement_id: "e1", reason: "x" }),
        "business",
      )!,
    );
    assert.match(business, /one of your hires/, `${kind} business`);
    assert.doesNotMatch(business, /\bjobs?\b/, `${kind} business`);

    const creator = all(
      describeEmail(
        row(kind, { engagement_id: "e1", reason: "x" }),
        "influencer",
      )!,
    );
    assert.match(creator, /one of your jobs/, `${kind} creator`);
    assert.doesNotMatch(creator, /\bhires?\b/, `${kind} creator`);
  }
});

test("a reconnect email says what to do and that nothing else changed", () => {
  const copy = describeEmail(
    row("social_needs_reconnect", { platform: "tiktok" }),
    "influencer",
  )!;
  assert.equal(copy.subject, "Your TikTok connection needs you");
  assert.equal(copy.button, "Reconnect TikTok");
  assert.equal(copy.href, "/profile#platforms");
  assert.match(all(copy), /keep your figures up to date/);
  assert.match(all(copy), /campaigns and applications are not affected/);
  assert.doesNotMatch(all(copy), /token|error|refused|expired/i);
});

const OFFER_FACTS = {
  ...TYPICAL,
  offer_id: "o1",
  title: "Dry season reels",
  price_kobo: 8_000_000,
  total_kobo: 8_000_000,
  deliver_by: "2026-12-30",
};

test("a rehire offer email tells the creator what they'd earn, the date and to answer within 5 days", () => {
  const copy = describeEmail(
    row("rehire_offer_received", OFFER_FACTS),
    "influencer",
  );
  assert.ok(copy);
  const words = emailText(copy);
  assert.match(words, /Tolu Eats/);
  assert.match(words, /Dry season reels/);
  assert.match(words, /₦80,000/);
  assert.match(words, /₦76,000/);
  assert.match(words, /30 Dec 2026/);
  assert.match(words, /5 days/);
  assert.equal(copy.href, "/requests");
});

test("an accepted offer email gives the brand 48 hours and the price plus our fee", () => {
  const copy = describeEmail(
    row("rehire_offer_accepted", OFFER_FACTS),
    "business",
  );
  assert.ok(copy);
  const words = emailText(copy);
  assert.match(words, /48 hours/);
  // The notice's total is the price before the fee: the email adds the fee.
  assert.match(words, /₦84,000/);
  assert.match(words, /₦80,000/);
  assert.ok(!/8000000|8400000/.test(words), "no raw kobo");
  assert.ok(!/5%/.test(words));
  assert.equal(copy.button, "Pay now");
});

test("a declined offer email quotes the reason only when there is one", () => {
  const withReason = describeEmail(
    row("rehire_offer_declined", { ...OFFER_FACTS, reason: "Fully booked" }),
    "business",
  );
  assert.match(emailText(withReason!), /Fully booked/);
  const without = describeEmail(
    row("rehire_offer_declined", { ...OFFER_FACTS, reason: undefined }),
    "business",
  );
  assert.ok(!without!.blocks.some((b) => b.type === "quote"));
});

test("a lapsed offer email is plain and invites another offer", () => {
  const words = emailText(
    describeEmail(row("rehire_offer_lapsed", OFFER_FACTS), "business")!,
  );
  assert.match(words, /didn’t answer/);
  assert.match(words, /another/);
  assert.match(words, /haven’t been charged/);
});

test("the lapse, cancel and withdrawal emails of a direct request or offer read right for both", () => {
  const facts = { ...TYPICAL, rate_card: true };
  const words = (kind: string, role: (typeof ROLES)[number], extra = {}) => {
    const copy = describeEmail(row(kind, { ...facts, ...extra }), role);
    return copy ? emailText(copy) : "";
  };
  assert.match(words("hire_lapsed", "business"), /new request or offer/i);
  assert.match(words("hire_lapsed", "influencer"), /new request or offer/i);
  assert.match(
    words("funded_hire_cancelled", "business"),
    /new request or offer/i,
  );
  assert.match(
    words("engagement_settled", "business", {
      status: "refunded",
      outcome: "refund_creator_fault",
      settled_by: "influencer",
    }),
    /new request or offer/i,
  );
});

test("a draft for review gives the business the date and the silence sentence", () => {
  for (const kind of ["draft_submitted", "draft_reminder"]) {
    const copy = describeEmail(row(kind, TYPICAL), "business")!;
    const words = emailText(copy);
    assert.match(words, /24 Dec, 11:00/, kind);
    assert.ok(words.includes(DRAFT_SILENCE_NOTICE), kind);
    assert.equal(copy.href, "/business/engagements/e1", kind);
  }
  assert.match(
    describeEmail(row("draft_reminder", TYPICAL), "business")!.subject,
    /1 day left/,
  );
});

test("an approved draft email tells the creator they can post", () => {
  const copy = describeEmail(row("draft_approved", TYPICAL), "influencer")!;
  assert.match(emailText(copy), /post/i);
  assert.equal(copy.href, "/jobs/e1");
});

test("a draft sent back lists each reason", () => {
  const copy = describeEmail(
    row("draft_changes_requested", TYPICAL),
    "influencer",
  )!;
  const list = copy.blocks.find((b) => b.type === "list");
  assert.deepEqual(list?.type === "list" ? list.items : null, TYPICAL.reasons);
  assert.match(emailText(copy), /new draft/);
});

test("an automatic approval names who may post, differently for each side", () => {
  const business = emailText(
    describeEmail(row("draft_auto_approved", TYPICAL), "business")!,
  );
  const creator = emailText(
    describeEmail(row("draft_auto_approved", TYPICAL), "influencer")!,
  );
  assert.match(business, /Tolu Eats can post/);
  assert.match(business, /didn’t answer/);
  assert.match(creator, /you can post/i);
  assert.match(creator, /didn’t answer/);
  assert.notEqual(business, creator);
});

test("the warning email says what is removed, when, and that the agreement is unchanged", () => {
  const creator = describeEmail(
    row("media_expiring", {
      audience: "creator",
      count: 1,
      date: "2027-03-20",
      engagement_id: "e1",
      campaign_title: "Zobo week",
    }),
    "influencer",
  )!;
  assert.equal(creator.button, "Download your video");
  assert.match(all(creator), /20 Mar 2027/);
  assert.match(all(creator), /Zobo week/);
  assert.match(all(creator), /payment/i);
  const business = describeEmail(
    row("media_expiring", {
      audience: "business",
      count: 2,
      date: "2027-03-20",
      engagement_id: "e1",
      campaign_title: "Zobo week",
    }),
    "business",
  )!;
  assert.equal(business.button, "Download the videos");
  assert.match(all(business), /2 videos/);
  assert.match(all(business), /agreement.*(unchanged|doesn.t change)/i);
});

test("the removal email quotes an admin's reason and says nothing of one otherwise", () => {
  const admin = describeEmail(
    row("media_removed", {
      audience: "creator",
      count: 1,
      engagement_id: "e1",
      campaign_title: "Zobo week",
      note: "Shows a phone number",
    }),
    "influencer",
  )!;
  const quote = admin.blocks.find((b) => b.type === "quote");
  assert.equal(
    quote?.type === "quote" ? quote.text : null,
    "Shows a phone number",
  );
  const aged = describeEmail(
    row("media_removed", {
      audience: "creator",
      count: 1,
      engagement_id: "e1",
      campaign_title: "Zobo week",
    }),
    "influencer",
  )!;
  assert.ok(!aged.blocks.some((b) => b.type === "quote"));
  assert.match(all(aged), /90 days/);
});
