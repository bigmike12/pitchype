"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import {
  approvePostDraft,
  getHireDrafts,
  requestDraftChanges,
} from "@/lib/db/drafts";
import {
  draftAnsweredFirstWords,
  parseChangeReasons,
  type DraftView,
} from "@/lib/drafts";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { isUuid, text, type FormState } from "@/lib/form-data";
import { refusalText } from "@/lib/refusals";

export type DraftAnswerState = FormState<"reasons">;

// The time to answer ran out first, so the database approved the draft.
const TIME_RAN_OUT =
  "Your time to answer ran out, so the draft was approved automatically. The creator can post.";

/**
 * Where a draft stands now, for a business whose answer came second
 * (`draft_decided`): read again and worded, so they see the state in plain
 * words instead of an error page. The hire's id comes with the form so the
 * read goes through the same access check as the page.
 */
async function answeredFirst(
  engagementId: string,
  draftId: string,
  intent: "approve" | "changes",
): Promise<DraftAnswerState> {
  let current: DraftView | null = null;
  if (isUuid(engagementId)) {
    // The answer already took effect: a failed read only means we can't say
    // where the draft stands, not that the business should see an error page.
    try {
      const hire = await getHireDrafts(engagementId);
      if (hire.ok) {
        current =
          hire.drafts.find((draft) => draft.id === draftId)?.effectiveStatus ??
          null;
      }
    } catch (error) {
      console.error(
        "draft state read failed",
        error instanceof Error ? error.name : typeof error,
      );
    }
  }
  const words = draftAnsweredFirstWords(current, intent);
  return {
    status: words.matches ? "success" : "error",
    message: words.message,
  };
}

/**
 * The business approves the waiting draft, so the creator can post. The
 * database checks it's this business's hire and that the draft is waiting.
 */
export async function approveDraftAction(
  _previous: DraftAnswerState,
  form: FormData,
): Promise<DraftAnswerState> {
  await requireRole("business");
  const engagementId = text(form, "engagementId");
  const draftId = text(form, "draftId");
  if (!isUuid(draftId)) {
    return { status: "error", message: refusalText("no_such_draft") };
  }
  const result = await approvePostDraft(draftId);
  // Refresh on a refusal too: the draft may have changed under the business.
  refresh();
  if (!result.ok) {
    if (result.reason === "draft_decided") {
      return answeredFirst(engagementId, draftId, "approve");
    }
    return { status: "error", message: refusalText(result.reason) };
  }
  sendEmailsAfterResponse();
  if (result.value === "auto_approved") {
    return { status: "success", message: TIME_RAN_OUT };
  }
  return {
    status: "success",
    message: "You approved the draft. The creator can post.",
  };
}

/**
 * The business sends the waiting draft back with 1 to 5 things to change, one
 * per line. Not the last draft a job allows: that one can only be approved
 * (the database refuses `approval_only`).
 */
export async function requestDraftChangesAction(
  _previous: DraftAnswerState,
  form: FormData,
): Promise<DraftAnswerState> {
  await requireRole("business");
  const engagementId = text(form, "engagementId");
  const draftId = text(form, "draftId");
  if (!isUuid(draftId)) {
    return { status: "error", message: refusalText("no_such_draft") };
  }
  const reasons = parseChangeReasons(text(form, "reasons"));
  if (!reasons.ok) {
    return { status: "error", errors: { reasons: reasons.message } };
  }
  const result = await requestDraftChanges(draftId, reasons.reasons);
  refresh();
  if (!result.ok) {
    if (result.reason === "draft_decided") {
      return answeredFirst(engagementId, draftId, "changes");
    }
    return { status: "error", message: refusalText(result.reason) };
  }
  // Also for "auto_approved": the database approved the draft instead.
  sendEmailsAfterResponse();
  if (result.value === "auto_approved") {
    return { status: "error", message: TIME_RAN_OUT };
  }
  return { status: "success", message: "You sent the draft back." };
}
