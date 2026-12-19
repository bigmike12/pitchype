// Data access for UGC campaigns: saving a draft and reading one back to edit.
// The brief and usage terms live in ugc_campaign_terms, which has no client
// grants, so both go through security definer functions that check the caller
// themselves: save_ugc_campaign_draft() and get_own_ugc_campaign(). Never
// save a UGC draft with save_campaign_draft(): it would leave the terms behind.
// Listing, applying and the agreement come in later tasks.

import { isContentStyle, type CampaignStatus } from "@/lib/campaign";
import { isUuid } from "@/lib/form-data";
import { isNigerianState } from "@/lib/profile";
import type { UgcCampaignInput } from "@/lib/ugc";
import {
  parseUgcTerms,
  readUsageAgreement,
  strings,
  type AgreementRead,
  type UsageAgreement,
} from "@/lib/usage-agreement";
import { createSessionClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

import { isObject, num, str } from "./json";
import { refused, type Result } from "./refusal";

/**
 * Creates a UGC draft (no id) or replaces one, with its terms, in one
 * transaction. Returns the campaign's id, or the reason it was refused
 * (a campaign that isn't a UGC draft of theirs, or terms the database
 * refuses).
 */
export async function saveUgcDraft(
  input: UgcCampaignInput,
  campaignId: string | null,
): Promise<Result<string>> {
  // A malformed id is never a campaign of theirs: the same answer, without
  // sending it to the database.
  if (campaignId !== null && !isUuid(campaignId)) {
    return { ok: false, reason: "campaign_not_draft" };
  }
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("save_ugc_campaign_draft", {
    // The generated types don't model SQL nulls for function arguments.
    campaign_id: campaignId as string,
    shared: input.shared,
    terms: input.terms,
  });
  // Not theirs, not a draft any more, or not there: the same answer as
  // save_campaign_draft(), so it says nothing about other people's campaigns.
  if (error?.code === "P0002")
    return { ok: false, reason: "campaign_not_draft" };
  if (error) return refused(error, "ugc campaign save");
  return { ok: true, value: data };
}

/**
 * A business's own UGC campaign, shaped like the form's input, for the edit
 * page. Null for a campaign that isn't theirs, isn't UGC or isn't there.
 * Admins may read any.
 */
export async function getOwnUgcCampaign(
  campaignId: string,
): Promise<(UgcCampaignInput & { status: CampaignStatus }) | null> {
  if (!isUuid(campaignId)) return null;
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("get_own_ugc_campaign", {
    campaign: campaignId,
  });
  if (error) throw new Error(`ugc campaign lookup failed (${error.code})`);
  return toOwnUgcCampaign(data);
}

function toOwnUgcCampaign(
  value: Json | null,
): (UgcCampaignInput & { status: CampaignStatus }) | null {
  if (!isObject(value) || !isObject(value.shared) || !isObject(value.terms)) {
    return null;
  }
  const { shared } = value;

  const status = str(value.status);
  const title = str(shared.title);
  const brief = str(shared.brief);
  const priceKobo = num(shared.price_kobo);
  const places = num(shared.places);
  const applicationsCloseOn = str(shared.applications_close_on);
  const deliverBy = str(shared.deliver_by);
  const contentStyle = str(shared.content_style);
  const terms = parseUgcTerms(value.terms);

  if (
    !status ||
    title === null ||
    brief === null ||
    priceKobo === null ||
    places === null ||
    !applicationsCloseOn ||
    !deliverBy ||
    !terms
  ) {
    return null;
  }

  return {
    status: status as CampaignStatus,
    shared: {
      title,
      brief,
      guidelines: str(shared.guidelines),
      niches: strings(shared.niches),
      states: strings(shared.states).filter(isNigerianState),
      price_kobo: priceKobo,
      places,
      applications_close_on: applicationsCloseOn,
      deliver_by: deliverBy,
      content_style:
        contentStyle && isContentStyle(contentStyle) ? contentStyle : null,
    },
    terms,
  };
}

// The usage agreement on a hire ------------------------------------------------------------

export type { LicenceState, UsageAgreement } from "@/lib/usage-agreement";
// The campaign card reads the same terms JSON.
export { parseUgcTerms };

/**
 * What a hire's usage agreement is: none (every influencer hire), a good one,
 * or malformed (there, but unreadable). For the two people on the hire and
 * admins; a hire the caller isn't on reads as none. Callers that decide which
 * rules apply (delivery) must handle malformed as an error, not as none.
 */
export async function readHireAgreement(
  engagementId: string,
): Promise<AgreementRead> {
  if (!isUuid(engagementId)) return { kind: "none" };
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("hire_usage_agreement", {
    engagement: engagementId,
  });
  if (error) {
    if (error.message === "no_such_engagement") return { kind: "none" };
    throw new Error(`usage agreement lookup failed (${error.code})`);
  }
  const read = readUsageAgreement(data);
  if (read.kind === "malformed") {
    console.error("usage agreement unreadable for engagement", engagementId);
  }
  return read;
}

/**
 * The agreement on a hire, null when there is none. Throws when one exists
 * but can't be read, so a page shows its error state instead of quietly
 * treating a UGC hire as an influencer one.
 */
export async function getUsageAgreement(
  engagementId: string,
): Promise<UsageAgreement | null> {
  const read = await readHireAgreement(engagementId);
  if (read.kind === "malformed") {
    throw new Error("usage agreement unreadable");
  }
  return read.kind === "ok" ? read.agreement : null;
}
