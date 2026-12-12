// Reading a connected TikTok account into an audience check (design:
// docs/superpowers/specs/2026-12-11-social-connect-design.md §5.3).
//
// Invariants:
//   - A check is written only with a follower count and a handle TikTok really
//     sent. A missing figure is never a zero.
//   - The database decides whether the check may be written: the connection
//     still exists and the handle is the creator's verified one
//     (record_connected_audience_check()). It also refuses to let a read with
//     too few posts replace a low-views flag.
//   - At most one read a day, counted only when a check was written.
//   - Nothing here touches money.
//
// Logs carry a step and a code, never a token or anything TikTok sent. The
// database and TikTok come in through `deps`, so node tests pass fakes.

import type { Result } from "./db/refusal.ts";
import {
  connectedAccessToken,
  providerRefresh,
  usableConnection,
  type TokenDeps,
  type TokenFailure,
} from "./social-tokens.ts";
import {
  TikTokError,
  fetchAccount,
  listVideos,
  type TikTokErrorCode,
  type TikTokVideo,
} from "./tiktok.ts";

const DAY_MS = 24 * 60 * 60_000;
// The same rule as an admin's check: up to 10 videos from the last 90 days.
const MAX_AGE_MS = 90 * DAY_MS;
const MAX_VIDEOS = 10;
// The columns are Postgres integers.
const MAX_COUNT = 2_147_483_647;
const NEEDED_SCOPES = ["user.info.profile", "user.info.stats", "video.list"];

export type AudienceReadFailure =
  | TokenFailure
  | "read_too_soon"
  | "missing_scope"
  | "handle_changed"
  | "not_verified"
  | "too_few_to_clear";

export type AudienceReadResult =
  | { ok: true; value: { checkId: string } }
  | { ok: false; reason: AudienceReadFailure };

export type AudienceReadDeps = TokenDeps & {
  fetchAccount: typeof fetchAccount;
  listVideos: typeof listVideos;
  recordConnectedCheck: (
    userId: string,
    platform: "tiktok",
    handle: string,
    followerCount: number,
    recentViews: number[],
  ) => Promise<Result<{ checkId: string }>>;
  touchLastRead: (
    userId: string,
    platform: "tiktok",
    at: Date,
  ) => Promise<void>;
};

// Imported lazily because it loads the Supabase clients, which node tests cannot.
async function realDeps(): Promise<AudienceReadDeps> {
  const social = await import("./db/social.ts");
  return {
    readStoredConnection: social.readStoredConnection,
    refresh: providerRefresh,
    saveRefreshedTokens: social.saveRefreshedTokens,
    markNeedsReconnect: social.markNeedsReconnect,
    fetchAccount,
    listVideos,
    recordConnectedCheck: social.recordConnectedCheck,
    touchLastRead: social.touchLastRead,
  };
}

/** Views of the videos a check counts, newest first. */
export function recentQualifyingViews(
  videos: TikTokVideo[],
  now: Date,
): number[] {
  const oldest = now.getTime() - MAX_AGE_MS;
  return videos
    .filter((video) => video.createdAt.getTime() >= oldest)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, MAX_VIDEOS)
    .map((video) => Math.min(video.views, MAX_COUNT));
}

export function canRead(lastReadAt: Date | null, now: Date): boolean {
  return lastReadAt === null || now.getTime() - lastReadAt.getTime() >= DAY_MS;
}

const failed = (reason: AudienceReadFailure): AudienceReadResult => ({
  ok: false,
  reason,
});

/** The account and its newest page of videos, or why TikTok didn't give them. */
async function fetchFigures(
  deps: AudienceReadDeps,
  accessToken: string,
  scopes: string[],
): Promise<
  | {
      account: Awaited<ReturnType<typeof fetchAccount>>;
      videos: TikTokVideo[];
    }
  | TikTokErrorCode
> {
  try {
    const account = await deps.fetchAccount(accessToken, scopes);
    // One page is 20 videos, newest first: enough for the 10 a check counts.
    const { videos } = await deps.listVideos(accessToken, null);
    return { account, videos };
  } catch (error) {
    if (error instanceof TikTokError) return error.code;
    throw error;
  }
}

export async function readTiktokAudience(
  userId: string,
  now: Date,
  options: { ignoreDailyLimit?: boolean } = {},
  deps?: AudienceReadDeps,
): Promise<AudienceReadResult> {
  const d = deps ?? (await realDeps());

  // Everything that needs no call to TikTok is decided first.
  const stored = await usableConnection(userId, "tiktok", d);
  if (!stored.ok) return stored;
  const { scopes, lastReadAt } = stored.connection;
  if (!NEEDED_SCOPES.every((scope) => scopes.includes(scope))) {
    return failed("missing_scope");
  }
  if (!options.ignoreDailyLimit && !canRead(lastReadAt, now)) {
    return failed("read_too_soon");
  }

  let token = await connectedAccessToken(userId, "tiktok", now, d);
  if (!token.ok) return token;
  let figures = await fetchFigures(d, token.accessToken, scopes);
  if (figures === "refused") {
    // The token may have been replaced or withdrawn: refresh once and retry.
    token = await connectedAccessToken(userId, "tiktok", now, d, {
      rejectedToken: token.accessToken,
    });
    if (!token.ok) return token;
    figures = await fetchFigures(d, token.accessToken, scopes);
  }
  if (typeof figures === "string") {
    console.error("tiktok read failed: fetch", figures);
    return failed("unavailable");
  }

  const { handle, followerCount } = figures.account;
  if (handle === null || followerCount === null) {
    console.error("tiktok read failed: account", "missing_field");
    return failed("unavailable");
  }

  const written = await d.recordConnectedCheck(
    userId,
    "tiktok",
    handle,
    Math.min(followerCount, MAX_COUNT),
    recentQualifyingViews(figures.videos, now),
  );
  if (!written.ok) {
    switch (written.reason) {
      case "no_connection":
        return failed("not_connected");
      case "handle_changed":
      case "not_verified":
      case "too_few_to_clear":
        return failed(written.reason);
      default:
        console.error("tiktok read failed: record", written.reason);
        return failed("unavailable");
    }
  }

  await d.touchLastRead(userId, "tiktok", now);
  return { ok: true, value: written.value };
}
