"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth";
import { replyToRating, reportRating } from "@/lib/db/ratings";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { isUuid, text, type FormState } from "@/lib/form-data";
import { parseRatingReply, parseRatingReport } from "@/lib/ratings";
import { refusalText } from "@/lib/refusals";

// The rated person replies to or reports a rating they received. The database
// checks it is theirs, revealed and not hidden; anything else is "no such
// rating" (ratingRefused).

export type ReplyState = FormState<"reply">;
export type ReportRatingState = FormState<"reason" | "note">;

async function requireRatedPerson() {
  const user = await requireUser();
  if (user.role === "admin") redirect("/admin/reports");
}

/** Writes the reply, or changes it within 7 days of the first. */
export async function replyToRatingAction(
  _previous: ReplyState,
  form: FormData,
): Promise<ReplyState> {
  await requireRatedPerson();
  const ratingId = text(form, "ratingId");
  if (!isUuid(ratingId)) {
    return { status: "error", message: refusalText("no_such_rating") };
  }
  const raw = text(form, "reply");
  const parsed = parseRatingReply(raw);
  if (!parsed.ok) {
    return {
      status: "error",
      errors: { reply: parsed.error },
      values: { reply: raw },
    };
  }

  const result = await replyToRating(ratingId, parsed.value);
  // Refresh on a refusal too: the rating may have been hidden meanwhile.
  refresh();
  if (!result.ok) {
    if (result.reason === "rating_contact_details") {
      return {
        status: "error",
        errors: { reply: refusalText(result.reason) },
        values: { reply: raw },
      };
    }
    return {
      status: "error",
      message: refusalText(result.reason),
      values: { reply: raw },
    };
  }
  // The first reply tells the rater.
  sendEmailsAfterResponse();
  return { status: "success", message: "Your reply is saved." };
}

/** Sends the rating to the admins' report queue. */
export async function reportRatingAction(
  _previous: ReportRatingState,
  form: FormData,
): Promise<ReportRatingState> {
  await requireRatedPerson();
  const ratingId = text(form, "ratingId");
  if (!isUuid(ratingId)) {
    return { status: "error", message: refusalText("no_such_rating") };
  }
  const values = { reason: text(form, "reason"), note: text(form, "note") };
  const parsed = parseRatingReport(values.reason, values.note);
  if (!parsed.ok) return { status: "error", errors: parsed.errors, values };

  const result = await reportRating(
    ratingId,
    parsed.value.reason,
    parsed.value.note,
  );
  if (!result.ok) {
    refresh();
    return { status: "error", message: refusalText(result.reason), values };
  }
  return {
    status: "success",
    message: "Thanks for telling us. We’ll look at it.",
  };
}
