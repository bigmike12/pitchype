import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DRAFT_CAPTION_MAX,
  MAX_DRAFT_LINKS,
  approvedDraft,
  approvedDraftLinkCount,
  draftWordsForPieces,
  DRAFT_SILENCE_NOTICE,
  DRAFT_STATUS_WORDS,
  canSendDraftBack,
  creatorDraftStage,
  draftDeadlineWords,
  draftWaitingTask,
  parseDraftsWaiting,
  waitingDraft,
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
  assert.equal(
    parseDraftsRequired(formWith({ payment_model: "fixed" })),
    false,
  );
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
  assert.equal(
    parseDraftsRequired(formWith({ draftsRequired: "true" })),
    false,
  );
  assert.equal(parseDraftsRequired(formWith({ draftsRequired: "" })), false);
});

test("a form with no payment model (the UGC form) takes the tick as it is", () => {
  assert.equal(parseDraftsRequired(formWith({ draftsRequired: "on" })), true);
});

// The draft screens -------------------------------------------------------------------------------------------

type DraftView = import("./drafts.ts").DraftView;

/** A hire's drafts as the screens read them; one entry per draft, in order. */
function hireWith(
  views: DraftView[],
  { required = true }: { required?: boolean } = {},
) {
  return parseHireDrafts({
    required,
    rounds_used: views.length,
    rounds_left: Math.max(0, 4 - views.length),
    drafts: views.map((view, index) => ({
      id: `d${index + 1}`,
      round: index + 1,
      links: [DRIVE],
      caption: null,
      status: view === "closed" ? "pending_review" : view,
      effective_status: view,
      created_at: "2026-12-20T10:00:00Z",
      review_by: "2026-12-23T10:00:00Z",
      decided_at: null,
      decided_by: null,
      change_reasons: view === "changes_requested" ? ["Show the label"] : null,
    })),
  });
}

test("the creator's stage: no rule, a read that failed or can't be read, all leave the final form as it is", () => {
  assert.equal(
    creatorDraftStage(hireWith([], { required: false })),
    "not_required",
  );
  assert.equal(creatorDraftStage("failed"), "not_required");
  assert.equal(
    creatorDraftStage({ ok: false, reason: "unreadable" }),
    "not_required",
  );
  assert.equal(
    creatorDraftStage({ ok: false, reason: "no_such_engagement" }),
    "not_required",
  );
});

test("the creator's stage: a required hire with no draft sends one, then waits, then (changes asked) sends another", () => {
  assert.equal(creatorDraftStage(hireWith([])), "send");
  assert.equal(creatorDraftStage(hireWith(["pending_review"])), "waiting");
  assert.equal(creatorDraftStage(hireWith(["changes_requested"])), "send");
  assert.equal(
    creatorDraftStage(hireWith(["changes_requested", "pending_review"])),
    "waiting",
  );
});

test("the creator's stage: one approved draft, by the business or by silence, opens the final form for good", () => {
  assert.equal(creatorDraftStage(hireWith(["approved"])), "approved");
  assert.equal(creatorDraftStage(hireWith(["auto_approved"])), "approved");
  assert.equal(
    creatorDraftStage(hireWith(["changes_requested", "approved"])),
    "approved",
  );
});

test("the creator's stage: four drafts and none approved is a dead end said out loud, not a form", () => {
  assert.equal(
    creatorDraftStage(
      hireWith([
        "changes_requested",
        "changes_requested",
        "changes_requested",
        "closed",
      ]),
    ),
    "none_left",
  );
});

test("the draft waiting for an answer is the pending one, and a lapsed or closed draft is not waiting", () => {
  const read = hireWith(["changes_requested", "pending_review"]);
  assert.ok(read.ok);
  assert.equal(waitingDraft(read.drafts)?.id, "d2");
  const lapsed = hireWith(["auto_approved"]);
  assert.ok(lapsed.ok);
  assert.equal(waitingDraft(lapsed.drafts), undefined);
  const closed = hireWith(["closed"]);
  assert.ok(closed.ok);
  assert.equal(waitingDraft(closed.drafts), undefined);
});

test("the approved draft is the latest approved or auto-approved one, and its link count is what the plan reads", () => {
  const none = hireWith(["pending_review"]);
  assert.ok(none.ok);
  assert.equal(approvedDraft(none.drafts), undefined);
  assert.equal(approvedDraftLinkCount(none.drafts), null);

  const approved = hireWith(["changes_requested", "approved"]);
  assert.ok(approved.ok);
  assert.equal(approvedDraft(approved.drafts)?.id, "d2");
  // hireWith gives each draft one link
  assert.equal(approvedDraftLinkCount(approved.drafts), 1);

  const lapsed = hireWith(["auto_approved"]);
  assert.ok(lapsed.ok);
  assert.equal(approvedDraftLinkCount(lapsed.drafts), 1);

  const closed = hireWith(["closed"]);
  assert.ok(closed.ok);
  assert.equal(approvedDraftLinkCount(closed.drafts), null);
});

test("draftWordsForPieces says the plan's rule with the real number, and that a job over the draft's link limit sends the files again", () => {
  assert.equal(
    draftWordsForPieces(3),
    "Send one link per piece (3 pieces) and your draft can stand as your delivery; otherwise you’ll send the files again with your live post.",
  );
  assert.match(draftWordsForPieces(1), /one link per piece \(1 piece\)/);
  assert.match(draftWordsForPieces(MAX_DRAFT_LINKS), /\(5 pieces\)/);
  assert.equal(
    draftWordsForPieces(7),
    "A draft holds up to 5 links and this job has 7 pieces, so you’ll send the files again with your live post.",
  );
});

test("only the first three drafts can be sent back", () => {
  assert.deepEqual([1, 2, 3, 4].map(canSendDraftBack), [
    true,
    true,
    true,
    false,
  ]);
});

test("each way a draft can read has its own words", () => {
  assert.deepEqual(DRAFT_STATUS_WORDS, {
    pending_review: "Waiting for approval",
    approved: "Approved",
    auto_approved: "Approved automatically",
    changes_requested: "Changes asked for",
    closed: "Closed",
  });
});

const WAITING_ROW = {
  engagement_id: "e1",
  draft_id: "d1",
  creator_name: "Ada Okafor",
  campaign_title: "Bag launch",
  review_by: "2026-12-23T10:00:00Z",
};

test("drafts_waiting_for_me() rows are read, in the order given", () => {
  const second = { ...WAITING_ROW, engagement_id: "e2", draft_id: "d2" };
  assert.deepEqual(parseDraftsWaiting([WAITING_ROW, second]), [
    {
      engagementId: "e1",
      draftId: "d1",
      creatorName: "Ada Okafor",
      campaignTitle: "Bag launch",
      reviewBy: "2026-12-23T10:00:00Z",
    },
    {
      engagementId: "e2",
      draftId: "d2",
      creatorName: "Ada Okafor",
      campaignTitle: "Bag launch",
      reviewBy: "2026-12-23T10:00:00Z",
    },
  ]);
  assert.deepEqual(parseDraftsWaiting([]), []);
});

test("an answer that isn't a list of rows is unreadable, never an empty list", () => {
  assert.equal(parseDraftsWaiting(null), null);
  assert.equal(parseDraftsWaiting({}), null);
  assert.equal(parseDraftsWaiting("[]"), null);
  assert.equal(
    parseDraftsWaiting([WAITING_ROW, { ...WAITING_ROW, review_by: 5 }]),
    null,
  );
  assert.equal(
    parseDraftsWaiting([{ ...WAITING_ROW, creator_name: null }]),
    null,
  );
  assert.equal(parseDraftsWaiting([null]), null);
});

test("the Needs you row names the creator and the answer-by date, and says what silence does", () => {
  const [row] = parseDraftsWaiting([WAITING_ROW]) ?? [];
  const task = draftWaitingTask(row, (iso) => `date of ${iso}`);
  assert.equal(
    task.title,
    "Draft waiting: Ada Okafor, answer by date of 2026-12-23T10:00:00Z",
  );
  assert.equal(
    task.detail,
    "For “Bag launch”. If you don’t answer, it’s approved automatically.",
  );
});
