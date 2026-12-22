// Drafts: a creator sends the business a draft (links to a hosted file and a
// caption) for approval before posting. The pure rules in one module; the
// database functions check the same limits again (the post drafts migration),
// these give the person a message instead of a refusal code. Design:
// docs/superpowers/specs/2026-12-20-post-approval-design.md. No framework or
// provider imports, so Node's test runner can load it.

import { findContactDetails } from "./contact-details.ts";
import type { ParseResult } from "./proof.ts";
import { UGC_DELIVERABLE_HOSTS, checkLink } from "./ugc.ts";

/** How long the business has to answer a draft; then it is approved for them. */
export const DRAFT_REVIEW_DAYS = 3;
/** Drafts per hire. The fourth can only be approved. */
export const MAX_DRAFTS = 4;
export const MAX_DRAFT_LINKS = 5;
export const DRAFT_CAPTION_MAX = 1000;
export const MAX_CHANGE_REASONS = 5;

/** Said wherever the business sees the switch: building, review, request and offer forms, the email. */
export const DRAFT_SILENCE_NOTICE =
  "Creators send you a draft first. You have 3 days to answer each draft. If you don't answer, it's approved automatically and the creator can post.";

/** Said to a creator in a campaign's terms, before they apply. */
export const DRAFT_CREATOR_TERM =
  "You send a draft for approval before you post";

/**
 * Whether a campaign form asks for drafts. Only a tick counts, and a
 * pay-per-click campaign never has them (no final submission to hold), so the
 * switch is cleared there even if it was ticked before the payment model changed.
 */
export function parseDraftsRequired(form: FormData): boolean {
  if (form.get("payment_model") === "per_click") return false;
  return form.get("draftsRequired") === "on";
}

export type DraftStatus =
  "pending_review" | "approved" | "changes_requested" | "auto_approved";

// Counted in characters as the database counts them (code points), so an
// emoji is one.
const length = (text: string) => [...text].length;

type DraftFormErrors = { links?: string; caption?: string };

/**
 * The links (one to five, https, on a file or video host, each different) and
 * the optional caption of a draft. Blank links are ignored; the caption is
 * trimmed, null when empty. Both problems are reported together.
 */
export function parseDraftForm(raw: {
  links: string[];
  caption: string;
}):
  | { ok: true; links: string[]; caption: string | null }
  | { ok: false; errors: DraftFormErrors } {
  const errors: DraftFormErrors = {};

  const typed = raw.links.map((link) => link.trim()).filter((l) => l !== "");
  const links: string[] = [];
  if (typed.length < 1 || typed.length > MAX_DRAFT_LINKS) {
    errors.links = `Add 1 to ${MAX_DRAFT_LINKS} links to your draft.`;
  } else {
    for (const entry of typed) {
      const checked = checkLink(
        entry,
        UGC_DELIVERABLE_HOSTS,
        "Use links from Google Drive, Dropbox, OneDrive, iCloud, WeTransfer, YouTube or Vimeo.",
      );
      if (!checked.ok) {
        errors.links ??= checked.message;
        continue;
      }
      links.push(checked.href);
    }
    if (!errors.links && new Set(links).size !== links.length) {
      errors.links = "Each link needs to be different.";
    }
  }

  const caption = raw.caption.trim();
  if (length(caption) > DRAFT_CAPTION_MAX) {
    errors.caption = `Keep the caption to ${DRAFT_CAPTION_MAX.toLocaleString("en-NG")} characters or fewer.`;
  } else {
    const found = findContactDetails(caption);
    if (found) {
      errors.caption = `Remove the ${found} from the caption. You’ll talk to the business through Pitchype, which keeps your payment protected.`;
    }
  }

  if (errors.links || errors.caption) return { ok: false, errors };
  return { ok: true, links, caption: caption === "" ? null : caption };
}

/** What to change, one reason per line: 1 to 5 reasons of 3 to 500 characters. */
export function parseChangeReasons(
  raw: string,
): ParseResult<"reasons", string[]> {
  const reasons = raw
    .split(/\r?\n/)
    .map((reason) => reason.trim())
    .filter((reason) => reason !== "");
  if (
    reasons.length < 1 ||
    reasons.length > MAX_CHANGE_REASONS ||
    reasons.some((reason) => length(reason) < 3 || length(reason) > 500)
  ) {
    return {
      ok: false,
      message:
        "Give 1 to 5 things to change, one per line, each 3 to 500 characters.",
    };
  }
  return { ok: true, reasons };
}

/** "Answer within 3 days" (rounded up), then hours in the last day, then "Time to answer is up". */
export function draftDeadlineWords(reviewBy: Date, now: Date): string {
  const ms = reviewBy.getTime() - now.getTime();
  if (ms <= 0) return "Time to answer is up";
  const hours = Math.ceil(ms / (60 * 60 * 1000));
  if (hours <= 24) {
    return `Answer within ${hours} ${hours === 1 ? "hour" : "hours"}`;
  }
  return `Answer within ${Math.ceil(hours / 24)} days`;
}

/**
 * A pending draft past `review_by` reads auto_approved: the stored status can
 * lag the deadline (the daily job writes it), so screens read it through here.
 * Whether the hire is still running is the caller's question: a draft on an
 * ended hire reads as closed, which needs the hire's status.
 */
export function effectiveDraftStatus(
  draft: { status: DraftStatus; review_by: string },
  now: Date,
): DraftStatus {
  if (
    draft.status === "pending_review" &&
    now.getTime() >= new Date(draft.review_by).getTime()
  ) {
    return "auto_approved";
  }
  return draft.status;
}

/** Drafts the creator can still send, given how many they have sent. */
export function draftRoundsLeft(count: number): number {
  return Math.max(0, MAX_DRAFTS - count);
}

/** `count` drafts already sent: the next one is the fourth, which the business can only approve (the first three can be sent back). */
export function isFinalDraftRound(count: number): boolean {
  return count >= MAX_DRAFTS - 1;
}

// Reading a hire's drafts -----------------------------------------------------------------------

/** A draft as the hire's pages show it. `closed` is a draft still waiting on a hire that is no longer running. */
export type DraftView = "pending_review" | DraftStatus | "closed";

export type HireDraft = {
  id: string;
  round: number;
  links: string[];
  caption: string | null;
  /** What the database stored. */
  status: DraftStatus;
  /** What it reads as now (lapsed and ended hires included); show this one. */
  effectiveStatus: DraftView;
  createdAt: string;
  reviewBy: string;
  decidedAt: string | null;
  decidedBy: string | null;
  changeReasons: string[] | null;
};

/**
 * A hire's drafts, or a reason they can't be shown: `no_such_engagement` (not
 * the caller's hire) or `unreadable` (an answer in a shape we don't know, which
 * must not read as "no drafts").
 */
export type HireDrafts =
  | {
      ok: true;
      required: boolean;
      roundsUsed: number;
      roundsLeft: number;
      drafts: HireDraft[];
    }
  | { ok: false; reason: "no_such_engagement" | "unreadable" };

const UNREADABLE = { ok: false, reason: "unreadable" } as const;

const DRAFT_STATUSES: readonly string[] = [
  "pending_review",
  "approved",
  "changes_requested",
  "auto_approved",
];

type Obj = { [key: string]: unknown };

const isObj = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const strings = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((v) => typeof v === "string")
    ? (value as string[])
    : null;

function parseDraft(value: unknown): HireDraft | null {
  if (!isObj(value)) return null;
  const { id, round, caption, status, effective_status } = value;
  const links = strings(value.links);
  const { created_at, review_by, decided_at, decided_by } = value;
  const reasons = value.change_reasons;
  const changeReasons = reasons == null ? null : strings(reasons);
  if (
    typeof id !== "string" ||
    typeof round !== "number" ||
    links === null ||
    (caption != null && typeof caption !== "string") ||
    typeof status !== "string" ||
    !DRAFT_STATUSES.includes(status) ||
    typeof effective_status !== "string" ||
    !(
      DRAFT_STATUSES.includes(effective_status) || effective_status === "closed"
    ) ||
    typeof created_at !== "string" ||
    typeof review_by !== "string" ||
    (decided_at != null && typeof decided_at !== "string") ||
    (decided_by != null && typeof decided_by !== "string") ||
    (reasons != null && changeReasons === null)
  ) {
    return null;
  }
  return {
    id,
    round,
    links,
    caption: caption ?? null,
    status: status as DraftStatus,
    effectiveStatus: effective_status as DraftView,
    createdAt: created_at,
    reviewBy: review_by,
    decidedAt: decided_at ?? null,
    decidedBy: decided_by ?? null,
    changeReasons,
  };
}

/**
 * Reads what hire_post_drafts() returns. Anything that isn't the shape the
 * function documents is `unreadable`: a screen must say so, not show a hire
 * with no drafts.
 */
export function parseHireDrafts(value: unknown): HireDrafts {
  if (!isObj(value)) return UNREADABLE;
  const { required, rounds_used, rounds_left, drafts } = value;
  if (
    typeof required !== "boolean" ||
    typeof rounds_used !== "number" ||
    typeof rounds_left !== "number" ||
    !Array.isArray(drafts)
  ) {
    return UNREADABLE;
  }
  const read = drafts.map(parseDraft);
  if (read.some((draft) => draft === null)) return UNREADABLE;
  return {
    ok: true,
    required,
    roundsUsed: rounds_used,
    roundsLeft: rounds_left,
    drafts: read as HireDraft[],
  };
}

/**
 * The words for a business whose answer came second (the database said
 * `draft_decided`): where the draft stands now. `matches` is true when that is
 * what they were trying to do, so the screen can treat it as done.
 */
export function draftAnsweredFirstWords(
  current: DraftView | null,
  intent: "approve" | "changes",
): { matches: boolean; message: string } {
  switch (current) {
    case "approved":
      return intent === "approve"
        ? {
            matches: true,
            message: "This draft is already approved. The creator can post.",
          }
        : {
            matches: false,
            message:
              "This draft was approved before you sent it back, so it can’t be sent back now.",
          };
    case "auto_approved":
      return intent === "approve"
        ? {
            matches: true,
            message:
              "Your time to answer ran out, so this draft was approved automatically. The creator can post.",
          }
        : {
            matches: false,
            message:
              "Your time to answer ran out, so this draft was approved automatically. It can’t be sent back now.",
          };
    case "changes_requested":
      return intent === "changes"
        ? {
            matches: true,
            message: "This draft has already been sent back to the creator.",
          }
        : {
            matches: false,
            message:
              "This draft was already sent back to the creator, so there’s nothing to approve. They’ll send a new one.",
          };
    case "closed":
      return {
        matches: false,
        message: "This job has ended, so this draft is closed.",
      };
    default:
      return {
        matches: false,
        message:
          "This draft was answered since you opened the page. Check where it stands now.",
      };
  }
}

// The final submission's draft rule -----------------------------------------------------------------

/**
 * Whether the final submission should apply the 3-day rule first: only when
 * the read worked and the campaign asks for drafts. A read that threw or
 * can't be understood proceeds without it: the gate in the database (the
 * `draft_not_approved` refusal) is the authority, and a failing extra read
 * must not stop work on campaigns that have no drafts.
 */
export function shouldApplyDraftDeadline(read: "failed" | HireDrafts): boolean {
  return read !== "failed" && read.ok && read.required;
}

/**
 * What the final submission does with the answer of applying the rule: it
 * stops only on a refusal. A call that failed outright proceeds, for the same
 * reason as above.
 */
export function draftDeadlineVerdict<Reason extends string>(
  applied: "failed" | { ok: true } | { ok: false; reason: Reason },
): { proceed: true } | { proceed: false; reason: Reason } {
  if (applied === "failed" || applied.ok) return { proceed: true };
  return { proceed: false, reason: applied.reason };
}

// The draft screens ---------------------------------------------------------------------------------------

/** How a draft reads on a hire's pages. */
export const DRAFT_STATUS_WORDS: Record<DraftView, string> = {
  pending_review: "Waiting for approval",
  approved: "Approved",
  auto_approved: "Approved automatically",
  changes_requested: "Changes asked for",
  closed: "Closed",
};

/** The draft the business still has to answer: the pending one, not one that lapsed or whose hire ended. */
export function waitingDraft(drafts: HireDraft[]): HireDraft | undefined {
  return drafts.find((draft) => draft.effectiveStatus === "pending_review");
}

/**
 * The hire's approved draft, by the business or by silence: the latest one
 * (there is only ever one, and it stays approved), or undefined while none is.
 */
export function approvedDraft(drafts: HireDraft[]): HireDraft | undefined {
  return [...drafts]
    .sort((a, b) => b.round - a.round)
    .find(
      (draft) =>
        draft.effectiveStatus === "approved" ||
        draft.effectiveStatus === "auto_approved",
    );
}

/** How many links the approved draft carries, null while none is approved (ugcSubmissionPlan()'s third input). */
export function approvedDraftLinkCount(drafts: HireDraft[]): number | null {
  return approvedDraft(drafts)?.links.length ?? null;
}

/**
 * The sentence on a draft form for a UGC job that also asks for live posts:
 * how a draft can stand as the delivery (the rule is ugcSubmissionPlan() in
 * ugc.ts, which this must follow). A draft holds MAX_DRAFT_LINKS links at most,
 * so a job with more pieces than that says the files go again instead.
 */
export function draftWordsForPieces(pieces: number): string {
  if (pieces > MAX_DRAFT_LINKS) {
    return `A draft holds up to ${MAX_DRAFT_LINKS} links and this job has ${pieces} pieces, so you’ll send the files again with your live post.`;
  }
  return `Send one link per piece (${pieces} ${pieces === 1 ? "piece" : "pieces"}) and your draft can stand as your delivery; otherwise you’ll send the files again with your live post.`;
}

/** The first three drafts can be sent back; the fourth can only be approved. */
export function canSendDraftBack(round: number): boolean {
  return round < MAX_DRAFTS;
}

/**
 * Where the creator stands before final work, which decides what their page
 * shows. `not_required` is also what a read that failed or can't be understood
 * gives: the final form stays as it is and the gate in the database
 * (`draft_not_approved`) is the authority, so a failing read never blocks a
 * campaign that has no drafts.
 *   send       a draft can be sent (none yet, or the last was sent back)
 *   waiting    a draft is with the business
 *   approved   one draft is approved, by the business or by silence: final work opens
 *   none_left  four drafts and none approved: not a state the database allows
 *              (the fourth can only be approved), so it is said, not given a form
 */
export function creatorDraftStage(
  read: "failed" | HireDrafts,
): "not_required" | "send" | "waiting" | "approved" | "none_left" {
  if (read === "failed" || !read.ok || !read.required) return "not_required";
  const { drafts } = read;
  if (
    drafts.some(
      (draft) =>
        draft.effectiveStatus === "approved" ||
        draft.effectiveStatus === "auto_approved",
    )
  ) {
    return "approved";
  }
  if (waitingDraft(drafts)) return "waiting";
  return read.roundsLeft > 0 ? "send" : "none_left";
}

/** A draft waiting for the business, for its "Needs you" list. */
export type DraftWaiting = {
  engagementId: string;
  draftId: string;
  creatorName: string;
  campaignTitle: string;
  reviewBy: string;
};

/**
 * Reads what drafts_waiting_for_me() returns. Anything that isn't a list of
 * rows in the documented shape is `null` (unreadable): the home page logs it
 * and shows no row, rather than showing a row made of guesses.
 */
export function parseDraftsWaiting(value: unknown): DraftWaiting[] | null {
  if (!Array.isArray(value)) return null;
  const rows: DraftWaiting[] = [];
  for (const row of value) {
    if (!isObj(row)) return null;
    const { engagement_id, draft_id, creator_name, campaign_title, review_by } =
      row;
    if (
      typeof engagement_id !== "string" ||
      typeof draft_id !== "string" ||
      typeof creator_name !== "string" ||
      typeof campaign_title !== "string" ||
      typeof review_by !== "string"
    ) {
      return null;
    }
    rows.push({
      engagementId: engagement_id,
      draftId: draft_id,
      creatorName: creator_name,
      campaignTitle: campaign_title,
      reviewBy: review_by,
    });
  }
  return rows;
}

/** The words of one "Needs you" row; `formatDate` is the page's date format, so this stays pure. */
export function draftWaitingTask(
  row: DraftWaiting,
  formatDate: (iso: string) => string,
): { title: string; detail: string } {
  return {
    title: `Draft waiting: ${row.creatorName}, answer by ${formatDate(row.reviewBy)}`,
    detail: `For “${row.campaignTitle}”. If you don’t answer, it’s approved automatically.`,
  };
}
