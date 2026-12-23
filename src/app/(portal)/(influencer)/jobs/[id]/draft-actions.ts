"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import { submitPostDraft } from "@/lib/db/drafts";
import { scanSubmittedLinks } from "@/lib/db/link-scans";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { parseDraftForm } from "@/lib/drafts";
import { isUuid, text, typedValues, type FormState } from "@/lib/form-data";
import { isSubmitLimited, SUBMIT_LIMITED_MESSAGE } from "@/lib/money-limits";
import { refusalText } from "@/lib/refusals";

// `draftLink` is only in `values`: the typed links, joined, for the form to show again.
export type DraftFormState = FormState<"links" | "caption" | "draftLink">;

/**
 * The creator sends the business a draft to approve before posting. The links
 * (field `draftLink`, one or more) and the caption are checked here against
 * the same rules as the database, because the database has no host list. Order:
 * authenticate, validate, rate limit, scan the links, then send. A flagged
 * link is refused without repeating it; a link the scanners couldn't answer
 * for goes through and the business sees "not scanned", as for UGC delivery.
 * The database checks it's this creator's running hire and the rounds.
 */
export async function submitDraftAction(
  _previous: DraftFormState,
  form: FormData,
): Promise<DraftFormState> {
  const user = await requireRole("influencer");
  const engagementId = text(form, "engagementId");
  if (!isUuid(engagementId)) {
    return { status: "error", message: refusalText("no_such_engagement") };
  }

  // Typed values go back with any error so the links needn't be typed again.
  const values = typedValues(form);
  const parsed = parseDraftForm({
    links: form
      .getAll("draftLink")
      .filter((v): v is string => typeof v === "string"),
    caption: text(form, "caption"),
  });
  if (!parsed.ok) {
    return { status: "error", errors: parsed.errors, values };
  }
  if (await isSubmitLimited(user.id)) {
    return { status: "error", message: SUBMIT_LIMITED_MESSAGE, values };
  }

  const scanned = await scanSubmittedLinks(parsed.links);
  if (scanned.unsafe.length > 0) {
    const which = scanned.unsafe.map((url) => parsed.links.indexOf(url) + 1);
    return {
      status: "error",
      errors: {
        links: `Our link check flagged ${
          which.length === 1 ? `link ${which[0]}` : `links ${which.join(", ")}`
        }, so we can’t take ${which.length === 1 ? "it" : "them"}. Check the file and send a clean copy.`,
      },
      values,
    };
  }

  const result = await submitPostDraft(
    engagementId,
    parsed.links,
    parsed.caption,
  );
  // Refresh on a refusal too: the job may have changed under the creator.
  refresh();
  if (!result.ok) {
    return { status: "error", message: refusalText(result.reason), values };
  }
  sendEmailsAfterResponse();
  return {
    status: "success",
    message: "Your draft has been sent. The business has 3 days to answer.",
  };
}
