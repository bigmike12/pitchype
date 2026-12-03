"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import { acceptRateRequest, declineRateRequest } from "@/lib/db/rate-card";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { isUuid, text, type FormState } from "@/lib/form-data";
import { refusalText } from "@/lib/refusals";

export type AnswerState = FormState<"reason">;

/**
 * A creator answers a request: accept (it becomes a hire waiting for the
 * brand's payment) or decline with an optional reason. Which one is the
 * `intent` of the button that was pressed.
 */
export async function answerRateRequestAction(
  _previous: AnswerState,
  form: FormData,
): Promise<AnswerState> {
  await requireRole("influencer");
  const id = text(form, "requestId");
  const intent = text(form, "intent");
  if (!isUuid(id) || (intent !== "accept" && intent !== "decline")) {
    return { status: "error", message: "That didn’t work. Try again." };
  }

  if (intent === "accept") {
    const result = await acceptRateRequest(id);
    if (!result.ok) {
      // Refresh too: a request that ran out or was withdrawn moves to history.
      refresh();
      return { status: "error", message: refusalText(result.reason) };
    }
    sendEmailsAfterResponse();
    refresh();
    return { status: "success", message: "Accepted." };
  }

  const reason = text(form, "reason").trim();
  const result = await declineRateRequest(id, reason === "" ? null : reason);
  if (!result.ok) {
    refresh();
    return {
      status: "error",
      message: refusalText(result.reason),
      values: { reason },
    };
  }
  sendEmailsAfterResponse();
  refresh();
  return { status: "success", message: "Declined." };
}
