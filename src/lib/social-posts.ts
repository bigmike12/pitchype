// Which of a hire's submitted links are the creator's own TikTok, YouTube or
// Instagram posts, and reading their figures (designs:
// docs/superpowers/specs/2026-12-11-social-connect-design.md §5.4,
// docs/superpowers/specs/2026-12-12-youtube-connect-design.md §5.4, §7 and
// docs/superpowers/specs/2026-12-13-instagram-connect-design.md).
//
// Invariants:
//   - A TikTok figure is written only for a video TikTok returned to the
//     creator's own token. A YouTube figure is written only for a video Google
//     returned whose channel is the connected channel. An Instagram figure is
//     written only for a post in the creator's own media list (that list is the
//     proof of ownership). record_post_snapshots()
//     also checks that the link is on the hire, the hire is still running and
//     the creator is still connected.
//   - A read the platform didn't finish writes nothing, and a failed Google or
//     Instagram call is never recorded as a miss.
//   - A video a finished read didn't return is sent as not found, so a post that
//     was deleted or made private stops counting. A YouTube video that came
//     back on another channel is not the creator's: it is neither counted nor
//     sent as not found.
//   - The platforms are read independently: one failing never stops or erases
//     the others. A spent YouTube quota or Instagram rate limit stops that
//     platform for the day's run only; it never marks a connection.
//   - A post read never touches last_read_at: that is the daily limit on
//     audience reads.
//   - Nothing here touches money, an engagement or a notification.
//
// Logs carry a step and a code or error name, never a token or anything TikTok
// sent. The database and TikTok come in through `deps`, so node tests pass
// fakes.

import type { Result } from "./db/refusal.ts";
import {
  InstagramError,
  INSTAGRAM_INSIGHTS_SCOPE,
  fetchInsights,
  listMedia,
  type InstagramInsights,
  type InstagramMedia,
} from "./instagram.ts";
import { connectConfigured } from "./social-connect.ts";
import {
  instagramShortcode,
  isInstagramLink,
  tiktokVideoId,
  youtubeVideoId,
} from "./social-links.ts";
import type { SocialPlatform } from "./social-rows.ts";
import {
  connectedAccessToken,
  providerRefresh,
  usableConnection,
  type TokenDeps,
} from "./social-tokens.ts";
import {
  TikTokError,
  fetchAccount,
  queryVideos,
  type TikTokVideo,
} from "./tiktok.ts";
import { YoutubeError, fetchVideos, type YoutubeVideo } from "./youtube.ts";

// The most video IDs one query takes.
const QUERY_SIZE = 20;

/**
 * `ownVideos` is keyed by video ID and holds only videos TikTok says are the
 * creator's. A video is matched once, by its first link.
 */
export function matchPosts(
  links: string[],
  ownVideos: Map<string, TikTokVideo>,
): { matched: { url: string; video: TikTokVideo }[]; unmatched: string[] } {
  const matched = new Map<string, { url: string; video: TikTokVideo }>();
  const unmatched: string[] = [];
  for (const url of new Set(links)) {
    const id = tiktokVideoId(url);
    const video = id === null ? undefined : ownVideos.get(id);
    if (!video) unmatched.push(url);
    else if (!matched.has(video.id)) matched.set(video.id, { url, video });
  }
  return { matched: [...matched.values()], unmatched };
}

/**
 * One row of record_post_snapshots(): a post's figures, or that the platform no
 * longer returns it. A found row needs its views; a platform may hide the other
 * counts (null, never zero). The database keeps a miss only for a post it had.
 */
export type PostSnapshot = {
  platform: "tiktok" | "youtube" | "instagram";
  post_id: string;
  url: string;
} & (
  | {
      views: number;
      likes?: number | null;
      comments?: number | null;
      shares?: number | null;
    }
  | { found: false }
);

/**
 * Which of the submitted links are the connected channel's own videos. A link
 * counts only when `videos` (what Google returned) has its ID on `channelId`.
 * A video is one post however it was linked (watch, Shorts, youtu.be), by its
 * first link. `found` has each counted video's figures; a hidden like or
 * comment count is null, and YouTube has no share count. `missed` has each
 * linked video Google did not return or that the channel has made private, by
 * its first link. `unmatched` has the links that are not a video, and videos
 * on another channel, which are never a miss: they were never the creator's.
 */
export function matchYoutubePosts(
  links: string[],
  videos: YoutubeVideo[],
  channelId: string,
): { found: PostSnapshot[]; missed: PostSnapshot[]; unmatched: string[] } {
  const returned = new Map(videos.map((video) => [video.id, video]));
  const found = new Map<string, PostSnapshot>();
  const missed = new Map<string, PostSnapshot>();
  const unmatched: string[] = [];
  const seen = new Set<string>();
  for (const url of new Set(links)) {
    const id = youtubeVideoId(url);
    if (id === null) {
      unmatched.push(url);
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    const video = returned.get(id);
    if (video === undefined) {
      missed.set(id, { platform: "youtube", post_id: id, url, found: false });
    } else if (video.channelId !== channelId) {
      unmatched.push(url);
    } else if (video.privacy === "private") {
      // Google still returns a private video to its owner; it is gone to
      // everyone else, so it stops counting like a deleted one.
      missed.set(id, { platform: "youtube", post_id: id, url, found: false });
    } else if (video.views === null) {
      unmatched.push(url);
    } else {
      found.set(id, {
        platform: "youtube",
        post_id: id,
        url,
        views: video.views,
        likes: video.likes,
        comments: video.comments,
      });
    }
  }
  return {
    found: [...found.values()],
    missed: [...missed.values()],
    unmatched,
  };
}

/**
 * How many of the creator's newest posts one Instagram read looks through, the
 * same bound as the 50 uploads YouTube looks through. A link to a post older
 * than that is not matched, and a list that comes back full may be cut short.
 */
const INSTAGRAM_MEDIA_LIMIT = 50;

/** The media of `media` that the links name, each once. */
function mediaNamedBy(links: string[], media: InstagramMedia[]) {
  const byCode = new Map(media.map((item) => [item.shortcode, item]));
  const named = new Set<InstagramMedia>();
  for (const url of links) {
    const code = instagramShortcode(url);
    const item = code === null ? undefined : byCode.get(code);
    if (item !== undefined) named.add(item);
  }
  return [...named];
}

/**
 * Which of the submitted links are the connected account's own posts. A link
 * counts only when its shortcode is in `media`, the account's own media list;
 * `/reel/` and `/p/` links to one shortcode are one post, by the first link.
 * `found` has each counted post's figures (a hidden count is null, never zero).
 * A post whose insights Instagram didn't give, or gave no views for, is
 * `unmatched`: nothing is written, so an earlier reading stays.
 *
 * A link not in the list is `unmatched` (another account's post, or older than
 * the window read). Only when `listComplete` (the list is everything the account
 * has, not cut off at the limit) is it `missed`: the post is gone from the
 * account. The database keeps a miss only for a post it had found, so a link
 * that was never the creator's costs nothing.
 */
export function matchInstagramPosts(
  links: string[],
  media: InstagramMedia[],
  insights: Map<string, InstagramInsights | null>,
  listComplete = false,
): { found: PostSnapshot[]; missed: PostSnapshot[]; unmatched: string[] } {
  const byCode = new Map(media.map((item) => [item.shortcode, item]));
  const found: PostSnapshot[] = [];
  const missed: PostSnapshot[] = [];
  const unmatched: string[] = [];
  const seen = new Set<string>();
  for (const url of new Set(links)) {
    const code = instagramShortcode(url);
    if (code === null) {
      unmatched.push(url);
      continue;
    }
    if (seen.has(code)) continue;
    seen.add(code);
    const item = byCode.get(code);
    if (item === undefined) {
      if (listComplete) {
        missed.push({
          platform: "instagram",
          post_id: code,
          url,
          found: false,
        });
      } else {
        unmatched.push(url);
      }
      continue;
    }
    const figures = insights.get(item.id);
    if (figures === null || figures === undefined || figures.views === null) {
      unmatched.push(url);
      continue;
    }
    found.push({
      platform: "instagram",
      post_id: code,
      url,
      views: figures.views,
      likes: figures.likes,
      comments: figures.comments,
      shares: figures.shares,
    });
  }
  return { found, missed, unmatched };
}

export type PostReadSkip =
  | "not_configured"
  | "quota"
  | "no_such_engagement"
  | "not_connected"
  | "needs_reconnect"
  | "missing_scope"
  | "unavailable"
  | "engagement_locked";

/** `skipped` is why nothing was read, or null when the hire's links were read. */
export type HirePostsResult = {
  read: number;
  unmatched: number;
  skipped: PostReadSkip | null;
};

export type HirePostsDeps = TokenDeps & {
  configured: (platform: SocialPlatform) => boolean;
  hireLinks: (engagementId: string) => Promise<string[]>;
  hireCreator: (engagementId: string) => Promise<string | null>;
  queryVideos: typeof queryVideos;
  fetchAccount: typeof fetchAccount;
  fetchVideos: typeof fetchVideos;
  listMedia: typeof listMedia;
  fetchInsights: typeof fetchInsights;
  recordPostSnapshots: (
    engagementId: string,
    rows: PostSnapshot[],
  ) => Promise<Result<void>>;
};

// Imported lazily because it loads the Supabase clients, which node tests cannot.
async function realDeps(): Promise<HirePostsDeps> {
  const social = await import("./db/social.ts");
  const posts = await import("./db/social-posts.ts");
  return {
    configured: (platform) => connectConfigured(process.env, platform),
    hireLinks: posts.hireLinks,
    hireCreator: posts.hireCreator,
    readStoredConnection: social.readStoredConnection,
    refresh: providerRefresh,
    saveRefreshedTokens: social.saveRefreshedTokens,
    markNeedsReconnect: social.markNeedsReconnect,
    queryVideos,
    fetchAccount,
    fetchVideos,
    listMedia,
    fetchInsights,
    recordPostSnapshots: posts.recordPostSnapshots,
  };
}

const skip = (skipped: PostReadSkip): HirePostsResult => ({
  read: 0,
  unmatched: 0,
  skipped,
});

/**
 * The creator's own videos, `unavailable` when TikTok couldn't answer, or
 * `refused` when it took nothing from this token.
 */
type OwnVideos = Map<string, TikTokVideo> | "refused" | "unavailable";

/**
 * Asks about `ids`. TikTok's docs don't say whether a deleted or someone else's
 * ID is left out or fails the whole batch, so a refused batch is asked again one
 * ID at a time. `refused` here means every request was.
 */
async function queryOwnVideos(
  deps: Pick<HirePostsDeps, "queryVideos">,
  accessToken: string,
  ids: string[],
): Promise<OwnVideos> {
  const own = new Map<string, TikTokVideo>();
  let answered = false;

  const ask = async (batch: string[]): Promise<"answered" | "refused"> => {
    try {
      for (const video of await deps.queryVideos(accessToken, batch)) {
        own.set(video.id, video);
      }
    } catch (error) {
      if (error instanceof TikTokError && error.code === "refused") {
        return "refused";
      }
      throw error;
    }
    answered = true;
    return "answered";
  };

  try {
    for (let start = 0; start < ids.length; start += QUERY_SIZE) {
      const batch = ids.slice(start, start + QUERY_SIZE);
      if ((await ask(batch)) === "answered") continue;
      for (const id of batch) await ask([id]);
    }
  } catch (error) {
    if (!(error instanceof TikTokError)) throw error;
    console.error("tiktok post read failed: query", error.code);
    return "unavailable";
  }
  return answered ? own : "refused";
}

/**
 * queryOwnVideos, telling a bad token apart from bad IDs: when every request was
 * refused, the account is asked for. If TikTok gives it, the token is good and
 * none of the IDs are the creator's.
 */
async function ownVideos(
  deps: Pick<HirePostsDeps, "queryVideos" | "fetchAccount">,
  accessToken: string,
  ids: string[],
): Promise<OwnVideos> {
  const own = await queryOwnVideos(deps, accessToken, ids);
  if (own !== "refused") return own;
  try {
    // No scopes named: only the account's ID is asked for.
    await deps.fetchAccount(accessToken, []);
  } catch (error) {
    if (!(error instanceof TikTokError)) throw error;
    if (error.code === "refused") return "refused";
    console.error("tiktok post read failed: probe", error.code);
    return "unavailable";
  }
  return new Map();
}

/** Reads the figures of the TikTok posts submitted on one hire. */
export async function readTiktokPosts(
  engagementId: string,
  now: Date,
  deps?: HirePostsDeps,
): Promise<HirePostsResult> {
  const d = deps ?? (await realDeps());
  if (!d.configured("tiktok")) return skip("not_configured");

  const links = await d.hireLinks(engagementId);
  const ids = [
    ...new Set(links.map(tiktokVideoId).filter((id) => id !== null)),
  ];
  // Nothing to ask TikTok about, so no token is opened or refreshed.
  if (ids.length === 0) {
    return { read: 0, unmatched: new Set(links).size, skipped: null };
  }

  const creator = await d.hireCreator(engagementId);
  if (creator === null) return skip("no_such_engagement");
  const stored = await usableConnection(creator, "tiktok", d);
  if (!stored.ok) return skip(stored.reason);
  // A creator can decline the video list and still connect.
  if (!stored.connection.scopes.includes("video.list")) {
    return skip("missing_scope");
  }

  let token = await connectedAccessToken(creator, "tiktok", now, d);
  if (!token.ok) return skip(token.reason);
  let own = await ownVideos(d, token.accessToken, ids);
  if (own === "refused") {
    // The token may have been replaced or withdrawn: refresh once and retry.
    token = await connectedAccessToken(creator, "tiktok", now, d, {
      rejectedToken: token.accessToken,
    });
    if (!token.ok) return skip(token.reason);
    own = await ownVideos(d, token.accessToken, ids);
  }
  if (own === "refused") {
    console.error("tiktok post read failed: query", own);
    return skip("unavailable");
  }
  if (own === "unavailable") return skip(own);

  const { matched, unmatched } = matchPosts(links, own);
  // One miss for each video not returned, by its first link.
  const missed = new Map<string, string>();
  for (const url of unmatched) {
    const id = tiktokVideoId(url);
    if (id !== null && !missed.has(id)) missed.set(id, url);
  }
  // Never empty: every video asked about was either matched or missed.
  const written = await d.recordPostSnapshots(engagementId, [
    ...matched.map(({ url, video }) => ({
      platform: "tiktok" as const,
      post_id: video.id,
      url,
      views: video.views,
      likes: video.likes,
      comments: video.comments,
      shares: video.shares,
    })),
    ...Array.from(missed, ([post_id, url]) => ({
      platform: "tiktok" as const,
      post_id,
      url,
      found: false as const,
    })),
  ]);
  if (!written.ok) {
    // Both can change while TikTok is answering.
    if (written.reason === "no_connection") return skip("not_connected");
    if (written.reason === "engagement_locked") {
      return skip("engagement_locked");
    }
    throw new Error(`record post snapshots refused (${written.reason})`);
  }
  return { read: matched.length, unmatched: unmatched.length, skipped: null };
}

const errorName = (error: unknown) =>
  error instanceof Error ? error.name : "NonError";

/**
 * The videos Google returned, or why not: `refused` when it took nothing from
 * this token, `quota` when the day's quota is spent, `unavailable` for any
 * other failure. A failed call never gives a list, so it can never become a
 * miss.
 */
type YoutubeAnswer = YoutubeVideo[] | "refused" | "quota" | "unavailable";

async function askYoutube(
  deps: Pick<HirePostsDeps, "fetchVideos">,
  accessToken: string,
  ids: string[],
): Promise<YoutubeAnswer> {
  try {
    // Without fileDetails: these links may be another channel's videos.
    return await deps.fetchVideos(accessToken, ids);
  } catch (error) {
    if (!(error instanceof YoutubeError)) throw error;
    if (error.code === "refused" || error.code === "quota") return error.code;
    console.error("youtube post read failed: query", error.code);
    return "unavailable";
  }
}

/** Reads the figures of the YouTube posts submitted on one hire. */
export async function readYoutubePosts(
  engagementId: string,
  now: Date,
  deps?: HirePostsDeps,
): Promise<HirePostsResult> {
  const d = deps ?? (await realDeps());
  if (!d.configured("youtube")) return skip("not_configured");

  const videoLinks = (await d.hireLinks(engagementId)).filter(
    (url) => youtubeVideoId(url) !== null,
  );
  const ids = [
    ...new Set(videoLinks.flatMap((url) => youtubeVideoId(url) ?? [])),
  ];
  // Nothing to ask Google about, so no token is opened or refreshed.
  if (ids.length === 0) return { read: 0, unmatched: 0, skipped: null };

  const creator = await d.hireCreator(engagementId);
  if (creator === null) return skip("no_such_engagement");
  let token = await connectedAccessToken(creator, "youtube", now, d);
  if (!token.ok) return skip(token.reason);

  let answer = await askYoutube(d, token.accessToken, ids);
  if (answer === "refused") {
    // The token may have been replaced or withdrawn: refresh once and retry.
    token = await connectedAccessToken(creator, "youtube", now, d, {
      rejectedToken: token.accessToken,
    });
    if (!token.ok) return skip(token.reason);
    answer = await askYoutube(d, token.accessToken, ids);
  }
  if (answer === "refused") {
    console.error("youtube post read failed: query", answer);
    return skip("unavailable");
  }
  if (answer === "quota") return skip("quota");
  if (answer === "unavailable") return skip("unavailable");

  const { found, missed, unmatched } = matchYoutubePosts(
    videoLinks,
    answer,
    token.connection.externalId,
  );
  // Every video is found, missed or on another channel; the last needs no row.
  const rows = [...found, ...missed];
  if (rows.length > 0) {
    const written = await d.recordPostSnapshots(engagementId, rows);
    if (!written.ok) {
      // Both can change while Google is answering.
      if (written.reason === "no_connection") return skip("not_connected");
      if (written.reason === "engagement_locked") {
        return skip("engagement_locked");
      }
      throw new Error(`record post snapshots refused (${written.reason})`);
    }
  }
  return {
    read: found.length,
    unmatched: unmatched.length + missed.length,
    skipped: null,
  };
}

/**
 * The creator's media and the insights of the posts the links name, or why not:
 * `refused` when Instagram took nothing from this token, `quota` when it is
 * limiting requests, `missing_scope` when it won't give insights to this
 * connection, `unavailable` for any other failure. A failed call never gives a
 * list, so it can never become a miss.
 */
type InstagramAnswer =
  | {
      media: InstagramMedia[];
      // Everything the account has, judged by listMedia on what Graph returned.
      complete: boolean;
      insights: Map<string, InstagramInsights | null>;
    }
  | "refused"
  | "quota"
  | "missing_scope"
  | "unavailable";

async function askInstagram(
  deps: Pick<HirePostsDeps, "listMedia" | "fetchInsights">,
  accessToken: string,
  links: string[],
): Promise<InstagramAnswer> {
  try {
    const { media, complete } = await deps.listMedia(accessToken, {
      limit: INSTAGRAM_MEDIA_LIMIT,
    });
    // Insights are one call per post, so only the posts the links name.
    const named = mediaNamedBy(links, media).map((item) => item.id);
    const insights =
      named.length > 0
        ? await deps.fetchInsights(accessToken, named)
        : new Map<string, InstagramInsights | null>();
    return { media, complete, insights };
  } catch (error) {
    if (!(error instanceof InstagramError)) throw error;
    switch (error.code) {
      case "refused":
        return "refused";
      case "quota":
      case "rate_limited":
        return "quota";
      case "permission":
        return "missing_scope";
      default:
        console.error("instagram post read failed: query", error.code);
        return "unavailable";
    }
  }
}

/** Reads the figures of the Instagram posts submitted on one hire. */
export async function readInstagramPosts(
  engagementId: string,
  now: Date,
  deps?: HirePostsDeps,
): Promise<HirePostsResult> {
  const d = deps ?? (await realDeps());
  if (!d.configured("instagram")) return skip("not_configured");

  const postLinks = (await d.hireLinks(engagementId)).filter(isInstagramLink);
  // Nothing to look for, so no token is opened or refreshed.
  if (postLinks.length === 0) return { read: 0, unmatched: 0, skipped: null };

  const creator = await d.hireCreator(engagementId);
  if (creator === null) return skip("no_such_engagement");
  const stored = await usableConnection(creator, "instagram", d);
  if (!stored.ok) return skip(stored.reason);
  // A creator can withdraw the insights permission after connecting.
  if (!stored.connection.scopes.includes(INSTAGRAM_INSIGHTS_SCOPE)) {
    return skip("missing_scope");
  }

  let token = await connectedAccessToken(creator, "instagram", now, d);
  if (!token.ok) return skip(token.reason);

  let answer = await askInstagram(d, token.accessToken, postLinks);
  if (answer === "refused") {
    // The token may have been replaced or withdrawn: refresh once and retry.
    token = await connectedAccessToken(creator, "instagram", now, d, {
      rejectedToken: token.accessToken,
    });
    if (!token.ok) return skip(token.reason);
    answer = await askInstagram(d, token.accessToken, postLinks);
  }
  if (answer === "refused") {
    console.error("instagram post read failed: query", answer);
    return skip("unavailable");
  }
  if (answer === "quota") return skip("quota");
  if (answer === "missing_scope") return skip("missing_scope");
  if (answer === "unavailable") return skip("unavailable");

  const { found, missed, unmatched } = matchInstagramPosts(
    postLinks,
    answer.media,
    answer.insights,
    answer.complete,
  );
  const rows = [...found, ...missed];
  if (rows.length > 0) {
    const written = await d.recordPostSnapshots(engagementId, rows);
    if (!written.ok) {
      // Both can change while Instagram is answering.
      if (written.reason === "no_connection") return skip("not_connected");
      if (written.reason === "engagement_locked") {
        return skip("engagement_locked");
      }
      throw new Error(`record post snapshots refused (${written.reason})`);
    }
  }
  return {
    read: found.length,
    unmatched: unmatched.length + missed.length,
    skipped: null,
  };
}

/** What reading one hire did on each platform. */
export type HireReadResult = {
  tiktok: HirePostsResult;
  youtube: HirePostsResult;
  instagram: HirePostsResult;
};

/**
 * Reads a hire's TikTok, YouTube and Instagram links, each only where the
 * creator has connected that account. A platform that throws is logged by its
 * kind and counts as unavailable; the others are read all the same.
 * `skipYoutube` and `skipInstagram` are for the daily job once Google's quota or
 * Instagram's rate limit is spent.
 */
export async function readHirePosts(
  engagementId: string,
  now: Date,
  deps?: HirePostsDeps,
  options: { skipYoutube?: boolean; skipInstagram?: boolean } = {},
): Promise<HireReadResult> {
  const d = deps ?? (await realDeps());
  const attempt = async (
    platform: SocialPlatform,
    read: () => Promise<HirePostsResult>,
  ): Promise<HirePostsResult> => {
    try {
      return await read();
    } catch (error) {
      console.error(`${platform} post read failed: read`, errorName(error));
      return skip("unavailable");
    }
  };
  const tiktok = await attempt("tiktok", () =>
    readTiktokPosts(engagementId, now, d),
  );
  const youtube = options.skipYoutube
    ? skip("quota")
    : await attempt("youtube", () => readYoutubePosts(engagementId, now, d));
  const instagram = options.skipInstagram
    ? skip("quota")
    : await attempt("instagram", () =>
        readInstagramPosts(engagementId, now, d),
      );
  return { tiktok, youtube, instagram };
}

/**
 * For after a creator sends in links: a read must never fail what they did.
 * `findHire` runs inside the same guard.
 */
export async function readHirePostsQuietly(
  findHire: () => string | null | Promise<string | null>,
  now: Date,
  deps?: HirePostsDeps,
): Promise<void> {
  try {
    const engagementId = await findHire();
    if (engagementId !== null) await readHirePosts(engagementId, now, deps);
  } catch (error) {
    console.error("post read failed: after", errorName(error));
  }
}

export type SocialReadsDeps = {
  configured: (platform: SocialPlatform) => boolean;
  dueHires: () => Promise<string[]>;
  readHirePosts: (
    engagementId: string,
    now: Date,
    options: { skipYoutube: boolean; skipInstagram: boolean },
  ) => Promise<HireReadResult>;
};

async function realReadsDeps(): Promise<SocialReadsDeps> {
  const posts = await import("./db/social-posts.ts");
  return {
    configured: (platform) => connectConfigured(process.env, platform),
    dueHires: posts.hiresDueForPostReads,
    readHirePosts: (engagementId, now, options) =>
      readHirePosts(engagementId, now, undefined, options),
  };
}

type PlatformCounts = { hires: number; failed: number };

/**
 * The daily job: one hire at a time, and one failing never stops the rest.
 * Per platform, `hires` counts those read. A hire that couldn't be read
 * ("unavailable": the platform didn't answer, or a stored token can't be
 * opened) is `failed`, so the job never reports success for it; `failed` is the
 * total, a hire the job itself choked on included. Any other skip is in neither
 * count. A spent YouTube quota stops YouTube for the rest of the run
 * (`youtubeQuotaStopped`) and a spent Instagram rate limit stops Instagram the
 * same way (`instagramQuotaStopped`); the other platforms carry on.
 */
export async function runSocialReads(
  now: Date,
  deps?: SocialReadsDeps,
): Promise<{
  tiktok: PlatformCounts;
  youtube: PlatformCounts;
  instagram: PlatformCounts;
  failed: number;
  youtubeQuotaStopped: boolean;
  instagramQuotaStopped: boolean;
}> {
  const d = deps ?? (await realReadsDeps());
  const result = {
    tiktok: { hires: 0, failed: 0 },
    youtube: { hires: 0, failed: 0 },
    instagram: { hires: 0, failed: 0 },
    failed: 0,
    youtubeQuotaStopped: false,
    instagramQuotaStopped: false,
  };
  if (
    !d.configured("tiktok") &&
    !d.configured("youtube") &&
    !d.configured("instagram")
  ) {
    return result;
  }
  for (const engagementId of await d.dueHires()) {
    try {
      const read = await d.readHirePosts(engagementId, now, {
        skipYoutube: result.youtubeQuotaStopped,
        skipInstagram: result.instagramQuotaStopped,
      });
      for (const platform of ["tiktok", "youtube", "instagram"] as const) {
        const { skipped } = read[platform];
        if (skipped === null) result[platform].hires += 1;
        // Already logged, with its step, where the read gave up.
        else if (skipped === "unavailable") {
          result[platform].failed += 1;
          result.failed += 1;
        }
      }
      if (read.youtube.skipped === "quota") result.youtubeQuotaStopped = true;
      if (read.instagram.skipped === "quota") {
        result.instagramQuotaStopped = true;
      }
    } catch (error) {
      result.failed += 1;
      console.error("post read failed: job", errorName(error));
    }
  }
  return result;
}
