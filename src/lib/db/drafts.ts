// Post drafts ("approval before posting"): the only code that calls the draft
// functions in the database (CLAUDE.md §2a). The state changes and every check
// that matters are in the database functions (20261222100100, 20261222100200).

import "server-only";

import {
  parseDraftsWaiting,
  parseHireDrafts,
  type DraftWaiting,
  type HireDrafts,
} from "@/lib/drafts";
import type { DraftDeadlineCounts } from "@/lib/review-deadlines";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";

import { refused, type Result } from "./refusal";

export type { DraftWaiting, HireDrafts };

// The generated types don't model SQL nulls for function arguments.
const nullable = <T>(value: T | null) => value as T;

// The person's own actions ------------------------------------------------------------------------

/**
 * The creator sends the business a draft: 1 to 5 https links and an optional
 * caption. Returns the draft's id. The database checks it's this creator's
 * running hire, that the campaign asks for drafts, and the rounds.
 */
export async function submitPostDraft(
  engagementId: string,
  links: string[],
  caption: string | null,
): Promise<Result<string>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("submit_post_draft", {
    engagement: engagementId,
    links,
    caption: nullable<string>(caption),
  });
  if (error) return refused(error, "submit post draft");
  return { ok: true, value: data };
}

/**
 * The business approves the waiting draft. `auto_approved` means its 3 days
 * had already passed, so it was approved for them.
 */
export async function approvePostDraft(
  draftId: string,
): Promise<Result<"approved" | "auto_approved">> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("approve_post_draft", {
    draft: draftId,
  });
  if (error) return answerRefused(error, "approve post draft");
  return {
    ok: true,
    value: data === "auto_approved" ? "auto_approved" : "approved",
  };
}

/**
 * The business sends the waiting draft back with 1 to 5 reasons (not the
 * fourth draft: `approval_only`). `auto_approved` means its 3 days had already
 * passed, so it was approved instead.
 */
export async function requestDraftChanges(
  draftId: string,
  reasons: string[],
): Promise<Result<"changes_requested" | "auto_approved">> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("request_draft_changes", {
    draft: draftId,
    reasons,
  });
  if (error) return answerRefused(error, "request draft changes");
  return {
    ok: true,
    value: data === "auto_approved" ? "auto_approved" : "changes_requested",
  };
}

/** A draft the caller can't act on answers P0002, which says nothing about drafts that aren't theirs. */
function answerRefused(
  error: { code?: string; message: string },
  action: string,
) {
  if (error.code === "P0002")
    return { ok: false, reason: "no_such_draft" } as const;
  return refused(error, action);
}

/**
 * Applies the 3-day rule to the hire's waiting draft now, for the hire's
 * creator or business. True when it approved one. The final submission calls
 * it first, so a draft past its date counts as approved when the gate looks.
 */
export async function applyDraftDeadline(
  engagementId: string,
): Promise<Result<boolean>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("apply_draft_deadline", {
    engagement: engagementId,
  });
  if (error) return refused(error, "apply draft deadline");
  return { ok: true, value: data === true };
}

/**
 * The switch on a campaign's builder, while the campaign is a draft: whether
 * creators must send a draft before they post. `campaign_not_draft` for a
 * campaign that isn't theirs, isn't there or has left draft (all the same
 * answer); `drafts_not_available` for a pay-per-click campaign.
 */
export async function setDraftsRequired(
  campaignId: string,
  required: boolean,
): Promise<Result<null>> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("set_campaign_drafts_required", {
    campaign: campaignId,
    required,
  });
  if (error?.code === "P0002") {
    return { ok: false, reason: "campaign_not_draft" };
  }
  if (error) return refused(error, "set drafts required");
  return { ok: true, value: null };
}

// Reading ----------------------------------------------------------------------------------------------

/**
 * A hire's drafts, for the hire's two people and admins (hire_post_drafts()).
 * A pending draft past its date reads auto_approved and one on a hire that
 * isn't running reads closed. An answer in a shape we don't know is
 * `unreadable`, never "no drafts"; a hire that isn't the caller's reads as
 * `no_such_engagement`.
 */
export async function getHireDrafts(engagementId: string): Promise<HireDrafts> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("hire_post_drafts", {
    engagement: engagementId,
  });
  if (error) {
    if (error.code === "P0001" && error.message === "no_such_engagement") {
      return { ok: false, reason: "no_such_engagement" };
    }
    throw new Error(`hire drafts lookup failed (${error.code})`);
  }
  const read = parseHireDrafts(data);
  if (!read.ok)
    console.error("hire drafts unreadable for engagement", engagementId);
  return read;
}

/**
 * getHireDrafts() for a page that must still draw when the read fails: a
 * failure is logged (its class only) and comes back as "failed", which the
 * screens treat like a campaign with no drafts. The gate in the database is
 * the authority, so a failing read never lets work through and never blocks
 * a campaign that has none.
 */
export async function readHireDrafts(
  engagementId: string,
): Promise<HireDrafts | "failed"> {
  try {
    return await getHireDrafts(engagementId);
  } catch (error) {
    console.error(
      "hire drafts read failed",
      error instanceof Error ? error.name : typeof error,
    );
    return "failed";
  }
}

/**
 * The business's drafts waiting for an answer, soonest answer-by first, for
 * its "Needs you" list (drafts_waiting_for_me(): a business gets its own,
 * everyone else an empty list). A failed or unreadable answer is logged and
 * shows no row: the home page must still draw, and a draft nobody answers is
 * approved by the daily job anyway.
 */
export async function getDraftsWaiting(): Promise<DraftWaiting[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("drafts_waiting_for_me");
  if (error) {
    console.error(`drafts waiting lookup failed (${error.code})`);
    return [];
  }
  const rows = parseDraftsWaiting(data);
  if (rows === null) {
    console.error("drafts waiting unreadable");
    return [];
  }
  return rows;
}

// The daily job ---------------------------------------------------------------------------------------

/**
 * The daily job's step: approves drafts the business didn't answer in 3 days
 * and reminds it once when 2 days or less are left. Safe to run twice or late
 * (run_draft_deadlines()). `failed` counts drafts that couldn't be finished
 * this run; the next run retries them.
 */
export async function runDraftDeadlines(): Promise<DraftDeadlineCounts> {
  const { data, error } = await createAdminClient().rpc("run_draft_deadlines");
  if (error) throw new Error(`draft deadlines failed (${error.code})`);
  const counts =
    typeof data === "object" && data !== null && !Array.isArray(data)
      ? data
      : {};
  const count = (key: string) =>
    typeof counts[key] === "number" ? counts[key] : 0;
  return {
    reminded: count("reminded"),
    autoApproved: count("auto_approved"),
    failed: count("failed"),
  };
}
