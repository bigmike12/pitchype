import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DRAFT_CAPTION_MAX,
  DRAFT_SILENCE_NOTICE,
  draftDeadlineWords,
  draftRoundsLeft,
  effectiveDraftStatus,
  draftAnsweredFirstWords,
  draftDeadlineVerdict,
  shouldApplyDraftDeadline,
  isFinalDraftRound,
  parseChangeReasons,
  parseDraftForm,
  parseDraftsRequired,
  parseHireDrafts,
} from "./drafts.ts";

const DRIVE = "https://drive.google.com/file/d/abc123/view";

test("the notice says what the spec says, word for word", () => {
  assert.equal(
    DRAFT_SILENCE_NOTICE,
    "Creators send you a draft first. You have 3 days to answer each draft. If you don't answer, it's approved automatically and the creator can post.",
  );
});

test("a draft with one Drive link and no caption is accepted", () => {
  const result = parseDraftForm({ links: [DRIVE], caption: "" });
  assert.deepEqual(result, { ok: true, links: [DRIVE], caption: null });
});

test("blank entries are ignored and the caption is trimmed", () => {
  const result = parseDraftForm({
    links: ["", `  ${DRIVE}  `, "   "],
    caption: "  Love this bag  ",
  });
  assert.deepEqual(result, {
    ok: true,
    links: [DRIVE],
    caption: "Love this bag",
  });
});

test("five links are fine, six are not, none is not", () => {
  const five = [1, 2, 3, 4, 5].map((n) => `https://vimeo.com/${n}`);
  assert.equal(parseDraftForm({ links: five, caption: "" }).ok, true);
  const six = [...five, "https://vimeo.com/6"];
  const tooMany = parseDraftForm({ links: six, caption: "" });
  assert.equal(tooMany.ok, false);
  assert.ok(!tooMany.ok && tooMany.errors.links);
  const none = parseDraftForm({ links: ["", " "], caption: "" });
  assert.equal(none.ok, false);
  assert.ok(!none.ok && none.errors.links);
});

test("links must be https and on a delivery host", () => {
  for (const link of [
    "http://drive.google.com/file/d/abc123/view",
    "https://www.tiktok.com/@zuri/video/1",
    "https://drive.google.com.evil.example/file",
    "https://evildrive.google.com.example/x",
    "not a link",
  ]) {
    const result = parseDraftForm({ links: [link], caption: "" });
    assert.equal(result.ok, false, link);
    assert.ok(!result.ok && result.errors.links, link);
  }
});

test("a subdomain of a delivery host is fine", () => {
  const result = parseDraftForm({
    links: ["https://company.sharepoint.com/sites/x/video.mp4"],
    caption: "",
  });
  assert.equal(result.ok, true);
});

test("the same link twice is refused", () => {
  const result = parseDraftForm({ links: [DRIVE, DRIVE], caption: "" });
  assert.equal(result.ok, false);
  assert.ok(!result.ok && result.errors.links);
});

test("a caption with a phone number is refused, and one too long", () => {
  const phone = parseDraftForm({
    links: [DRIVE],
    caption: "Call me on 0803 123 4567",
  });
  assert.equal(phone.ok, false);
  assert.ok(!phone.ok && phone.errors.caption);
  assert.equal(phone.ok === false && phone.errors.links, undefined);

  const long = parseDraftForm({
    links: [DRIVE],
    caption: "a".repeat(DRAFT_CAPTION_MAX + 1),
  });
  assert.equal(long.ok, false);
  assert.ok(!long.ok && long.errors.caption);
  assert.equal(
    parseDraftForm({ links: [DRIVE], caption: "a".repeat(DRAFT_CAPTION_MAX) })
      .ok,
    true,
  );
});

test("both a bad link and a bad caption are reported together", () => {
  const result = parseDraftForm({
    links: [],
    caption: "mail me at a@b.com",
  });
  assert.equal(result.ok, false);
  assert.ok(!result.ok && result.errors.links && result.errors.caption);
});

test("one to five change reasons, one per line", () => {
  assert.deepEqual(parseChangeReasons("Add the product name"), {
    ok: true,
    reasons: ["Add the product name"],
  });
  const five = ["one one", "two two", "three", "four", "five5"].join("\n");
  const result = parseChangeReasons(five);
  assert.equal(result.ok && result.reasons.length, 5);
});

test("no reasons, six reasons and a two-character reason are refused", () => {
  assert.equal(parseChangeReasons("  \n ").ok, false);
  assert.equal(
    parseChangeReasons(["aaa", "bbb", "ccc", "ddd", "eee", "fff"].join("\n"))
      .ok,
    false,
  );
  assert.equal(parseChangeReasons("ok").ok, false);
  assert.equal(parseChangeReasons("a".repeat(501)).ok, false);
  assert.equal(parseChangeReasons("a".repeat(500)).ok, true);
});

test("a pending draft reads auto_approved exactly at review_by", () => {
  const reviewBy = "2026-12-23T10:00:00.000Z";
  const draft = { status: "pending_review", review_by: reviewBy } as const;
  assert.equal(
    effectiveDraftStatus(draft, new Date("2026-12-23T09:59:59.999Z")),
    "pending_review",
  );
  assert.equal(
    effectiveDraftStatus(draft, new Date(reviewBy)),
    "auto_approved",
  );
});

test("a decided draft never changes with the clock", () => {
  const late = new Date("2027-01-01T00:00:00Z");
  for (const status of [
    "approved",
    "changes_requested",
    "auto_approved",
  ] as const) {
    assert.equal(
      effectiveDraftStatus({ status, review_by: "2026-12-23T10:00:00Z" }, late),
      status,
    );
  }
});

test("rounds: the fourth is the last, and only the first three can be sent back", () => {
  assert.equal(draftRoundsLeft(0), 4);
  assert.equal(draftRoundsLeft(3), 1);
  assert.equal(draftRoundsLeft(4), 0);
  assert.equal(draftRoundsLeft(9), 0);
  assert.equal(isFinalDraftRound(2), false);
  assert.equal(isFinalDraftRound(3), true);
  assert.equal(isFinalDraftRound(4), true);
});

test("deadline words count hours, then days, then say time is up", () => {
  const now = new Date("2026-12-20T10:00:00Z");
  assert.equal(
    draftDeadlineWords(new Date("2026-12-23T10:00:00Z"), now),
    "Answer within 3 days",
  );
  assert.equal(
    draftDeadlineWords(new Date("2026-12-21T09:00:00Z"), now),
    "Answer within 23 hours",
  );
  assert.equal(
    draftDeadlineWords(new Date("2026-12-20T10:30:00Z"), now),
    "Answer within 1 hour",
  );
  assert.equal(
    draftDeadlineWords(new Date("2026-12-20T10:00:00Z"), now),
    "Time to answer is up",
  );
});

const DRAFT_JSON = {
  id: "9b2f1c1e-0000-4000-8000-000000000001",
  round: 1,
  links: [DRIVE],
  caption: "Love this bag",
  status: "pending_review",
  effective_status: "pending_review",
  created_at: "2026-12-20T10:00:00+00:00",
  review_by: "2026-12-23T10:00:00+00:00",
  decided_at: null,
  decided_by: null,
  change_reasons: null,
};

test("hire_post_drafts JSON is read into a hire's drafts", () => {
  const read = parseHireDrafts({
    required: true,
    rounds_used: 2,
    rounds_left: 2,
    drafts: [
      {
        ...DRAFT_JSON,
        round: 1,
        status: "changes_requested",
        effective_status: "changes_requested",
        decided_at: "2026-12-20T12:00:00+00:00",
        decided_by: "9b2f1c1e-0000-4000-8000-000000000002",
        change_reasons: ["Show the logo", "Shorter caption"],
      },
      { ...DRAFT_JSON, id: "9b2f1c1e-0000-4000-8000-000000000003", round: 2 },
    ],
  });
  assert.equal(read.ok, true);
  if (!read.ok) return;
  assert.equal(read.required, true);
  assert.equal(read.roundsUsed, 2);
  assert.equal(read.roundsLeft, 2);
  assert.equal(read.drafts.length, 2);
  assert.deepEqual(read.drafts[0].changeReasons, [
    "Show the logo",
    "Shorter caption",
  ]);
  assert.equal(read.drafts[0].status, "changes_requested");
  assert.equal(read.drafts[1].caption, "Love this bag");
  assert.equal(read.drafts[1].effectiveStatus, "pending_review");
  assert.equal(read.drafts[1].changeReasons, null);
  assert.equal(read.drafts[1].decidedAt, null);
});

test("a campaign without drafts reads as not required, with none", () => {
  const read = parseHireDrafts({
    required: false,
    rounds_used: 0,
    rounds_left: 4,
    drafts: [],
  });
  assert.deepEqual(read, {
    ok: true,
    required: false,
    roundsUsed: 0,
    roundsLeft: 4,
    drafts: [],
  });
});

test("a shape we don't know is an error value, never a quiet default", () => {
  const unreadable = { ok: false, reason: "unreadable" };
  for (const bad of [
    null,
    "nope",
    [],
    {},
    { required: "yes", rounds_used: 0, rounds_left: 4, drafts: [] },
    { required: true, rounds_used: "0", rounds_left: 4, drafts: [] },
    { required: true, rounds_used: 0, rounds_left: 4 },
    { required: true, rounds_used: 0, rounds_left: 4, drafts: {} },
    { required: true, rounds_used: 0, rounds_left: 4, drafts: [{}] },
    {
      required: true,
      rounds_used: 1,
      rounds_left: 3,
      drafts: [{ ...DRAFT_JSON, effective_status: "mystery" }],
    },
    {
      required: true,
      rounds_used: 1,
      rounds_left: 3,
      drafts: [{ ...DRAFT_JSON, links: "https://x" }],
    },
    {
      required: true,
      rounds_used: 1,
      rounds_left: 3,
      drafts: [{ ...DRAFT_JSON, status: "closed" }],
    },
  ]) {
    assert.deepEqual(parseHireDrafts(bad), unreadable, JSON.stringify(bad));
  }
});

test("a draft answered first is worded by its state, with the business's intent kept apart", () => {
  assert.deepEqual(draftAnsweredFirstWords("approved", "approve"), {
    matches: true,
    message: "This draft is already approved. The creator can post.",
  });
  assert.equal(
    draftAnsweredFirstWords("auto_approved", "approve").matches,
    true,
  );
  const late = draftAnsweredFirstWords("auto_approved", "changes");
  assert.equal(late.matches, false);
  assert.match(late.message, /approved automatically/);
  assert.match(late.message, /It can’t be sent back now\./);
  const back = draftAnsweredFirstWords("changes_requested", "changes");
  assert.equal(back.matches, true);
  assert.match(back.message, /sent back/);
  const crossed = draftAnsweredFirstWords("changes_requested", "approve");
  assert.equal(crossed.matches, false);
  assert.match(crossed.message, /sent back/);
  const closed = draftAnsweredFirstWords("closed", "approve");
  assert.equal(closed.matches, false);
  assert.match(closed.message, /ended/);
  const unknown = draftAnsweredFirstWords(null, "approve");
  assert.equal(unknown.matches, false);
  assert.match(unknown.message, /was answered since you opened the page/);
});

test("wrongly typed change_reasons, decided_at and caption are unreadable", () => {
  const one = (draft: object) => ({
    required: true,
    rounds_used: 1,
    rounds_left: 3,
    drafts: [{ ...DRAFT_JSON, ...draft }],
  });
  const unreadable = { ok: false, reason: "unreadable" };
  assert.deepEqual(
    parseHireDrafts(one({ change_reasons: "Show the logo" })),
    unreadable,
  );
  assert.deepEqual(
    parseHireDrafts(one({ change_reasons: ["ok", 3] })),
    unreadable,
  );
  assert.deepEqual(parseHireDrafts(one({ decided_at: 12345 })), unreadable);
  assert.deepEqual(parseHireDrafts(one({ caption: 42 })), unreadable);
});

test("final submission applies the draft rule only after a read that says drafts are required", () => {
  const read = (required: boolean) => ({
    ok: true as const,
    required,
    roundsUsed: 0,
    roundsLeft: 4,
    drafts: [],
  });
  assert.equal(shouldApplyDraftDeadline(read(true)), true);
  assert.equal(shouldApplyDraftDeadline(read(false)), false);
  // The read threw: proceed, the database gate decides.
  assert.equal(shouldApplyDraftDeadline("failed"), false);
  assert.equal(
    shouldApplyDraftDeadline({ ok: false, reason: "unreadable" }),
    false,
  );
  assert.equal(
    shouldApplyDraftDeadline({ ok: false, reason: "no_such_engagement" }),
    false,
  );
});

test("final submission stops only when applying the draft rule was refused", () => {
  assert.deepEqual(draftDeadlineVerdict({ ok: true }), { proceed: true });
  assert.deepEqual(draftDeadlineVerdict("failed"), { proceed: true });
  assert.deepEqual(
    draftDeadlineVerdict({ ok: false, reason: "engagement_locked" }),
    { proceed: false, reason: "engagement_locked" },
  );
});

// The switch on the campaign forms -----------------------------------------------------------------

function formWith(fields: Record<string, string>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

test("a ticked switch on a fixed-price campaign is on", () => {
  assert.equal(
    parseDraftsRequired(
      formWith({ draftsRequired: "on", payment_model: "fixed" }),
    ),
    true,
  );
});

test("an unticked switch is off, and so is one that isn't in the form", () => {
  assert.equal(parseDraftsRequired(formWith({ payment_model: "fixed" })), false);
  assert.equal(parseDraftsRequired(formWith({})), false);
});

test("a pay-per-click campaign clears the switch even if it was left ticked", () => {
  assert.equal(
    parseDraftsRequired(
      formWith({ draftsRequired: "on", payment_model: "per_click" }),
    ),
    false,
  );
});

test("only a tick counts: any other value is off", () => {
  assert.equal(parseDraftsRequired(formWith({ draftsRequired: "true" })), false);
  assert.equal(parseDraftsRequired(formWith({ draftsRequired: "" })), false);
});

test("a form with no payment model (the UGC form) takes the tick as it is", () => {
  assert.equal(parseDraftsRequired(formWith({ draftsRequired: "on" })), true);
});
