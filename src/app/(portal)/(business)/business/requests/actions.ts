"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { requireRole } from "@/lib/auth";
import { sendRateRequest, withdrawRateRequest } from "@/lib/db/rate-card";
import { withdrawRehireOffer } from "@/lib/db/rehire";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { isUuid, text, type FormState } from "@/lib/form-data";
import { parseRateRequest, type RateRequestField } from "@/lib/rate-card";
import { refusalText } from "@/lib/refusals";

export type SendRequestState = FormState<RateRequestField>;

/**
 * A brand sends a request for one line of a creator's rate card. The database
 * checks the line is still on offer, the brief, the limits and who may ask
 * whom; this checks the shape first and turns a refusal into words.
 */
export async function sendRateRequestAction(
  _previous: SendRequestState,
  form: FormData,
): Promise<SendRequestState> {
  await requireRole("business");
  const parsed = parseRateRequest(form);
  if (!parsed.ok) {
    return { status: "error", errors: parsed.errors, values: parsed.values };
  }

  const result = await sendRateRequest(parsed.value);
  if (!result.ok) {
    return {
      status: "error",
      message: refusalText(result.reason),
      values: {
        line: parsed.value.lineId,
        quantity: String(parsed.value.quantity),
        brief: parsed.value.brief,
        ...(parsed.value.draftsRequired ? { draftsRequired: "on" } : {}),
      },
    };
  }
  // Before the redirect, which throws and would skip anything below it.
  sendEmailsAfterResponse();
  redirect("/business/requests");
}

export async function withdrawRateRequestAction(form: FormData): Promise<void> {
  await requireRole("business");
  const id = text(form, "requestId");
  if (!isUuid(id)) return;
  // A request that was answered or ran out meanwhile is refused; the page
  // below shows what happened to it either way.
  await withdrawRateRequest(id);
  refresh();
}

export async function withdrawRehireOfferAction(form: FormData): Promise<void> {
  await requireRole("business");
  const id = text(form, "offerId");
  if (!isUuid(id)) return;
  // An offer that was answered or ran out meanwhile is refused; the page
  // below shows what happened to it either way.
  await withdrawRehireOffer(id);
  refresh();
}
