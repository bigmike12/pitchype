// Reading a connected TikTok, YouTube or Instagram account into an audience
// check (designs: docs/superpowers/specs/2026-12-11-social-connect-design.md
// §5.3, 2026-12-12-youtube-connect-design.md §5.3 and
// 2026-12-13-instagram-connect-design.md).
//
// Invariants:
//   - A check is written only with a follower count and a handle the platform
//     really sent. A missing figure is never a zero: a YouTube channel that
//     hides its subscriber count is not read.
//   - The database decides whether the check may be written: the connection
//     still exists and the handle is the creator's verified one
//     (record_connected_audience_check()). It also refuses to let a read with
//     too few posts replace a low-views flag.
//   - At most one read a day, counted only when a check was written.
//   - An Instagram read counts only Reels whose views Instagram gave. When
//     fewer than half of the Reels asked about have views, nothing is written:
//     the median of a skewed few could set or clear a flag wrongly. The trade-off
//     is that a creator whose Reels often hide insights is not read that day.
//   - Nothing here touches money.
//
// Logs carry a step and a code, never a token or anything the platform sent.
// The database and the platforms come in through `deps`, so node tests pass
// fakes. A spent YouTube quota is no fault of the connection: it never marks
// one as needing a reconnect.

import type { Result } from "./db/refusal.ts";
import {
  INSTAGRAM_SCOPES,
  InstagramError,
  fetchAccount as fetchInstagramAccount,
  fetchInsights as fetchInstagramInsights,
  listMedia as listInstagramMedia,
  type InstagramErrorCode,
  type InstagramMedia,
} from "./instagram.ts";
import {
  connectedAccessToken,
  providerRefresh,
  usableConnection,
  type TokenDeps,
  type TokenFailure,
} from "./social-tokens.ts";
import type { SocialPlatform } from "./social-rows.ts";
import {
  TikTokError,
  fetchAccount,
  listVideos,
  type TikTokErrorCode,
  type TikTokVideo,
} from "./tiktok.ts";
import {
  YOUTUBE_SCOPE,
  YoutubeError,
  fetchChannels,
  fetchVideos,
  listUploads,
  youtubeIsLongVideo,
  type YoutubeErrorCode,
  type YoutubeVideo,
} from "./youtube.ts";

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
  | "too_few_to_clear"
  | "quota"
  | "no_follower_count";

export type AudienceReadResult =
  | { ok: true; value: { checkId: string } }
  | { ok: false; reason: AudienceReadFailure };

type WriteDeps = {
  recordConnectedCheck: (
    userId: string,
    platform: SocialPlatform,
    handle: string,
    followerCount: number,
    recentViews: number[],
  ) => Promise<Result<{ checkId: string }>>;
  touchLastRead: (
    userId: string,
    platform: SocialPlatform,
    at: Date,
  ) => Promise<void>;
};

export type AudienceReadDeps = TokenDeps &
  WriteDeps & {
    fetchAccount: typeof fetchAccount;
    listVideos: typeof listVideos;
  };

export type YoutubeReadDeps = TokenDeps &
  WriteDeps & {
    fetchChannels: typeof fetchChannels;
    listUploads: typeof listUploads;
    fetchVideos: typeof fetchVideos;
  };

export type InstagramReadDeps = TokenDeps &
  WriteDeps & {
    fetchInstagramAccount: typeof fetchInstagramAccount;
    listInstagramMedia: typeof listInstagramMedia;
    fetchInstagramInsights: typeof fetchInstagramInsights;
  };

// Imported lazily because it loads the Supabase clients, which node tests cannot.
async function realDeps(): Promise<
  AudienceReadDeps & YoutubeReadDeps & InstagramReadDeps
> {
  const social = await import("./db/social.ts");
  return {
    readStoredConnection: social.readStoredConnection,
    refresh: providerRefresh,
    saveRefreshedTokens: social.saveRefreshedTokens,
    markNeedsReconnect: social.markNeedsReconnect,
    fetchAccount,
    listVideos,
    fetchChannels,
    listUploads,
    fetchVideos,
    fetchInstagramAccount,
    listInstagramMedia,
    fetchInstagramInsights,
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

/** The same figures for YouTube: long videos only, from the creator's channel. */
export function recentQualifyingYoutubeViews(
  videos: YoutubeVideo[],
  channelId: string,
  now: Date,
): number[] {
  const oldest = now.getTime() - MAX_AGE_MS;
  return videos
    .filter(
      (video) =>
        video.channelId === channelId &&
        video.privacy !== "private" &&
        video.views !== null &&
        video.publishedAt.getTime() >= oldest &&
        youtubeIsLongVideo(video),
    )
    .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime())
    .slice(0, MAX_VIDEOS)
    .map((video) => Math.min(video.views ?? 0, MAX_COUNT));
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

// YouTube ------------------------------------------------------------------------

type YoutubeFigures =
  | {
      ok: true;
      handle: string | null;
      /** Null when the channel hides its subscriber count. */
      followerCount: number | null;
      videos: YoutubeVideo[];
    }
  | { ok: false; code: YoutubeErrorCode | "no_channel"; step: string };

/**
 * The connected channel and its recent long videos: three calls, one unit of
 * quota each. The channel is found by its id, never its handle, and only the
 * videos published in the last 90 days are asked about. The file details
 * (which give a video's shape) are the owner's to read, and these are the
 * creator's own uploads.
 */
async function fetchYoutubeFigures(
  deps: YoutubeReadDeps,
  accessToken: string,
  channelId: string,
  now: Date,
): Promise<YoutubeFigures> {
  let step = "channels";
  try {
    const channels = await deps.fetchChannels(accessToken);
    const channel = channels.find((c) => c.id === channelId);
    if (channel === undefined || channel.uploadsPlaylistId === null) {
      return { ok: false, code: "no_channel", step };
    }
    const { handle, subscriberCount: followerCount } = channel;
    if (followerCount === null) {
      return { ok: true, handle, followerCount, videos: [] };
    }

    step = "uploads";
    const uploads = await deps.listUploads(
      accessToken,
      channel.uploadsPlaylistId,
      50,
    );
    const oldest = now.getTime() - MAX_AGE_MS;
    const ids = uploads
      .filter((upload) => upload.publishedAt.getTime() >= oldest)
      .map((upload) => upload.videoId);

    step = "videos fileDetails";
    const videos = await deps.fetchVideos(accessToken, ids, {
      includeFileDetails: true,
    });
    return { ok: true, handle, followerCount, videos };
  } catch (error) {
    if (error instanceof YoutubeError) {
      return { ok: false, code: error.code, step };
    }
    throw error;
  }
}

export async function readYoutubeAudience(
  userId: string,
  now: Date,
  options: { ignoreDailyLimit?: boolean } = {},
  deps?: YoutubeReadDeps,
): Promise<AudienceReadResult> {
  const d = deps ?? (await realDeps());

  // Everything that needs no call to Google is decided first.
  const stored = await usableConnection(userId, "youtube", d);
  if (!stored.ok) return stored;
  const { scopes, lastReadAt, externalId } = stored.connection;
  if (!scopes.includes(YOUTUBE_SCOPE)) return failed("missing_scope");
  if (!options.ignoreDailyLimit && !canRead(lastReadAt, now)) {
    return failed("read_too_soon");
  }

  let token = await connectedAccessToken(userId, "youtube", now, d);
  if (!token.ok) return token;
  let figures = await fetchYoutubeFigures(
    d,
    token.accessToken,
    externalId,
    now,
  );
  if (!figures.ok && figures.code === "refused") {
    // The token may have been replaced or withdrawn: refresh once and retry.
    token = await connectedAccessToken(userId, "youtube", now, d, {
      rejectedToken: token.accessToken,
    });
    if (!token.ok) return token;
    figures = await fetchYoutubeFigures(d, token.accessToken, externalId, now);
  }
  if (!figures.ok) {
    console.error(`youtube read failed: ${figures.step}`, figures.code);
    return failed(figures.code === "quota" ? "quota" : "unavailable");
  }

  const { handle, followerCount } = figures;
  if (followerCount === null) return failed("no_follower_count");
  if (handle === null) {
    console.error("youtube read failed: account", "missing_field");
    return failed("unavailable");
  }

  const written = await d.recordConnectedCheck(
    userId,
    "youtube",
    handle,
    Math.min(followerCount, MAX_COUNT),
    recentQualifyingYoutubeViews(figures.videos, externalId, now),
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
        console.error("youtube read failed: record", written.reason);
        return failed("unavailable");
    }
  }

  await d.touchLastRead(userId, "youtube", now);
  return { ok: true, value: written.value };
}

// Instagram ----------------------------------------------------------------------

// The permission that insights need; the connect route refuses a connection
// without both, but a creator can also withdraw one at Instagram afterwards.
const INSTAGRAM_INSIGHTS_SCOPE = INSTAGRAM_SCOPES[1];

const sameHandle = (a: string, b: string) =>
  a.replace(/^@/, "").toLowerCase() === b.replace(/^@/, "").toLowerCase();

/** The Reels a check counts: the newest 10 from the last 90 days. */
export function recentInstagramReels(
  media: InstagramMedia[],
  now: Date,
): InstagramMedia[] {
  const oldest = now.getTime() - MAX_AGE_MS;
  return media
    .filter((item) => item.isReel && item.publishedAt.getTime() >= oldest)
    .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime())
    .slice(0, MAX_VIDEOS);
}

type InstagramFigures =
  | {
      ok: true;
      username: string | null;
      /** Null when Instagram shows no follower count. */
      followers: number | null;
      /** Views of the counted Reels, newest first; a Reel with none is left out. */
      views: number[];
      /** How many Reels were asked about. */
      asked: number;
    }
  | { ok: false; code: InstagramErrorCode; step: string };

/**
 * The connected account, its newest posts and the insights of just the Reels
 * a check counts: three calls (the insights are one call per Reel). A
 * private account without a follower count is stopped before the posts.
 */
async function fetchInstagramFigures(
  deps: InstagramReadDeps,
  accessToken: string,
  connectedHandle: string,
  now: Date,
): Promise<InstagramFigures> {
  let step = "account";
  try {
    const account = await deps.fetchInstagramAccount(accessToken);
    const { username, followers } = account;
    // Nothing more is asked of an account that can't be written anyway.
    if (
      followers === null ||
      username === null ||
      !sameHandle(username, connectedHandle)
    ) {
      return { ok: true, username, followers, views: [], asked: 0 };
    }

    step = "media";
    const media = await deps.listInstagramMedia(accessToken, { limit: 25 });
    const reels = recentInstagramReels(media, now);
    if (reels.length === 0) {
      return { ok: true, username, followers, views: [], asked: 0 };
    }

    step = "insights";
    const insights = await deps.fetchInstagramInsights(
      accessToken,
      reels.map((reel) => reel.id),
    );
    const views: number[] = [];
    for (const reel of reels) {
      // Views Instagram doesn't give are left out, never counted as zero.
      const seen = insights.get(reel.id)?.views;
      if (seen !== null && seen !== undefined) {
        views.push(Math.min(seen, MAX_COUNT));
      }
    }
    return { ok: true, username, followers, views, asked: reels.length };
  } catch (error) {
    if (error instanceof InstagramError) {
      return { ok: false, code: error.code, step };
    }
    throw error;
  }
}

export async function readInstagramAudience(
  userId: string,
  now: Date,
  options: { ignoreDailyLimit?: boolean } = {},
  deps?: InstagramReadDeps,
): Promise<AudienceReadResult> {
  const d = deps ?? (await realDeps());

  // Everything that needs no call to Instagram is decided first.
  const stored = await usableConnection(userId, "instagram", d);
  if (!stored.ok) return stored;
  const { scopes, lastReadAt, handle: connectedHandle } = stored.connection;
  if (!scopes.includes(INSTAGRAM_INSIGHTS_SCOPE))
    return failed("missing_scope");
  if (!options.ignoreDailyLimit && !canRead(lastReadAt, now)) {
    return failed("read_too_soon");
  }

  let token = await connectedAccessToken(userId, "instagram", now, d);
  if (!token.ok) return token;
  let figures = await fetchInstagramFigures(
    d,
    token.accessToken,
    connectedHandle,
    now,
  );
  if (!figures.ok && figures.code === "refused") {
    // The token may have been replaced or withdrawn: refresh once and retry.
    token = await connectedAccessToken(userId, "instagram", now, d, {
      rejectedToken: token.accessToken,
    });
    if (!token.ok) return token;
    figures = await fetchInstagramFigures(
      d,
      token.accessToken,
      connectedHandle,
      now,
    );
  }
  if (!figures.ok) {
    console.error(`instagram read failed: ${figures.step}`, figures.code);
    // The connection can't read insights: the creator has to reconnect.
    return failed(
      figures.code === "permission" ? "missing_scope" : "unavailable",
    );
  }

  const { username, followers } = figures;
  if (followers === null) return failed("no_follower_count");
  if (username === null) {
    console.error("instagram read failed: account", "missing_field");
    return failed("unavailable");
  }
  // The account was matched to the profile's handle when it connected; if its
  // username has changed since, it is no longer the verified one.
  if (!sameHandle(username, connectedHandle)) {
    return failed("not_verified");
  }
  // Instagram gave views for under half of the Reels: not a creator with few
  // views, but figures we can't trust the median of.
  if (figures.views.length * 2 < figures.asked) {
    console.error("instagram read failed: insights", "views_unavailable");
    return failed("unavailable");
  }

  const written = await d.recordConnectedCheck(
    userId,
    "instagram",
    username,
    Math.min(followers, MAX_COUNT),
    figures.views,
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
        console.error("instagram read failed: record", written.reason);
        return failed("unavailable");
    }
  }

  await d.touchLastRead(userId, "instagram", now);
  return { ok: true, value: written.value };
}
