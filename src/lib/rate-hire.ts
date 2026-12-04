import "server-only";

// What rating a hire does after the caller has been authenticated: shared by
// the business's and the creator's Server Actions (the only difference is
// who is signed in). The database checks the caller is on the hire, that it
// can be rated and that rating hasn't closed.

import { refresh } from "next/cache";

import { deleteHireRating, rateHire } from "@/lib/db/ratings";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { isUuid, text, type FormState } from "@/lib/form-data";
import { parseRating } from "@/lib/ratings";
import { refusalText } from "@/lib/refusals";

export type RateHireState = FormState<"stars" | "comment">;
export type DeleteHireRatingState = FormState<never>;

/** Gives or changes the signed-in party's rating of the other side. */
export async function rateHireFromForm(form: FormData): Promise<RateHireState> {
  const engagementId = text(form, "engagementId");
  if (!isUuid(engagementId)) {
    return { status: "error", message: refusalText("no_such_engagement") };
  }
  const parsed = parseRating(text(form, "stars"), text(form, "comment"));
  if (!parsed.ok) return { status: "error", errors: parsed.errors };

  const result = await rateHire(
    engagementId,
    parsed.value.stars,
    parsed.value.comment,
  );
  // Refresh on a refusal too: rating may have closed under the person.
  refresh();
  if (!result.ok) {
    if (result.reason === "rating_contact_details") {
      return {
        status: "error",
        errors: { comment: refusalText(result.reason) },
      };
    }
    return { status: "error", message: refusalText(result.reason) };
  }
  // The second rating reveals both, and the other side is told.
  sendEmailsAfterResponse();
  return { status: "success", message: "Your rating is saved." };
}

/** Removes the signed-in party's rating while it is still hidden. */
export async function deleteHireRatingFromForm(
  form: FormData,
): Promise<DeleteHireRatingState> {
  const engagementId = text(form, "engagementId");
  if (!isUuid(engagementId)) {
    return { status: "error", message: refusalText("no_such_engagement") };
  }
  const result = await deleteHireRating(engagementId);
  refresh();
  if (!result.ok) {
    return { status: "error", message: refusalText(result.reason) };
  }
  return { status: "success", message: "Your rating is removed." };
}
