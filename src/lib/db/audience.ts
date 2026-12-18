// Data access for audience checks: an admin records a verified platform's
// follower count and recent views, sets each platform's cut-off, and answers
// creators' recheck requests. Everything is written by database functions,
// which check who may do what and decide the flag (migrations
// 20261204095900 to 20261204100500).

import {
  isAudienceState,
  type AudienceFigures,
  type AudienceState,
} from "@/lib/audience";
import type { Platform } from "@/lib/creator-profile";
import { createSessionClient } from "@/lib/supabase/server";

import { refused, type Result } from "./refusal";

// The generated types don't model SQL nulls for function arguments.
const nullable = <T>(value: T | null) => value as T;

// A state from a newer database than this app reads as no figures.
const stateOf = (value: string): AudienceState =>
  isAudienceState(value) ? value : "none";

// Creators ----------------------------------------------------------------------------

export type OwnAudience = AudienceFigures & {
  platform: Platform;
  handle: string;
  recheckOpen: boolean;
  /** When the creator may ask again; null if they never have. */
  recheckAvailableAt: string | null;
  /**
   * The verified count and its date as everyone else sees them (the newer of
   * the latest check and the verification); null when not verified.
   */
  verifiedFollowerCount: number | null;
  verifiedAt: string | null;
};

/** The signed-in creator's figures on each of their platforms. */
export async function listOwnAudience(): Promise<OwnAudience[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("own_audience");
  if (error) throw new Error(`own audience failed (${error.code})`);
  return data.map((row) => ({
    platform: row.platform,
    handle: row.handle,
    state: stateOf(row.state),
    medianViews: row.median_views ?? null,
    postCount: row.post_count ?? null,
    followerCount: row.follower_count ?? null,
    checkedAt: row.checked_at ?? null,
    recheckOpen: row.recheck_open,
    recheckAvailableAt: row.recheck_available_at ?? null,
    verifiedFollowerCount: row.verified_follower_count ?? null,
    verifiedAt: row.verified_at ?? null,
  }));
}

/**
 * The signed-in creator asks for a recheck of one platform; the request's id.
 * Refused with not_checked, recheck_open or recheck_too_soon.
 */
export async function requestAudienceRecheck(
  platform: Platform,
): Promise<Result<string>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("request_audience_recheck", {
    on_platform: platform,
  });
  if (error) return refused(error, "audience recheck request");
  return { ok: true, value: data };
}

// Admins ------------------------------------------------------------------------------

/**
 * An admin records what they saw on a verified platform: the follower count
 * and up to 10 recent view counts, newest first (parse them with
 * parseRecentViews). The check's id; refused with not_verified when the
 * platform's current handle isn't verified.
 */
export async function recordAudienceCheck(
  creatorId: string,
  platform: Platform,
  followerCount: number,
  views: number[],
): Promise<Result<string>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("record_audience_check", {
    creator: creatorId,
    on_platform: platform,
    follower_count: followerCount,
    recent_views: views,
  });
  if (error) return refused(error, "audience check");
  return { ok: true, value: data };
}

export type AudienceCutoff = {
  platform: Platform;
  /** Basis points of followers; null means nothing on the platform is flagged. */
  minViewsBps: number | null;
  updatedAt: string;
};

/** One row per platform. Admins only (RLS). */
export async function listAudienceCutoffs(): Promise<AudienceCutoff[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("audience_cutoffs")
    .select("platform, min_views_bps, updated_at")
    .order("platform");
  if (error) throw new Error(`audience cut-offs failed (${error.code})`);
  return data.map((row) => ({
    platform: row.platform,
    minViewsBps: row.min_views_bps,
    updatedAt: row.updated_at,
  }));
}

/**
 * An admin sets a platform's cut-off (1 to 10,000 basis points, from
 * percentToBps) or clears it with null. The database tells every creator
 * whose flag appears or clears because of it.
 */
export async function setAudienceCutoff(
  platform: Platform,
  bps: number | null,
): Promise<Result<null>> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("set_audience_cutoff", {
    on_platform: platform,
    min_views_bps: nullable<number>(bps),
  });
  if (error) return refused(error, "audience cut-off");
  return { ok: true, value: null };
}

export type AudienceRecheck = {
  requestId: string;
  requestedAt: string;
  creator: { userId: string; displayName: string; slug: string | null };
  platform: Platform;
  handle: string;
  /** The latest check's figures on that handle. */
  followerCount: number | null;
  medianViews: number | null;
  postCount: number | null;
  checkedAt: string | null;
};

/** Open recheck requests, oldest first. Admins only. */
export async function listAudienceRechecks(): Promise<AudienceRecheck[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("list_audience_rechecks");
  if (error) throw new Error(`audience rechecks failed (${error.code})`);
  return data.map((row) => ({
    requestId: row.request_id,
    requestedAt: row.requested_at,
    creator: {
      userId: row.user_id,
      displayName: row.display_name,
      slug: row.slug ?? null,
    },
    platform: row.platform,
    handle: row.handle,
    followerCount: row.follower_count ?? null,
    medianViews: row.median_views ?? null,
    postCount: row.post_count ?? null,
    checkedAt: row.checked_at ?? null,
  }));
}

export type VerifiedPlatform = {
  creator: { userId: string; displayName: string; slug: string | null };
  platform: Platform;
  handle: string;
  /** The effective count: the newer of the latest check and the verification. */
  verifiedFollowerCount: number | null;
  state: AudienceState;
  medianViews: number | null;
  /** The latest check's own follower count, which its median goes with. */
  audienceFollowerCount: number | null;
  checkedAt: string | null;
  /** The standing verification, and whether the creator earned it by connecting. */
  verificationId: string;
  connected: boolean;
};

export const VERIFIED_PLATFORMS_PAGE_SIZE = 50;

/**
 * One page (from 1) of verified platforms, never-checked first, then the
 * oldest check first. Admins only.
 */
export async function listVerifiedPlatforms(
  page: number,
): Promise<{ platforms: VerifiedPlatform[]; total: number }> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("list_verified_platforms", {
    page_size: VERIFIED_PLATFORMS_PAGE_SIZE,
    page_offset: (Math.max(1, page) - 1) * VERIFIED_PLATFORMS_PAGE_SIZE,
  });
  if (error) throw new Error(`verified platforms failed (${error.code})`);
  return {
    platforms: data.map((row) => ({
      creator: {
        userId: row.user_id,
        displayName: row.display_name,
        slug: row.slug ?? null,
      },
      platform: row.platform,
      handle: row.handle,
      verifiedFollowerCount: row.verified_follower_count ?? null,
      state: stateOf(row.state),
      medianViews: row.median_views ?? null,
      audienceFollowerCount: row.audience_follower_count ?? null,
      checkedAt: row.checked_at ?? null,
      verificationId: row.verification_id,
      connected: row.verification_source === "connected",
    })),
    total: data[0]?.total_count ?? 0,
  };
}
