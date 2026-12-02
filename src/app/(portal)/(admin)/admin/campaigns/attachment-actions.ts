"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import { removeCampaignAttachment } from "@/lib/db/campaign-files";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { isUuid, text, type FormState } from "@/lib/form-data";

export type RemoveAttachmentState = FormState<"reason">;

const REASON_HINT = "Write 2 to 200 characters.";

/**
 * An admin takes one file or link off a campaign, at any status, with a
 * reason the business sees (the database checks the role again, records the
 * moderation event and sends the notice). On success the page refreshes and
 * the item, and with it this form, is gone.
 */
export async function removeAttachmentAction(
  _previous: RemoveAttachmentState,
  form: FormData,
): Promise<RemoveAttachmentState> {
  await requireRole("admin");
  const what = text(form, "what");
  const id = text(form, "id");
  const reason = text(form, "reason").trim().replace(/\s+/g, " ");
  if ((what !== "file" && what !== "link") || !isUuid(id)) {
    return { status: "error", message: "Unknown attachment." };
  }
  if (reason.length < 2 || reason.length > 200) {
    return {
      status: "error",
      errors: { reason: REASON_HINT },
      values: { reason },
    };
  }

  let outcome: "ok" | "gone";
  try {
    outcome = await removeCampaignAttachment(what, id, reason);
  } catch (error) {
    // The database's own refusals, as removeCampaignAttachment reports them.
    const message = error instanceof Error ? error.message : "";
    if (message.includes("(22023)")) {
      return {
        status: "error",
        errors: { reason: REASON_HINT },
        values: { reason },
      };
    }
    if (message.includes("(42501)")) {
      return {
        status: "error",
        message: "Only admins can remove attachments.",
      };
    }
    throw error;
  }
  // No refresh here: that would take the item, and this message, off the page.
  if (outcome === "gone") {
    return {
      status: "error",
      message: "That attachment was already removed.",
    };
  }

  sendEmailsAfterResponse();
  refresh();
  return { status: "idle" };
}
