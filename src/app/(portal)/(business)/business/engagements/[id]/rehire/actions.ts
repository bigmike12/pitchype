"use server";

import { redirect } from "next/navigation";

import { requireRole } from "@/lib/auth";
import { lagosToday } from "@/lib/campaign";
import { sendRehireOffer } from "@/lib/db/rehire";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { isUuid, text, typedValues, type FormState } from "@/lib/form-data";
import {
  checkRehireOffer,
  parseRehireOfferForm,
  rehireRefusalText,
} from "@/lib/rehire";

// Field names are the form's own (the campaign forms' and the UGC form's), so
// any string can carry an error.
export type SendRehireOfferState = FormState<string>;

/**
 * A business offers a creator it already worked with a new job. The database
 * checks the hire is the business's own and finished in full, the standing of
 * both people, the limits and every term the creator will agree to; this
 * checks the session, the role and the shape of the form first and turns a
 * refusal into words.
 */
export async function sendRehireOfferAction(
  _previous: SendRehireOfferState,
  form: FormData,
): Promise<SendRehireOfferState> {
  await requireRole("business");
  const engagementId = text(form, "engagementId");
  const input = parseRehireOfferForm(form);
  if (!isUuid(engagementId) || input === null) {
    return {
      status: "error",
      message: "That didn’t work. Try again.",
      values: typedValues(form),
    };
  }

  const checked = checkRehireOffer(input, lagosToday());
  if (!checked.ok) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      errors: { [checked.field]: checked.message },
      values: typedValues(form),
    };
  }

  const result = await sendRehireOffer({ ...checked.offer, engagementId });
  if (!result.ok) {
    return {
      status: "error",
      message: rehireRefusalText(result.reason),
      values: typedValues(form),
    };
  }
  // Before the redirect, which throws and would skip anything below it.
  sendEmailsAfterResponse();
  redirect("/business/requests#offers");
}
