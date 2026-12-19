// Data access for UGC campaigns: saving a draft and reading one back to edit.
// The brief and usage terms live in ugc_campaign_terms, which has no client
// grants, so both go through security definer functions that check the caller
// themselves: save_ugc_campaign_draft() and get_own_ugc_campaign(). Never
// save a UGC draft with save_campaign_draft(): it would leave the terms behind.
// Listing, applying and the agreement come in later tasks.

import { isContentStyle, type CampaignStatus } from "@/lib/campaign";
import { isUuid } from "@/lib/form-data";
import { isNigerianState } from "@/lib/profile";
import {
  UGC_CONTENT_FORMATS,
  UGC_SCRIPT_MODES,
  UGC_TERRITORIES,
  type UgcCampaignInput,
  type UgcTerms,
} from "@/lib/ugc";
import { createSessionClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

import { isObject, list, num, str } from "./json";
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

// Parsing the JSON the database returns; checked, not trusted ------------------------------

const strings = (value: Json | undefined) =>
  list(value).filter((item): item is string => typeof item === "string");

function oneOf<T extends string>(
  options: readonly { value: T }[],
  value: string | null,
): T | null {
  return options.find((option) => option.value === value)?.value ?? null;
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

/**
 * A campaign's UGC terms from the database's JSON (the own-campaign read and
 * the campaign card carry the same columns); null if the shape is wrong.
 */
export function parseUgcTerms(value: Json | undefined): UgcTerms | null {
  if (!isObject(value)) return null;
  const terms = value;

  const contentFormat = oneOf(UGC_CONTENT_FORMATS, str(terms.content_format));
  const scriptMode = oneOf(UGC_SCRIPT_MODES, str(terms.script_mode));
  const rightsTerritory = oneOf(UGC_TERRITORIES, str(terms.rights_territory));
  const product = str(terms.product);
  const objective = str(terms.objective);
  const deliverables = num(terms.deliverables_per_creator);

  if (
    !contentFormat ||
    !scriptMode ||
    !rightsTerritory ||
    product === null ||
    objective === null ||
    deliverables === null
  ) {
    return null;
  }

  const flag = (key: keyof UgcTerms) => terms[key] === true;
  return {
    product,
    objective,
    content_format: contentFormat,
    usage_platforms: strings(terms.usage_platforms),
    max_video_seconds: num(terms.max_video_seconds),
    deliverables_per_creator: deliverables,
    talking_points: strings(terms.talking_points),
    dos: strings(terms.dos),
    donts: strings(terms.donts),
    script_mode: scriptMode,
    script: str(terms.script),
    languages: strings(terms.languages),
    equipment_note: str(terms.equipment_note),
    samples_required: flag("samples_required"),
    rights_organic_social: flag("rights_organic_social"),
    rights_paid_ads: flag("rights_paid_ads"),
    rights_website: flag("rights_website"),
    rights_product_pages: flag("rights_product_pages"),
    rights_email: flag("rights_email"),
    rights_repost_by_others: flag("rights_repost_by_others"),
    rights_portfolio: flag("rights_portfolio"),
    rights_months: num(terms.rights_months),
    rights_territory: rightsTerritory,
  };
}

// The usage agreement on a hire ------------------------------------------------------------

export type LicenceState = "none" | "pending" | "active" | "ended";

export type UsageAgreement = {
  /** The terms as the creator accepted them, frozen when they applied. */
  terms: UgcTerms;
  creatorAcceptedAt: string;
  /** When the business approved the hire; null if the date is missing. */
  businessApprovedAt: string | null;
  licence: {
    state: LicenceState;
    startsAt: string | null;
    endsAt: string | null;
  };
};

/**
 * The agreement on a hire, for the two people on it and admins: what the
 * creator accepted and when, when the business approved, and where the licence
 * stands. Null for a hire with no agreement (every influencer hire) and for a
 * hire the caller isn't on, so it also tells a UGC hire from the rest.
 */
export async function getUsageAgreement(
  engagementId: string,
): Promise<UsageAgreement | null> {
  if (!isUuid(engagementId)) return null;
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("hire_usage_agreement", {
    engagement: engagementId,
  });
  if (error) {
    if (error.message === "no_such_engagement") return null;
    throw new Error(`usage agreement lookup failed (${error.code})`);
  }
  if (!isObject(data) || !isObject(data.licence)) return null;
  const terms = parseUgcTerms(data.terms);
  const accepted = str(data.creator_accepted_at);
  const state = str(data.licence.state);
  if (
    !terms ||
    !accepted ||
    (state !== "none" &&
      state !== "pending" &&
      state !== "active" &&
      state !== "ended")
  ) {
    return null;
  }
  return {
    terms,
    creatorAcceptedAt: accepted,
    businessApprovedAt: str(data.business_approved_at),
    licence: {
      state,
      startsAt: str(data.licence.starts_at),
      endsAt: str(data.licence.ends_at),
    },
  };
}
