// Data access for campaigns.
//
// Businesses read and write their own campaigns under row level security;
// status changes go through transition_campaign(), the one place they
// happen. Creators read open campaigns through list_open_campaigns() and
// get_campaign(), which also say why they don't qualify. See the
// create_campaigns migration.

import { cacheLife } from "next/cache";

import {
  isChannel,
  type ContentStyle,
  type CampaignAction,
  type CampaignInput,
  isContentStyle,
  type Channel,
  type CampaignStatus,
  type Deliverable,
  type DeliverableKind,
  type LiveEdit,
  type PaymentModel,
  type Problem,
} from "@/lib/campaign";
import {
  isEvidenceType,
  isFinalRequirement,
  type EvidenceType,
  type FinalRequirement,
} from "@/lib/checkpoints";
import {
  isFollowerRange,
  isPlatform,
  type FollowerRange,
  type Platform,
} from "@/lib/creator-profile";
import { isNigerianState, type NigerianState } from "@/lib/profile";
import { parseRatingSummary, type RatingSummary } from "@/lib/ratings";
import { deleteCampaignObjects } from "@/lib/storage";
import type { UgcTerms } from "@/lib/ugc";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createAnonServerClient,
  createSessionClient,
} from "@/lib/supabase/server";
import type { Json } from "@/types/database";

import { isObject, list, num, str } from "./json";
import { parseUgcTerms } from "./ugc";

// A business's own campaigns ------------------------------------------------------

export type CampaignType = "influencer" | "ugc";

export type OwnCampaignSummary = {
  id: string;
  title: string;
  status: CampaignStatus;
  priceKobo: number | null;
  paymentModel: PaymentModel;
  /** An influencer campaign, or a UGC campaign (its own form and terms). */
  campaignType: CampaignType;
  /** The price per click on a per-click campaign. */
  cpcKobo: number | null;
  places: number;
  applicationsCloseOn: string;
  /** An admin's note when a first campaign was sent back to draft. */
  reviewNote: string | null;
  removedReason: string | null;
  updatedAt: string;
};

/**
 * A business's campaigns, newest change first. Orders from a creator's rate
 * card are hires, not campaigns to manage, so they are left out unless the
 * caller is the hiring board, where they sit beside every other hire.
 */
export async function listOwnCampaigns(
  businessId: string,
  { withOrders = false }: { withOrders?: boolean } = {},
): Promise<OwnCampaignSummary[]> {
  const supabase = await createSessionClient();
  let query = supabase
    .from("campaigns")
    .select(
      "id, title, status, price_kobo, payment_model, campaign_type, cpc_kobo, places, applications_close_on, review_note, removed_reason, updated_at",
    )
    .eq("business_id", businessId);
  if (!withOrders) query = query.eq("source", "campaign");
  const { data, error } = await query
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(`campaigns lookup failed (${error.code})`);
  return data.map((c) => ({
    id: c.id,
    title: c.title,
    status: c.status,
    priceKobo: c.price_kobo,
    paymentModel: c.payment_model,
    campaignType: c.campaign_type === "ugc" ? "ugc" : "influencer",
    cpcKobo: c.cpc_kobo,
    places: c.places,
    applicationsCloseOn: c.applications_close_on,
    reviewNote: c.review_note,
    removedReason: c.removed_reason,
    updatedAt: c.updated_at,
  }));
}

export type OwnCampaign = CampaignInput & {
  id: string;
  status: CampaignStatus;
  /** A UGC campaign has its own form and terms (getOwnUgcCampaign). */
  campaignType: CampaignType;
  reviewNote: string | null;
  removedReason: string | null;
  publishedAt: string | null;
  revisions: { createdAt: string }[];
  /** Hired creators send a draft for approval before they post. Fixed price only. */
  draftsRequired: boolean;
};

export async function getOwnCampaign(
  businessId: string,
  campaignId: string,
): Promise<OwnCampaign | null> {
  if (!isUuid(campaignId)) return null;
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("campaigns")
    .select(
      "id, status, campaign_type, title, brief, guidelines, niches, states, verified_only, views_fit_only, price_kobo, places, applications_close_on, post_from, deliver_by, ends_on, checkpoints_enabled, checkpoint_interval_days, checkpoint_evidence, final_requirements, payment_model, cpc_kobo, destination_url, content_style, utm_tags, blocked_channels, drafts_required, review_note, removed_reason, published_at, campaign_platforms (platform, min_followers, campaign_deliverables (position, platform, kind, quantity)), campaign_revisions (created_at)",
    )
    .eq("id", campaignId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (error) throw new Error(`campaign lookup failed (${error.code})`);
  if (!data) return null;

  return {
    id: data.id,
    status: data.status,
    campaignType: data.campaign_type === "ugc" ? "ugc" : "influencer",
    title: data.title,
    brief: data.brief,
    guidelines: data.guidelines,
    niches: data.niches,
    states: data.states as NigerianState[],
    verifiedOnly: data.verified_only,
    viewsFitOnly: data.views_fit_only,
    // Both payment models have a price: per creator, or the budget per creator.
    priceKobo: data.price_kobo ?? 0,
    paymentModel: data.payment_model,
    cpcKobo: data.cpc_kobo,
    destinationUrl: data.destination_url,
    contentStyle:
      data.content_style && isContentStyle(data.content_style)
        ? data.content_style
        : null,
    utmTags: data.utm_tags,
    blockedChannels: data.blocked_channels.filter(isChannel),
    places: data.places,
    applicationsCloseOn: data.applications_close_on,
    postFrom: data.post_from,
    deliverBy: data.deliver_by,
    endsOn: data.ends_on,
    checkpointsEnabled: data.checkpoints_enabled,
    checkpointIntervalDays: data.checkpoint_interval_days,
    checkpointEvidence: (data.checkpoint_evidence ?? []).filter(isEvidenceType),
    finalRequirements: data.final_requirements.filter(isFinalRequirement),
    draftsRequired: data.drafts_required,
    reviewNote: data.review_note,
    removedReason: data.removed_reason,
    publishedAt: data.published_at,
    platforms: data.campaign_platforms
      .map((p) => ({ platform: p.platform, minFollowers: p.min_followers }))
      .sort((a, b) => a.platform.localeCompare(b.platform)),
    // Deliverables hang off their platform row (that's what keeps each one
    // on a platform the campaign requires); put them back in order.
    deliverables: data.campaign_platforms
      .flatMap((p) => p.campaign_deliverables)
      .sort((a, b) => a.position - b.position)
      .map((d) => ({
        platform: d.platform,
        kind: d.kind,
        quantity: d.quantity,
      })),
    revisions: data.campaign_revisions
      .map((r) => ({ createdAt: r.created_at }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  };
}

/** Whether an admin has approved one of this business's campaigns (then later ones skip review). */
export async function isTrustedBusiness(businessId: string): Promise<boolean> {
  const supabase = await createSessionClient();
  const { count, error } = await supabase
    .from("campaigns")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .not("approved_at", "is", null);
  if (error) throw new Error(`trust lookup failed (${error.code})`);
  return (count ?? 0) > 0;
}

/** Creates a draft (no id) or replaces one, in one transaction. Returns its id. */
export async function saveCampaignDraft(
  campaignId: string | null,
  input: CampaignInput,
): Promise<string | "not_a_draft"> {
  const supabase = await createSessionClient();
  // The generated types don't model SQL nulls for function arguments.
  const nullable = <T>(value: T | null) => value as T;
  const { data, error } = await supabase.rpc("save_campaign_draft", {
    campaign_id: nullable<string>(campaignId),
    title: input.title,
    brief: input.brief,
    guidelines: nullable<string>(input.guidelines),
    niches: input.niches,
    states: input.states,
    content_style: nullable<string>(input.contentStyle),
    verified_only: input.verifiedOnly,
    // Always sent: the database defaults it to false, so leaving it out
    // would clear the switch every time a draft is saved.
    views_fit_only: input.viewsFitOnly,
    price_kobo: input.priceKobo,
    places: input.places,
    applications_close_on: input.applicationsCloseOn,
    post_from: nullable<string>(input.postFrom),
    deliver_by: input.deliverBy,
    platforms: input.platforms.map((p) => ({
      platform: p.platform,
      min_followers: p.minFollowers,
    })),
    deliverables: input.deliverables,
    payment_model: input.paymentModel,
    cpc_kobo: nullable<number>(input.cpcKobo),
    destination_url: nullable<string>(input.destinationUrl),
    utm_tags: input.utmTags,
    blocked_channels: input.blockedChannels,
    ends_on: nullable<string>(input.endsOn),
    checkpoints_enabled: input.checkpointsEnabled,
    checkpoint_interval_days: nullable<number>(input.checkpointIntervalDays),
    checkpoint_evidence: input.checkpointsEnabled
      ? input.checkpointEvidence
      : nullable<string[]>(null),
    final_requirements: input.finalRequirements,
  });
  if (error?.code === "P0002") return "not_a_draft";
  if (error) throw new Error(`campaign save failed (${error.code})`);
  return data;
}

export async function updateLiveCampaign(
  campaignId: string,
  edit: LiveEdit,
): Promise<"saved" | "locked" | "window_closed"> {
  const supabase = await createSessionClient();
  const { error } = await supabase
    .from("campaigns")
    .update({
      title: edit.title,
      brief: edit.brief,
      guidelines: edit.guidelines,
      places: edit.places,
      applications_close_on: edit.applicationsCloseOn,
      deliver_by: edit.deliverBy,
      ...(edit.endsOn === undefined ? {} : { ends_on: edit.endsOn }),
    })
    .eq("id", campaignId);
  // The database refuses edits the campaign's status doesn't allow, and a
  // per-click end date once its clicks have stopped.
  if (
    error?.code === "42501" &&
    error.message === "the click window has ended"
  ) {
    return "window_closed";
  }
  if (error?.code === "42501") return "locked";
  if (error) throw new Error(`campaign update failed (${error.code})`);
  return "saved";
}

/**
 * Deletes a draft that never went live, and its stored files. False if it
 * wasn't one of the caller's drafts. The database deletes the rows and hands
 * back the file paths; if deleting the objects then fails the draft is
 * already gone, so the leftover is logged (a count only) and found later by
 * scripts/find-orphan-media.mjs.
 */
export async function deleteDraft(campaignId: string): Promise<boolean> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("delete_draft_campaign", {
    campaign: campaignId,
  });
  if (error) throw new Error(`campaign delete failed (${error.code})`);
  if (data === null) return false;
  if (data.length > 0) {
    try {
      await deleteCampaignObjects(data);
    } catch {
      console.error("campaign file delete failed for", data.length);
    }
  }
  return true;
}

export type TransitionResult =
  | { ok: true; status: CampaignStatus }
  // `message` is the database's own explanation, written for people.
  | { ok: false; reason: "invalid"; message: string }
  | { ok: false; reason: "stale" | "not_allowed" | "identity_required" };

/** What the database's timeline refusals mean, in words for the business. */
const TIMELINE_REFUSALS: Record<string, string> = {
  niche_required:
    "Choose at least one niche before you send it for listing. It sets your price per click.",
  cpc_below_minimum:
    "Your price per click is under the lowest for your niche. Raise it, then send the campaign again.",
  content_style_required:
    "Choose the kind of content you want before you send it for listing.",
  timeline_required:
    "Set when the campaign starts and when it ends before you send it for listing.",
  timeline_in_past:
    "The start date has passed. Choose new dates, then send it again.",
  checkpoints_do_not_fit:
    "With these dates there is no room for a checkpoint before final delivery. Shorten the interval or turn checkpoints off.",
  destination_unverified:
    "Verify the website your link goes to before you send the campaign for listing. You can do it on your account page. A link to an Instagram, Spotify or Shopify page doesn’t need verifying.",
  link_unsafe:
    "A safety check flagged a link on this campaign, so it can’t be sent for listing. Remove it or use a different link.",
};

/** Every status change, for businesses and admins alike. */
export async function transitionCampaign(
  campaignId: string,
  action: CampaignAction,
  note?: string,
): Promise<TransitionResult> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("transition_campaign", {
    campaign_id: campaignId,
    action,
    note,
  });
  if (!error) return { ok: true, status: data };
  if (error.code === "22023" || error.code === "0A000") {
    return { ok: false, reason: "invalid", message: error.message };
  }
  // Wrong status: someone (or another tab) changed it first.
  if (error.code === "55000" || error.code === "P0002") {
    return { ok: false, reason: "stale" };
  }
  if (error.code === "42501") return { ok: false, reason: "not_allowed" };
  // Sending a campaign for listing needs a confirmed identity.
  if (error.code === "P0001" && error.message === "identity_required") {
    return { ok: false, reason: "identity_required" };
  }
  if (error.code === "P0001" && error.message in TIMELINE_REFUSALS) {
    return {
      ok: false,
      reason: "invalid",
      message: TIMELINE_REFUSALS[error.message],
    };
  }
  throw new Error(`campaign ${action} failed (${error.code})`);
}

/** A campaign's fixed checkpoint dates, in order (empty when it has none). */
export async function listCampaignCheckpoints(
  campaignId: string,
): Promise<{ seq: number; dueOn: string }[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("campaign_checkpoints")
    .select("seq, due_on")
    .eq("campaign_id", campaignId)
    .order("seq");
  if (error) throw new Error(`checkpoint dates failed (${error.code})`);
  return data.map((row) => ({ seq: row.seq, dueOn: row.due_on }));
}

export async function countQualifyingCreators(
  campaignId: string,
): Promise<number> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("count_qualifying_creators", {
    campaign: campaignId,
  });
  if (error) throw new Error(`qualifying count failed (${error.code})`);
  return data;
}

// Creators ---------------------------------------------------------------------------

export type CampaignListing = {
  id: string;
  title: string;
  status: CampaignStatus;
  campaignType: CampaignType;
  /** The hired creator sends a draft for approval before they post. False on older cards. */
  draftsRequired: boolean;
  /** A UGC campaign's terms (the card carries them); null for an influencer campaign. */
  ugc: UgcTerms | null;
  /** What kind of content the business wants, or null for older campaigns. */
  contentStyle: ContentStyle | null;
  businessName: string;
  businessCity: string;
  businessState: NigerianState;
  /** For creators, admins and the owner; null for anyone else or if malformed. */
  businessRating: RatingSummary | null;
  niches: string[];
  states: NigerianState[];
  verifiedOnly: boolean;
  viewsFitOnly: boolean;
  /** Per creator; for per-click campaigns, the budget per creator. */
  priceKobo: number | null;
  paymentModel: PaymentModel;
  cpcKobo: number | null;
  /** The lowest price a creator may propose; null for older campaigns. */
  minCpcKobo: number | null;
  /** Only the host is shown to creators. */
  destinationHost: string | null;
  utmTags: boolean;
  blockedChannels: Channel[];
  places: number;
  /** Places held by hires; null if the database doesn't say. */
  placesTaken: number | null;
  applicationsCloseOn: string;
  postFrom: string | null;
  deliverBy: string;
  /** The day the campaign ends; posts stay up until then. Null on older campaigns. */
  endsOn: string | null;
  checkpointsEnabled: boolean;
  checkpointIntervalDays: number | null;
  checkpointEvidence: EvidenceType[];
  /** The fixed dates, in order. */
  checkpointDates: string[];
  finalRequirements: FinalRequirement[];
  platforms: { platform: Platform; minFollowers: FollowerRange | null }[];
  deliverables: Deliverable[];
  /** Why the viewing creator doesn't qualify; empty when they do (and for admins). */
  problems: Problem[];
};

export type CampaignDetail = CampaignListing & {
  brief: string;
  guidelines: string | null;
  removedReason: string | null;
  /** When the wording last changed after going live, if it has. */
  revisedAt: string | null;
  /** The full destination, for admins only. */
  destinationUrl: string | null;
};

export const CAMPAIGNS_PAGE_SIZE = 24;

export async function listOpenCampaigns(filters: {
  /** Words to find in the title, the brief or the business's name. */
  search?: string;
  niche?: string;
  platform?: Platform;
  contentStyle?: ContentStyle;
  /** Influencer campaigns unless asked for UGC; the two are never mixed. */
  campaignType?: CampaignType;
  qualifiedOnly: boolean;
  page: number;
}): Promise<{ campaigns: CampaignListing[]; total: number }> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("list_open_campaigns", {
    niche_slug: filters.niche,
    on_platform: filters.platform,
    qualified_only: filters.qualifiedOnly,
    page_size: CAMPAIGNS_PAGE_SIZE,
    page_offset: (filters.page - 1) * CAMPAIGNS_PAGE_SIZE,
    search: filters.search,
    content_style_filter: filters.contentStyle,
    campaign_type_filter: filters.campaignType ?? "influencer",
  });
  if (error) throw new Error(`campaign list failed (${error.code})`);
  return {
    campaigns: data.flatMap((row) => {
      const listing = toListing(row.campaign);
      return listing ? [listing] : [];
    }),
    total: data[0]?.total_count ?? 0,
  };
}

/** One campaign for a creator (open ones only) or an admin (any). */
export async function getCampaign(
  campaignId: string,
): Promise<CampaignDetail | null> {
  if (!isUuid(campaignId)) return null;
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("get_campaign", {
    campaign: campaignId,
  });
  if (error) throw new Error(`campaign lookup failed (${error.code})`);
  const listing = toListing(data);
  if (!listing || !isObject(data)) return null;
  return {
    ...listing,
    brief: typeof data.brief === "string" ? data.brief : "",
    guidelines: typeof data.guidelines === "string" ? data.guidelines : null,
    removedReason:
      typeof data.removed_reason === "string" ? data.removed_reason : null,
    revisedAt: typeof data.revised_at === "string" ? data.revised_at : null,
    destinationUrl: str(data.destination_url),
  };
}

/**
 * For a creator whose getCampaign() came back empty: was this a listed campaign
 * that has stopped taking applications? Says nothing else about it.
 */
export async function isCampaignNoLongerOpen(
  campaignId: string,
): Promise<boolean> {
  if (!isUuid(campaignId)) return false;
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("campaign_no_longer_open", {
    campaign: campaignId,
  });
  if (error) throw new Error(`campaign state failed (${error.code})`);
  return data === true;
}

/** For the landing page. Cached for an hour; 0 if the database can't be reached. */
export async function openCampaignCount(): Promise<number> {
  "use cache";
  cacheLife("hours");
  try {
    const { data, error } = await createAnonServerClient().rpc(
      "open_campaign_count",
    );
    if (error) throw new Error(error.code);
    return data;
  } catch (error) {
    console.error(
      "open campaign count failed",
      error instanceof Error ? error.message : error,
    );
    return 0;
  }
}

export async function reportCampaign(
  campaignId: string,
  reason: CampaignReportReason,
  note: string | null,
): Promise<"reported" | "not_found"> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("report_campaign", {
    campaign: campaignId,
    reason_code: reason,
    note: note ?? undefined,
  });
  if (!error) return "reported";
  if (error.code === "P0002") return "not_found";
  throw new Error(`campaign report failed (${error.code})`);
}

// Admins -----------------------------------------------------------------------------------

export type CampaignReportReason =
  | "scam_or_fraud"
  | "banned_content"
  | "off_platform_contact"
  | "misleading"
  | "other";

export type CampaignForReview = {
  id: string;
  title: string;
  businessName: string;
  submittedAt: string;
  businessId: string;
  destinationUrl: string | null;
  campaignType: CampaignType;
};

export async function listCampaignsForReview(): Promise<CampaignForReview[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("campaigns")
    .select(
      "id, title, submitted_at, business_id, destination_url, campaign_type, business_profiles (business_name)",
    )
    .eq("status", "pending_review")
    .order("submitted_at")
    .limit(200);
  if (error) throw new Error(`review queue failed (${error.code})`);
  return data.map((c) => ({
    id: c.id,
    title: c.title,
    businessName: c.business_profiles?.business_name ?? "Unknown business",
    submittedAt: c.submitted_at ?? "",
    businessId: c.business_id,
    destinationUrl: c.destination_url,
    campaignType: c.campaign_type === "ugc" ? "ugc" : "influencer",
  }));
}

export type OpenCampaignReport = {
  id: string;
  reason: CampaignReportReason;
  details: string | null;
  createdAt: string;
  campaign: {
    id: string;
    title: string;
    status: CampaignStatus;
    businessName: string;
  };
};

export async function listOpenCampaignReports(): Promise<OpenCampaignReport[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("campaign_reports")
    .select(
      "id, reason, details, created_at, campaigns (id, title, status, business_profiles (business_name))",
    )
    .is("resolved_at", null)
    .order("created_at")
    .limit(200);
  if (error) throw new Error(`campaign reports failed (${error.code})`);
  return data.flatMap((r) =>
    r.campaigns
      ? [
          {
            id: r.id,
            reason: r.reason,
            details: r.details,
            createdAt: r.created_at,
            campaign: {
              id: r.campaigns.id,
              title: r.campaigns.title,
              status: r.campaigns.status,
              businessName:
                r.campaigns.business_profiles?.business_name ??
                "Unknown business",
            },
          },
        ]
      : [],
  );
}

export async function resolveCampaignReport(reportId: string): Promise<void> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("resolve_campaign_report", {
    report_id: reportId,
  });
  if (error) throw new Error(`resolve campaign report failed (${error.code})`);
}

/**
 * The daily job: marks open campaigns `completed` once they can take no more
 * hires and every hire has ended (complete_finished_campaigns()). Moves no
 * money. Safe to run twice or late. Returns how many it completed.
 */
export async function completeFinishedCampaigns(): Promise<number> {
  const { data, error } = await createAdminClient().rpc(
    "complete_finished_campaigns",
  );
  if (error) throw new Error(`complete campaigns failed (${error.code})`);
  return typeof data === "number" ? data : 0;
}

// Parsing the JSON the database functions return; checked, not trusted ------------------------

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
    value,
  );
}

function toListing(value: Json): CampaignListing | null {
  if (!isObject(value)) return null;
  const id = str(value.id);
  const title = str(value.title);
  if (!id || !title) return null;

  const contentStyle = str(value.content_style);
  return {
    id,
    title,
    status: (str(value.status) ?? "open") as CampaignStatus,
    campaignType: value.campaign_type === "ugc" ? "ugc" : "influencer",
    draftsRequired: value.drafts_required === true,
    ugc: value.campaign_type === "ugc" ? parseUgcTerms(value.ugc) : null,
    contentStyle:
      contentStyle && isContentStyle(contentStyle) ? contentStyle : null,
    businessName: str(value.business_name) ?? "",
    businessCity: str(value.business_city) ?? "",
    businessState: (str(value.business_state) ?? "Lagos") as NigerianState,
    businessRating: parseRatingSummary(value.business_rating),
    niches: list(value.niches).filter(
      (n): n is string => typeof n === "string",
    ),
    states: list(value.states).filter(
      (s): s is NigerianState => typeof s === "string" && isNigerianState(s),
    ),
    verifiedOnly: value.verified_only === true,
    viewsFitOnly: value.views_fit_only === true,
    priceKobo: num(value.price_kobo),
    paymentModel: value.payment_model === "per_click" ? "per_click" : "fixed",
    cpcKobo: num(value.cpc_kobo),
    minCpcKobo: num(value.min_cpc_kobo),
    destinationHost: str(value.destination_host),
    utmTags: value.utm_tags !== false,
    blockedChannels: list(value.blocked_channels).filter(
      (c): c is Channel => typeof c === "string" && isChannel(c),
    ),
    places: num(value.places) ?? 0,
    placesTaken: num(value.places_taken),
    applicationsCloseOn: str(value.applications_close_on) ?? "",
    postFrom: str(value.post_from),
    deliverBy: str(value.deliver_by) ?? "",
    endsOn: str(value.ends_on),
    checkpointsEnabled: value.checkpoints_enabled === true,
    checkpointIntervalDays: num(value.checkpoint_interval_days),
    checkpointEvidence: list(value.checkpoint_evidence).filter(
      (e): e is EvidenceType => typeof e === "string" && isEvidenceType(e),
    ),
    checkpointDates: list(value.checkpoint_dates).filter(
      (d): d is string => typeof d === "string",
    ),
    finalRequirements: list(value.final_requirements).filter(
      (r): r is FinalRequirement =>
        typeof r === "string" && isFinalRequirement(r),
    ),
    platforms: list(value.platforms).flatMap((p) => {
      if (!isObject(p)) return [];
      const platform = str(p.platform);
      const min = str(p.min_followers);
      return platform && isPlatform(platform)
        ? [{ platform, minFollowers: min && isFollowerRange(min) ? min : null }]
        : [];
    }),
    deliverables: list(value.deliverables).flatMap((d) => {
      if (!isObject(d)) return [];
      const platform = str(d.platform);
      const quantity = num(d.quantity);
      return platform && isPlatform(platform) && quantity
        ? [{ platform, kind: str(d.kind) as DeliverableKind, quantity }]
        : [];
    }),
    problems: list(value.problems).flatMap((p): Problem[] => {
      if (!isObject(p)) return [];
      const platform = str(p.platform);
      const min = str(p.min_followers);
      switch (str(p.code)) {
        case "no_profile":
          return [{ code: "no_profile" }];
        case "niche":
          return [{ code: "niche" }];
        case "state":
          return [{ code: "state" }];
        case "missing_platform":
          return platform && isPlatform(platform)
            ? [{ code: "missing_platform", platform }]
            : [];
        case "not_verified":
          return platform && isPlatform(platform)
            ? [{ code: "not_verified", platform }]
            : [];
        case "low_views":
          return platform && isPlatform(platform)
            ? [{ code: "low_views", platform }]
            : [];
        case "followers":
          return platform && isPlatform(platform) && min && isFollowerRange(min)
            ? [{ code: "followers", platform, minFollowers: min }]
            : [];
        default:
          return [];
      }
    }),
  };
}
