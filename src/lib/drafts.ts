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
