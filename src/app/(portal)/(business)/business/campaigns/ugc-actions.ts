"use server";

import { redirect } from "next/navigation";

import { requireRole } from "@/lib/auth";
import { lagosToday } from "@/lib/campaign";
import { listNiches } from "@/lib/db/creators";
import { setDraftsRequired } from "@/lib/db/drafts";
import { saveUgcDraft } from "@/lib/db/ugc";
import { parseDraftsRequired } from "@/lib/drafts";
import { text, typedValues, type FormState } from "@/lib/form-data";
import { refusalText } from "@/lib/refusals";
import { parseUgcForm } from "@/lib/ugc";

// Field names are the form's own (see parseUgcForm), so any string can carry
// an error.
export type UgcFormState = FormState<string>;

const SAVE_FAILED =
  "We couldn’t save your campaign just now. Please try again in a minute.";

/**
 * Saves a UGC campaign draft: a new one, or the one named by `campaignId`.
 * Only through save_ugc_campaign_draft(), never save_campaign_draft(), which
 * would save the shared fields and leave the brief and usage terms behind.
 * The database checks the owner, that the campaign is a draft and that it is
 * a UGC campaign; this checks the session and role and the form.
 */
export async function saveUgcCampaignAction(
  _previous: UgcFormState,
  form: FormData,
): Promise<UgcFormState> {
  await requireRole("business");
  const niches = await listNiches();
  const parsed = parseUgcForm(
    form,
    lagosToday(),
    niches.map((n) => n.slug),
  );
  if (!parsed.ok) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      errors: parsed.errors,
      values: typedValues(form),
    };
  }

  let saved: Awaited<ReturnType<typeof saveUgcDraft>>;
  try {
    saved = await saveUgcDraft(parsed.value, text(form, "campaignId") || null);
  } catch (error) {
    console.error(
      "ugc campaigns: save failed",
      error instanceof Error ? error.message : error,
    );
    return { status: "error", message: SAVE_FAILED, values: typedValues(form) };
  }
  if (!saved.ok) {
    return {
      status: "error",
      message: refusalText(saved.reason),
      values: typedValues(form),
    };
  }
  // The approval-before-posting switch is its own call, made once the draft is
  // saved. If only it fails, open the draft with the reason beside the field
  // rather than showing the form again, which would make a second draft of a
  // new campaign.
  let draftsRefusal: string | null = null;
  try {
    const set = await setDraftsRequired(saved.value, parseDraftsRequired(form));
    if (!set.ok) draftsRefusal = set.reason;
  } catch (error) {
    console.error(
      "ugc campaigns: drafts switch failed",
      error instanceof Error ? error.message : error,
    );
    draftsRefusal = "failed";
  }
  if (draftsRefusal) {
    redirect(
      `/business/campaigns/${saved.value}/edit?${new URLSearchParams({ drafts: draftsRefusal })}`,
    );
  }
  redirect(`/business/campaigns/${saved.value}`);
}
