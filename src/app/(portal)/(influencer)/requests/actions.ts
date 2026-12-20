"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import { acceptRateRequest, declineRateRequest } from "@/lib/db/rate-card";
import { acceptRehireOffer, declineRehireOffer } from "@/lib/db/rehire";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { isUuid, text, type FormState } from "@/lib/form-data";
import { refusalText } from "@/lib/refusals";
import { rehireRefusalText } from "@/lib/rehire";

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

export type AnswerOfferState = FormState<"reason" | "accept_usage_terms">;

/**
 * A creator accepts a rehire offer: it becomes a hire waiting for the
 * business's payment. A content offer needs the usage terms ticked; the
 * database checks that, the standing of both people and that the delivery date
 * is still far enough away.
 */
export async function acceptRehireOfferAction(
  _previous: AnswerOfferState,
  form: FormData,
): Promise<AnswerOfferState> {
  await requireRole("influencer");
  const id = text(form, "offerId");
  if (!isUuid(id)) {
    return { status: "error", message: "That didn’t work. Try again." };
  }

  const result = await acceptRehireOffer(
    id,
    text(form, "accept_usage_terms") === "on",
  );
  if (!result.ok) {
    // The missing tick is shown beside the tick, where the creator is looking.
    if (result.reason === "usage_terms_not_accepted") {
      return {
        status: "error",
        errors: { accept_usage_terms: rehireRefusalText(result.reason) },
      };
    }
    // Refresh too: an offer that ran out or was withdrawn moves to history.
    refresh();
    return { status: "error", message: rehireRefusalText(result.reason) };
  }
  sendEmailsAfterResponse();
  refresh();
  return { status: "success", message: "Accepted." };
}

/** A creator declines a rehire offer, with an optional reason. */
export async function declineRehireOfferAction(
  _previous: AnswerOfferState,
  form: FormData,
): Promise<AnswerOfferState> {
  await requireRole("influencer");
  const id = text(form, "offerId");
  if (!isUuid(id)) {
    return { status: "error", message: "That didn’t work. Try again." };
  }

  const reason = text(form, "reason").trim();
  const result = await declineRehireOffer(id, reason === "" ? null : reason);
  if (!result.ok) {
    refresh();
    return {
      status: "error",
      message: rehireRefusalText(result.reason),
      values: { reason },
    };
  }
  sendEmailsAfterResponse();
  refresh();
  return { status: "success", message: "Declined." };
}
