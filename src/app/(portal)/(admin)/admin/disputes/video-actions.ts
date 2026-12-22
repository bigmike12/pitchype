"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import { removeSubmissionVideo } from "@/lib/db/submissions";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { isUuid, text, type FormState } from "@/lib/form-data";

export type RemoveVideoState = FormState<"reason">;

const REASON_HINT = "Write 2 to 200 characters.";

/**
 * An admin takes a creator's submission video off a hire, with a reason both
 * people on the hire read (the database checks the role again, records the
 * moderation event and sends the notices).
 */
export async function removeSubmissionVideoAction(
  _previous: RemoveVideoState,
  form: FormData,
): Promise<RemoveVideoState> {
  await requireRole("admin");
  const id = text(form, "id");
  const reason = text(form, "reason").trim().replace(/\s+/g, " ");
  if (!isUuid(id)) return { status: "error", message: "Unknown video." };
  if (reason.length < 2 || reason.length > 200) {
    return {
      status: "error",
      errors: { reason: REASON_HINT },
      values: { reason },
    };
  }

  let outcome: "ok" | "gone";
  try {
    outcome = await removeSubmissionVideo(id, reason);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("(22023)")) {
      return {
        status: "error",
        errors: { reason: REASON_HINT },
        values: { reason },
      };
    }
    if (message.includes("(42501)")) {
      return { status: "error", message: "Only admins can remove videos." };
    }
    throw error;
  }
  if (outcome === "gone") {
    return { status: "error", message: "That video was already removed." };
  }
  sendEmailsAfterResponse();
  refresh();
  return { status: "idle" };
}
