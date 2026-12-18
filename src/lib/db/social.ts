// Data access for connected social accounts (migration 20261211100000). This
// is the only code that handles the sealed tokens: it seals them on the way in
// and opens them on the way out. A creator reads their own status through
// their session; everything else is the service role, so every userId here
// must come from the session or from our own rows, never from a request.
//
// A database error is reported by its code only: the details of a failed
// constraint can quote the row, sealed tokens included.

import { openToken, sealToken } from "@/lib/social-crypto";
import {
  mapOwnConnection,
  mapStored,
  type OwnSocialConnection,
  type SocialPlatform,
  type StoredConnection,
} from "@/lib/social-rows";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";

import { refused, type Result } from "./refusal";

export type { OwnSocialConnection, SocialPlatform, StoredConnection };

/** The signed-in creator's connections, without tokens. */
export async function ownSocialConnections(): Promise<OwnSocialConnection[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("own_social_connections");
  if (error) throw new Error(`own social connections failed (${error.code})`);
  return data.map(mapOwnConnection);
}

/** One creator's connection with its tokens opened; null if there is none. */
export async function readStoredConnection(
  userId: string,
  platform: SocialPlatform,
): Promise<StoredConnection | null> {
  const { data, error } = await createAdminClient()
    .from("social_connections")
    .select(
      "user_id, platform, external_id, handle, scopes, status, access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at, last_read_at",
    )
    .eq("user_id", userId)
    .eq("platform", platform)
    .maybeSingle();
  if (error) throw new Error(`read social connection failed (${error.code})`);
  return data === null ? null : mapStored(data, openToken);
}

/**
 * The handle the signed-in creator has on their profile for a platform, as
 * stored (lower case, no "@"); null if they have none. Runs as the creator, so
 * row level security keeps it to their own row.
 */
export async function profileHandle(
  userId: string,
  platform: SocialPlatform,
): Promise<string | null> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("influencer_platforms")
    .select("handle")
    .eq("user_id", userId)
    .eq("platform", platform)
    .maybeSingle();
  if (error) throw new Error(`profile handle lookup failed (${error.code})`);
  return data?.handle ?? null;
}

/**
 * Connects, or reconnects, a creator's account, and verifies the handle with
 * `followerCount` when it matches the profile's (no count, no verification).
 * Refused with handle_mismatch, handle_verified_elsewhere or
 * account_connected_elsewhere; a refusal saves and verifies nothing.
 */
export async function saveSocialConnection(input: {
  userId: string;
  platform: SocialPlatform;
  externalId: string;
  handle: string;
  scopes: string[];
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
  followerCount: number | null;
}): Promise<Result<void>> {
  const { error } = await createAdminClient().rpc("save_social_connection", {
    creator: input.userId,
    on_platform: input.platform,
    account_id: input.externalId,
    account_handle: input.handle,
    granted_scopes: input.scopes,
    access_enc: sealToken(input.accessToken),
    refresh_enc: sealToken(input.refreshToken),
    access_expires: input.accessExpiresAt.toISOString(),
    refresh_expires: input.refreshExpiresAt.toISOString(),
    // The generated type has no null for an argument; the function takes one
    // ("no count shared") and then connects without verifying.
    account_followers: input.followerCount as number,
  });
  if (error) {
    // The function turns its own unique violation into the refusal; this
    // covers one that reaches us raw.
    if (error.code === "23505") {
      return { ok: false, reason: "account_connected_elsewhere" };
    }
    return refused(error, "save social connection");
  }
  return { ok: true, value: undefined };
}

/**
 * Stores the pair a refresh returned. Throws if it wasn't stored, including
 * when the account was disconnected while TikTok was answering.
 */
export async function saveRefreshedTokens(
  userId: string,
  platform: SocialPlatform,
  accessToken: string,
  refreshToken: string,
  accessExpiresAt: Date,
  refreshExpiresAt: Date,
): Promise<void> {
  const { error } = await createAdminClient().rpc("update_social_tokens", {
    creator: userId,
    on_platform: platform,
    access_enc: sealToken(accessToken),
    refresh_enc: sealToken(refreshToken),
    access_expires: accessExpiresAt.toISOString(),
    refresh_expires: refreshExpiresAt.toISOString(),
  });
  if (error) throw new Error(`save refreshed tokens failed (${error.code})`);
}

/**
 * Marks a connection TikTok no longer honours and tells the creator. Does
 * nothing unless it is still connected with the access expiry the caller saw.
 * `code` is a short one of ours (a-z, 0-9 and _), never a provider message.
 */
export async function markNeedsReconnect(
  userId: string,
  platform: SocialPlatform,
  code: string,
  seenAccessExpiresAt: Date,
): Promise<void> {
  const { error } = await createAdminClient().rpc(
    "mark_social_needs_reconnect",
    {
      creator: userId,
      on_platform: platform,
      reason: code,
      seen_access_expires: seenAccessExpiresAt.toISOString(),
    },
  );
  if (error) throw new Error(`mark needs reconnect failed (${error.code})`);
}

/**
 * Deletes the stored tokens. Does nothing if there is no connection. For a
 * YouTube connection it also deletes that creator's YouTube figures (Google's
 * rule on revoked access, docs/app-review-audit.md §3).
 */
export async function disconnectSocialConnection(
  userId: string,
  platform: SocialPlatform,
): Promise<void> {
  const { error } = await createAdminClient().rpc("delete_social_connection", {
    creator: userId,
    on_platform: platform,
  });
  if (error) throw new Error(`disconnect failed (${error.code})`);
}

/**
 * Switches whether businesses the creator works with may see the figures read
 * from this connection (docs/app-review-audit.md §9.1). The database decides
 * who actually sees what; this only records the creator's say. False when the
 * creator has no connection on that platform.
 */
export async function setSocialSharing(
  userId: string,
  platform: SocialPlatform,
  allow: boolean,
): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("set_social_sharing", {
    creator: userId,
    on_platform: platform,
    allow,
  });
  if (error) throw new Error(`set sharing failed (${error.code})`);
  return data;
}

/**
 * Ends the connections nobody has read or refreshed since their tokens could
 * last (the daily job calls this). Each one is marked as needing reconnecting,
 * which empties its tokens, tells the creator and, for YouTube, deletes its
 * figures. Returns how many it found.
 */
export async function expireIdleConnections(): Promise<number> {
  const { data, error } = await createAdminClient().rpc(
    "expire_idle_social_connections",
  );
  if (error) throw new Error(`expire idle connections failed (${error.code})`);
  return data;
}

/**
 * Writes an audience check from what the connected account showed. Refused
 * with no_connection, handle_changed, not_verified or too_few_to_clear.
 */
export async function recordConnectedCheck(
  userId: string,
  platform: SocialPlatform,
  handle: string,
  followerCount: number,
  recentViews: number[],
): Promise<Result<{ checkId: string }>> {
  const { data, error } = await createAdminClient().rpc(
    "record_connected_audience_check",
    {
      creator: userId,
      on_platform: platform,
      account_handle: handle,
      follower_count: followerCount,
      recent_views: recentViews,
    },
  );
  if (error) return refused(error, "record connected check");
  return { ok: true, value: { checkId: data } };
}

/** The one column the service role may write directly. */
export async function touchLastRead(
  userId: string,
  platform: SocialPlatform,
  at: Date,
): Promise<void> {
  const { error } = await createAdminClient()
    .from("social_connections")
    .update({ last_read_at: at.toISOString() })
    .eq("user_id", userId)
    .eq("platform", platform);
  if (error) throw new Error(`touch last read failed (${error.code})`);
}
