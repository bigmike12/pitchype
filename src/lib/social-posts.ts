// Which of a hire's submitted links are the creator's own TikTok videos, and
// reading their figures (design:
// docs/superpowers/specs/2026-12-11-social-connect-design.md §5.4).
//
// Invariants:
//   - A figure is written only for a video TikTok returned to the creator's own
//     token. record_post_snapshots() also checks that the link is on the hire,
//     the hire is still running and the creator is still connected.
//   - A read TikTok didn't finish writes nothing.
//   - A video a finished read didn't return is sent as not found, so a post that
//     was deleted or made private stops counting.
//   - A post read never touches last_read_at: that is the daily limit on
//     audience reads.
//   - Nothing here touches money, an engagement or a notification.
//
// Logs carry a step and a code or error name, never a token or anything TikTok
// sent. The database and TikTok come in through `deps`, so node tests pass
// fakes.

import type { Result } from "./db/refusal.ts";
import { connectConfigured } from "./social-connect.ts";
import { tiktokVideoId } from "./social-links.ts";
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
  platform: "tiktok" | "youtube";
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

export type PostReadSkip =
  | "not_configured"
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
  configured: () => boolean;
  hireLinks: (engagementId: string) => Promise<string[]>;
  hireCreator: (engagementId: string) => Promise<string | null>;
  queryVideos: typeof queryVideos;
  fetchAccount: typeof fetchAccount;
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
    configured: () => connectConfigured(process.env, "tiktok"),
    hireLinks: posts.hireLinks,
    hireCreator: posts.hireCreator,
    readStoredConnection: social.readStoredConnection,
    refresh: providerRefresh,
    saveRefreshedTokens: social.saveRefreshedTokens,
    markNeedsReconnect: social.markNeedsReconnect,
    queryVideos,
    fetchAccount,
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
export async function readHirePosts(
  engagementId: string,
  now: Date,
  deps?: HirePostsDeps,
): Promise<HirePostsResult> {
  const d = deps ?? (await realDeps());
  if (!d.configured()) return skip("not_configured");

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
    console.error("tiktok post read failed: after", errorName(error));
  }
}

export type SocialReadsDeps = {
  configured: () => boolean;
  dueHires: () => Promise<string[]>;
  readHirePosts: (engagementId: string, now: Date) => Promise<HirePostsResult>;
};

async function realReadsDeps(): Promise<SocialReadsDeps> {
  const posts = await import("./db/social-posts.ts");
  return {
    configured: () => connectConfigured(process.env, "tiktok"),
    dueHires: posts.hiresDueForPostReads,
    readHirePosts,
  };
}

/**
 * The daily job: one hire at a time, and one failing never stops the rest.
 * `hires` counts those read. A hire that couldn't be read ("unavailable": TikTok
 * didn't answer, or a stored token can't be opened) is `failed`, so the job
 * never reports success for it. Any other skip is in neither count.
 */
export async function runSocialReads(
  now: Date,
  deps?: SocialReadsDeps,
): Promise<{ hires: number; failed: number }> {
  const d = deps ?? (await realReadsDeps());
  const result = { hires: 0, failed: 0 };
  if (!d.configured()) return result;
  for (const engagementId of await d.dueHires()) {
    try {
      const { skipped } = await d.readHirePosts(engagementId, now);
      if (skipped === null) result.hires += 1;
      // Already logged, with its step, where the read gave up.
      else if (skipped === "unavailable") result.failed += 1;
    } catch (error) {
      result.failed += 1;
      console.error("tiktok post read failed: job", errorName(error));
    }
  }
  return result;
}
