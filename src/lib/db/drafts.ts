// Post drafts ("approval before posting"): the only code that calls the draft
// functions in the database (CLAUDE.md §2a). The state changes and every check
// that matters are in the database functions (20261222100100, 20261222100200).

import "server-only";

import type { DraftDeadlineCounts } from "@/lib/review-deadlines";
import { createAdminClient } from "@/lib/supabase/admin";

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
