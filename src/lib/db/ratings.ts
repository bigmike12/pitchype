// Data access for hire ratings (migrations 20261205100000 to 20261205100800).
// Every write goes through a database function that checks the caller and the
// hire; nobody reads the ratings tables directly.

import "server-only";

import { isUuid } from "@/lib/form-data";
import type { RatingReportReason, RatingSummary } from "@/lib/ratings";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

import { bool, isObject, num, str } from "./json";
import { ratingRefused, refused, type Result } from "./refusal";

// Rating a hire ------------------------------------------------------------------------

/**
 * The signed-in party rates the other side of a hire, or changes their rating
 * before the reveal. Stars 1 to 5; a blank comment is stored as none. The
 * rating's id; refused with not_party, not_rateable, rating_closed or
 * rating_contact_details.
 */
export async function rateHire(
  engagementId: string,
  stars: number,
  comment: string | null,
): Promise<Result<string>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("rate_hire", {
    engagement: engagementId,
    stars,
    comment: comment ?? undefined,
  });
  if (error) return refused(error, "rating a hire");
  return { ok: true, value: data };
}

/** The signed-in party removes their rating before the reveal. */
export async function deleteHireRating(
  engagementId: string,
): Promise<Result<null>> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("delete_hire_rating", {
    engagement: engagementId,
  });
  if (error) return refused(error, "deleting a rating");
  return { ok: true, value: null };
}

/** Rating state shared by both readers of hire_rating_state(). */
type HireRatingBase = {
  revealed: boolean;
  /** Only an open hire's parties can rate (always false for an admin). */
  rateable: boolean;
  /** When rating closes; null when the hire isn't open for rating. */
  closesAt: string | null;
};

/** A rating, and the rated person's reply to it. */
export type OtherHireRating = {
  stars: number;
  comment: string | null;
  reply: string | null;
};

/**
 * The party's own rating. The reply to it shows only once revealed and while
 * not hidden; `hidden` says Pitchype hid it (the notice carries the reason).
 */
export type OwnHireRating = OtherHireRating & { hidden: boolean };

export type AdminHireRating = OtherHireRating & { hiddenAt: string | null };

/**
 * What a party sees: their own rating (with the other side's reply once
 * revealed) and, once revealed and not hidden, the other side's (with the
 * reply they wrote to it).
 */
export type PartyHireRatings = HireRatingBase & {
  viewer: "party";
  mine: OwnHireRating | null;
  theirs: OtherHireRating | null;
};

/** What an admin sees: both sides, hidden or not, before or after the reveal. */
export type AdminHireRatings = HireRatingBase & {
  viewer: "admin";
  business: AdminHireRating | null;
  creator: AdminHireRating | null;
};

export type HireRatingState = PartyHireRatings | AdminHireRatings;

function toRating(value: Json | undefined): AdminHireRating | null {
  if (!isObject(value)) return null;
  const stars = num(value.stars);
  if (stars === null) return null;
  return {
    stars,
    comment: str(value.comment),
    reply: str(value.reply),
    hiddenAt: str(value.hidden_at),
  };
}

const own = (value: Json | undefined): OwnHireRating | null => {
  const rating = toRating(value);
  return (
    rating && {
      stars: rating.stars,
      comment: rating.comment,
      reply: rating.reply,
      hidden: isObject(value) && bool(value.hidden),
    }
  );
};

const other = (value: Json | undefined): OtherHireRating | null => {
  const rating = toRating(value);
  return (
    rating && {
      stars: rating.stars,
      comment: rating.comment,
      reply: rating.reply,
    }
  );
};

/**
 * A hire's ratings for the signed-in party or admin; null when the caller
 * isn't on the hire (or it doesn't exist).
 */
export async function hireRatingState(
  engagementId: string,
): Promise<HireRatingState | null> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("hire_rating_state", {
    engagement: engagementId,
  });
  if (error) {
    if (error.message === "not_party" || error.code === "22P02") return null;
    throw new Error(`hire ratings failed (${error.code})`);
  }
  if (!isObject(data)) return null;
  const base = {
    revealed: bool(data.revealed),
    rateable: bool(data.rateable),
    closesAt: str(data.closes_at),
  };
  // The admin's answer has a business and a creator key (each may be null).
  if ("business" in data) {
    return {
      ...base,
      viewer: "admin",
      business: toRating(data.business),
      creator: toRating(data.creator),
    };
  }
  return {
    ...base,
    viewer: "party",
    mine: own(data.mine),
    theirs: other(data.theirs),
  };
}

// Reading ratings ----------------------------------------------------------------------

const summaryOf = (raters: number, average: number | null): RatingSummary => ({
  raters,
  // Postgres numeric; read as a number either way.
  average: average === null ? null : Number(average),
});

/**
 * Each creator's summary, by user id, for a directory page or a campaign's
 * applicants. Businesses and admins only; anyone not a creator is left out.
 */
export async function creatorRatingSummaries(
  creatorIds: string[],
): Promise<Map<string, RatingSummary>> {
  const summaries = new Map<string, RatingSummary>();
  if (creatorIds.length === 0) return summaries;
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("creator_rating_summaries", {
    creators: creatorIds,
  });
  if (error) throw new Error(`creator rating summaries failed (${error.code})`);
  for (const row of data) {
    summaries.set(row.user_id, summaryOf(row.raters, row.average ?? null));
  }
  return summaries;
}

/** A rating as others see it: one per rater, their latest. */
export type ListedRating = {
  ratingId: string;
  stars: number;
  comment: string | null;
  /** The rater's business or display name. */
  raterName: string | null;
  /** The first day of the month it was given, Lagos time (ratedMonthText). */
  ratedMonth: string;
  reply: string | null;
};

type ListedRow = {
  rating_id: string;
  stars: number;
  comment: string;
  rater_name: string;
  rated_month: string;
  reply: string;
};

// The generated types don't model SQL nulls in returned rows.
const toListed = (row: ListedRow): ListedRating => ({
  ratingId: row.rating_id,
  stars: row.stars,
  comment: row.comment ?? null,
  raterName: row.rater_name ?? null,
  ratedMonth: row.rated_month,
  reply: row.reply ?? null,
});

/**
 * A creator's ratings, newest first; empty under 3 raters. Businesses and
 * admins only.
 */
export async function listCreatorRatings(
  creatorId: string,
): Promise<ListedRating[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("list_creator_ratings", {
    creator: creatorId,
  });
  if (error) throw new Error(`creator ratings failed (${error.code})`);
  return data.map(toListed);
}

/**
 * A business's ratings, newest first; empty under 3 raters. Creators, admins
 * and that business only.
 */
export async function listBusinessRatings(
  businessId: string,
): Promise<ListedRating[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("list_business_ratings", {
    business: businessId,
  });
  if (error) throw new Error(`business ratings failed (${error.code})`);
  return data.map(toListed);
}

/**
 * A creator's summary and ratings, for their profile. Businesses and admins
 * only: call it only when the page shows this viewer the creator's details.
 */
export async function getCreatorRatings(
  creatorId: string,
): Promise<{ summary: RatingSummary; ratings: ListedRating[] }> {
  const [summaries, ratings] = await Promise.all([
    creatorRatingSummaries([creatorId]),
    listCreatorRatings(creatorId),
  ]);
  return {
    summary: summaries.get(creatorId) ?? { raters: 0, average: null },
    ratings,
  };
}

/**
 * The ratings of the business behind a campaign, for the campaign page.
 * Creators can't read a campaign's business id (campaigns are their
 * owner's under row level security, and get_campaign() leaves it out), so
 * it is looked up here with the secret key and never leaves this function;
 * list_business_ratings() still decides whether the signed-in viewer may
 * see the ratings (creators, admins and that business).
 */
export async function listCampaignBusinessRatings(
  campaignId: string,
): Promise<ListedRating[]> {
  if (!isUuid(campaignId)) return [];
  const { data, error } = await createAdminClient()
    .from("campaigns")
    .select("business_id")
    .eq("id", campaignId)
    .maybeSingle();
  if (error) throw new Error(`campaign business lookup failed (${error.code})`);
  if (!data) return [];
  return listBusinessRatings(data.business_id);
}

/**
 * A revealed rating the signed-in person received. One an admin removed
 * (`hidden`) comes without its stars, comment or reply.
 */
export type ReceivedRating = Omit<ListedRating, "stars"> & {
  engagementId: string;
  repliedAt: string | null;
  /** A reply can be written now: none yet, or within 7 days of the first. */
  replyEditable: boolean;
} & ({ hidden: false; stars: number } | { hidden: true; stars: null });

/**
 * The signed-in person's own summary, under the same rules as everyone
 * else's view of it: one voice per rater, no average under 3 raters.
 */
export async function ownRatingSummary(): Promise<RatingSummary> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("own_rating_summary");
  if (error) throw new Error(`own rating summary failed (${error.code})`);
  const row = data[0];
  // The generated types don't model SQL nulls in returned rows.
  return row
    ? summaryOf(row.raters, row.average ?? null)
    : { raters: 0, average: null };
}

/** Every revealed rating the signed-in person received, newest first. */
export async function ownReceivedRatings(): Promise<ReceivedRating[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("own_received_ratings");
  if (error) throw new Error(`own ratings failed (${error.code})`);
  return data.map((row) => {
    const received = {
      ...toListed(row),
      engagementId: row.engagement_id,
      repliedAt: row.replied_at ?? null,
      replyEditable: row.reply_editable,
    };
    return row.hidden
      ? { ...received, hidden: true, stars: null }
      : { ...received, hidden: false, stars: row.stars };
  });
}

// Replies and reports -------------------------------------------------------------------

/**
 * The rated person replies to a revealed rating, or changes their reply within
 * 7 days of the first. Refused with reply_closed, rating_contact_details or
 * no_such_rating.
 */
export async function replyToRating(
  ratingId: string,
  body: string,
): Promise<Result<null>> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("reply_to_rating", {
    rating: ratingId,
    body,
  });
  if (error) return ratingRefused(error, "rating reply");
  return { ok: true, value: null };
}

/**
 * The rated person reports a revealed rating, with an optional note. The
 * report's id; refused with report_open or no_such_rating.
 */
export async function reportRating(
  ratingId: string,
  reason: RatingReportReason,
  note: string | null,
): Promise<Result<string>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("report_rating", {
    rating: ratingId,
    reason,
    note: note ?? undefined,
  });
  if (error) return ratingRefused(error, "rating report");
  return { ok: true, value: data };
}

// Admins --------------------------------------------------------------------------------

/**
 * An admin hides a revealed rating (and its reply) with a reason of 3 to 500
 * characters; its open reports are resolved and both people are told.
 * Refused with no_such_rating when it is already hidden, and with
 * rating_not_revealed before the reveal.
 */
export async function hideRating(
  ratingId: string,
  reason: string,
): Promise<Result<null>> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("hide_rating", {
    rating: ratingId,
    reason,
  });
  if (error) return ratingRefused(error, "hiding a rating");
  return { ok: true, value: null };
}

/**
 * An admin shows a hidden rating again, with a reason of 3 to 500
 * characters. Refused with no_such_rating when it isn't hidden.
 */
export async function unhideRating(
  ratingId: string,
  reason: string,
): Promise<Result<null>> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("unhide_rating", {
    rating: ratingId,
    reason,
  });
  if (error) return ratingRefused(error, "unhiding a rating");
  return { ok: true, value: null };
}

export type RatingReport = {
  reportId: string;
  reason: RatingReportReason;
  note: string | null;
  reportedAt: string;
  ratingId: string;
  engagementId: string;
  stars: number;
  comment: string | null;
  reply: string | null;
  raterId: string;
  raterName: string | null;
  /** The rater's profile address, when the rater is a creator. */
  raterSlug: string | null;
  ratedId: string;
  ratedName: string | null;
  ratedSlug: string | null;
};

/** Open rating reports, oldest first. Admins only. */
export async function listRatingReports(): Promise<RatingReport[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("list_rating_reports");
  if (error) throw new Error(`rating reports failed (${error.code})`);
  return data.map((row) => ({
    reportId: row.report_id,
    reason: row.reason,
    note: row.note ?? null,
    reportedAt: row.reported_at,
    ratingId: row.rating_id,
    engagementId: row.engagement_id,
    stars: row.stars,
    comment: row.comment ?? null,
    reply: row.reply ?? null,
    raterId: row.rater_id,
    raterName: row.rater_name ?? null,
    raterSlug: row.rater_slug ?? null,
    ratedId: row.rated_id,
    ratedName: row.rated_name ?? null,
    ratedSlug: row.rated_slug ?? null,
  }));
}

/**
 * An admin closes an open report without hiding the rating, with an optional
 * note of up to 500 characters (kept on the report). Nobody is told.
 * Refused with no_such_report when the report isn't open any more.
 */
export async function dismissRatingReport(
  reportId: string,
  note: string | null,
): Promise<Result<null>> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("dismiss_rating_report", {
    report: reportId,
    note: note ?? undefined,
  });
  if (error) {
    if (error.code === "P0002") return { ok: false, reason: "no_such_report" };
    return refused(error, "dismissing a rating report");
  }
  return { ok: true, value: null };
}

export type HiddenRating = {
  ratingId: string;
  engagementId: string;
  stars: number;
  comment: string | null;
  reply: string | null;
  hiddenAt: string;
  hiddenReason: string;
  raterName: string | null;
  ratedName: string | null;
};

/** Hidden ratings, the most recently hidden first. Admins only. */
export async function listHiddenRatings(
  pageSize = 50,
): Promise<HiddenRating[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("list_hidden_ratings", {
    page_size: pageSize,
  });
  if (error) throw new Error(`hidden ratings failed (${error.code})`);
  return data.map((row) => ({
    ratingId: row.rating_id,
    engagementId: row.engagement_id,
    stars: row.stars,
    comment: row.comment ?? null,
    reply: row.reply ?? null,
    hiddenAt: row.hidden_at,
    hiddenReason: row.hidden_reason,
    raterName: row.rater_name ?? null,
    ratedName: row.rated_name ?? null,
  }));
}

// The daily job -------------------------------------------------------------------------

/**
 * The daily job's reveal step: tells each rated person once that a rating
 * they received is visible, for hires revealed by time (one side never
 * rated). Safe to run twice or late (run_rating_reveals()). Returns how many
 * people were told.
 */
export async function runRatingReveals(): Promise<number> {
  const { data, error } = await createAdminClient().rpc("run_rating_reveals");
  if (error) throw new Error(`rating reveals failed (${error.code})`);
  return typeof data === "number" ? data : 0;
}
