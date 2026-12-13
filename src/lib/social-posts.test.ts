// Run with: npm test
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, test } from "node:test";

import type { Result } from "./db/refusal.ts";
import {
  INSTAGRAM_SCOPES,
  InstagramError,
  type InstagramInsights,
  type InstagramMedia,
} from "./instagram.ts";
import { SocialCryptoError } from "./social-crypto.ts";
import {
  matchPosts,
  readHirePosts,
  readTiktokPosts,
  readYoutubePosts,
  matchYoutubePosts,
  matchInstagramPosts,
  readInstagramPosts,
  readHirePostsQuietly,
  runSocialReads,
  type HirePostsDeps,
  type HirePostsResult,
  type HireReadResult,
  type PostSnapshot,
  type SocialReadsDeps,
} from "./social-posts.ts";
import type { StoredConnection } from "./social-rows.ts";
import { TikTokError, type TikTokVideo } from "./tiktok.ts";
import { YoutubeError, type YoutubeVideo } from "./youtube.ts";

const video: TikTokVideo = {
  id: "7300000000000000001",
  createdAt: new Date("2026-12-01T10:00:00Z"),
  views: 1200,
  likes: 80,
  comments: 6,
  shares: 3,
};
const own = new Map([[video.id, video]]);
const link = `https://www.tiktok.com/@ada/video/${video.id}`;

test("a link to one of the creator's own videos is matched", () => {
  assert.deepEqual(matchPosts([link], own), {
    matched: [{ url: link, video }],
    unmatched: [],
  });
});

test("the same ID on another host is not matched", () => {
  const elsewhere = `https://example.com/@ada/video/${video.id}`;
  assert.deepEqual(matchPosts([elsewhere], own), {
    matched: [],
    unmatched: [elsewhere],
  });
});

test("a video that isn't the creator's is unmatched", () => {
  const other = "https://www.tiktok.com/@bola/video/7300000000000000002";
  assert.deepEqual(matchPosts([other], own), {
    matched: [],
    unmatched: [other],
  });
});

test("a short link is unmatched", () => {
  const short = "https://vt.tiktok.com/ZSabc123/";
  assert.deepEqual(matchPosts([short], own), {
    matched: [],
    unmatched: [short],
  });
});

test("a repeated link counts once", () => {
  const short = "https://vt.tiktok.com/ZSabc123/";
  assert.deepEqual(matchPosts([link, short, link, short], own), {
    matched: [{ url: link, video }],
    unmatched: [short],
  });
});

test("two addresses of one video are matched once, by the first", () => {
  const mobile = `https://m.tiktok.com/@ada/video/${video.id}?is_from_webapp=1`;
  assert.deepEqual(matchPosts([mobile, link], own), {
    matched: [{ url: mobile, video }],
    unmatched: [],
  });
});

// Reading a hire's posts ----------------------------------------------------------

const NOW = new Date("2026-12-11T12:00:00Z");
const ACCESS = "access-secret";

const realConsoleError = console.error;
let logged: string[] = [];

beforeEach(() => {
  logged = [];
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };
});

afterEach(() => {
  console.error = realConsoleError;
});

const idOf = (n: number) => `73000000000000${String(n).padStart(5, "0")}`;
const linkOf = (n: number) => `https://www.tiktok.com/@ada/video/${idOf(n)}`;
const videoOf = (id: string): TikTokVideo => ({ ...video, id });
const numbers = (count: number) => Array.from({ length: count }, (_, i) => i);

const connection: StoredConnection = {
  userId: "creator-1",
  platform: "tiktok",
  externalId: "open-1",
  handle: "ada",
  scopes: ["video.list"],
  status: "connected",
  accessToken: ACCESS,
  refreshToken: "refresh-secret",
  accessExpiresAt: new Date(NOW.getTime() + 60 * 60_000),
  refreshExpiresAt: new Date(NOW.getTime() + 30 * 24 * 60 * 60_000),
  lastReadAt: null,
};

type Fake = {
  links?: string[];
  stored?: StoredConnection | null;
  configured?: boolean;
  query?: (ids: string[], accessToken: string) => TikTokVideo[];
  /** The account probe; throws to refuse the token. */
  probe?: (accessToken: string) => void;
  /** What refreshing does; without it, no refresh is expected. */
  refresh?: () => void;
  record?: Result<void>;
};

const NEW_ACCESS = "new-access-secret";

function fake(options: Fake = {}) {
  const calls = {
    links: 0,
    token: 0,
    probes: [] as string[],
    refreshes: 0,
    marked: [] as string[],
    queries: [] as string[][],
    written: [] as { engagementId: string; rows: PostSnapshot[] }[],
  };
  const query = options.query ?? ((ids: string[]) => ids.map(videoOf));
  const deps: HirePostsDeps = {
    configured: () => options.configured ?? true,
    hireLinks: async () => {
      calls.links += 1;
      return options.links ?? [linkOf(1)];
    },
    hireCreator: async () => "creator-1",
    readStoredConnection: async () => {
      calls.token += 1;
      return options.stored === undefined ? connection : options.stored;
    },
    refresh: {
      tiktok: async () => {
        calls.refreshes += 1;
        if (!options.refresh) throw new Error("no refresh expected");
        options.refresh();
        return {
          accessToken: NEW_ACCESS,
          refreshToken: "new-refresh-secret",
          accessExpiresAt: connection.accessExpiresAt,
          refreshExpiresAt: connection.refreshExpiresAt,
          openId: "open-1",
          grantedScopes: connection.scopes,
        };
      },
      youtube: async () => {
        throw new Error("not expected");
      },
      instagram: async () => {
        throw new Error("not expected");
      },
    },
    saveRefreshedTokens: async () => {},
    markNeedsReconnect: async (_userId, _platform, code) => {
      calls.marked.push(code);
    },
    queryVideos: async (accessToken, ids) => {
      calls.queries.push(ids);
      return query(ids, accessToken);
    },
    fetchVideos: async () => {
      throw new Error("not expected");
    },
    listMedia: async () => {
      throw new Error("not expected");
    },
    fetchInsights: async () => {
      throw new Error("not expected");
    },
    fetchAccount: async (accessToken) => {
      calls.probes.push(accessToken);
      options.probe?.(accessToken);
      return { openId: "open-1", handle: null, followerCount: null };
    },
    recordPostSnapshots: async (engagementId, rows) => {
      calls.written.push({ engagementId, rows });
      return options.record ?? { ok: true, value: undefined };
    },
  };
  return { deps, calls };
}

const tiktokError = (code: ConstructorParameters<typeof TikTokError>[1]) =>
  new TikTokError("fixed text", code, 400);

const refuse = (): never => {
  throw tiktokError("refused");
};

/** The row that says TikTok no longer returns a submitted video. */
const missOf = (n: number) => ({
  platform: "tiktok",
  post_id: idOf(n),
  url: linkOf(n),
  found: false,
});

describe("readTiktokPosts", () => {
  it("writes a reading for each of the creator's own videos", async () => {
    const other = "https://youtu.be/abc";
    const { deps, calls } = fake({ links: [linkOf(1), other] });
    assert.deepEqual(await readTiktokPosts("hire-1", NOW, deps), {
      read: 1,
      unmatched: 1,
      skipped: null,
    });
    assert.deepEqual(calls.written, [
      {
        engagementId: "hire-1",
        rows: [
          {
            platform: "tiktok",
            post_id: idOf(1),
            url: linkOf(1),
            views: 1200,
            likes: 80,
            comments: 6,
            shares: 3,
          },
        ],
      },
    ]);
  });

  it("does nothing where TikTok isn't set up", async () => {
    const { deps, calls } = fake({ configured: false });
    assert.deepEqual(await readTiktokPosts("hire-1", NOW, deps), {
      read: 0,
      unmatched: 0,
      skipped: "not_configured",
    });
    assert.deepEqual([calls.links, calls.token, calls.written], [0, 0, []]);
  });

  it("makes no token or TikTok call when no link names a video", async () => {
    const { deps, calls } = fake({
      links: ["https://vt.tiktok.com/ZSabc123/", "https://youtu.be/abc"],
    });
    assert.deepEqual(await readTiktokPosts("hire-1", NOW, deps), {
      read: 0,
      unmatched: 2,
      skipped: null,
    });
    assert.deepEqual([calls.token, calls.queries, calls.written], [0, [], []]);
  });

  it("skips a creator who hasn't connected", async () => {
    const { deps, calls } = fake({ stored: null });
    assert.deepEqual(await readTiktokPosts("hire-1", NOW, deps), {
      read: 0,
      unmatched: 0,
      skipped: "not_connected",
    });
    assert.deepEqual([calls.queries, calls.written], [[], []]);
  });

  it("skips a connection that needs reconnecting", async () => {
    const { deps, calls } = fake({
      stored: { ...connection, status: "needs_reconnect" },
    });
    assert.equal(
      (await readTiktokPosts("hire-1", NOW, deps)).skipped,
      "needs_reconnect",
    );
    assert.deepEqual([calls.queries, calls.written], [[], []]);
  });

  it("asks about each video once, 20 at a time", async () => {
    const mobile = `https://m.tiktok.com/@ada/video/${idOf(0)}`;
    const { deps, calls } = fake({
      links: [...numbers(45).map(linkOf), mobile],
    });
    const result = await readTiktokPosts("hire-1", NOW, deps);
    assert.deepEqual(
      calls.queries.map((ids) => ids.length),
      [20, 20, 5],
    );
    assert.equal(new Set(calls.queries.flat()).size, 45);
    assert.equal(result.read, 45);
    assert.equal(calls.written.length, 1);
    assert.equal(calls.written[0].rows.length, 45);
  });

  it("retries a refused batch one ID at a time", async () => {
    const { deps, calls } = fake({
      links: numbers(3).map(linkOf),
      query: (ids) => {
        if (ids.includes(idOf(1))) throw tiktokError("refused");
        return ids.map(videoOf);
      },
    });
    assert.deepEqual(await readTiktokPosts("hire-1", NOW, deps), {
      read: 2,
      unmatched: 1,
      skipped: null,
    });
    assert.deepEqual(
      calls.queries.map((ids) => ids.length),
      [3, 1, 1, 1],
    );
    assert.deepEqual(
      calls.written[0].rows
        .filter((row) => "views" in row)
        .map((row) => row.url),
      [linkOf(0), linkOf(2)],
    );
    assert.deepEqual(
      calls.written[0].rows.filter((row) => !("views" in row)),
      [missOf(1)],
    );
  });

  it("leaves refused IDs unmatched when the token still works", async () => {
    const { deps, calls } = fake({
      links: numbers(2).map(linkOf),
      query: refuse,
    });
    assert.deepEqual(await readTiktokPosts("hire-1", NOW, deps), {
      read: 0,
      unmatched: 2,
      skipped: null,
    });
    assert.deepEqual(calls.probes, [ACCESS]);
    assert.equal(calls.refreshes, 0);
    assert.deepEqual(
      calls.written.map((write) => write.rows),
      [[missOf(0), missOf(1)]],
    );
  });

  // A token TikTok has stopped taking before its expiry.
  const dead = (ids: string[], accessToken: string) => {
    if (accessToken === ACCESS) throw tiktokError("refused");
    return ids.map(videoOf);
  };
  const deadProbe = (accessToken: string) => {
    if (accessToken === ACCESS) throw tiktokError("refused");
  };

  it("refreshes a refused token once and reads again", async () => {
    const { deps, calls } = fake({
      query: dead,
      probe: deadProbe,
      refresh: () => {},
    });
    assert.deepEqual(await readTiktokPosts("hire-1", NOW, deps), {
      read: 1,
      unmatched: 0,
      skipped: null,
    });
    assert.equal(calls.refreshes, 1);
    assert.equal(calls.written.length, 1);
  });

  it("leaves refused IDs unmatched under the refreshed token too", async () => {
    const { deps, calls } = fake({
      query: refuse,
      probe: deadProbe,
      refresh: () => {},
    });
    assert.deepEqual(await readTiktokPosts("hire-1", NOW, deps), {
      read: 0,
      unmatched: 1,
      skipped: null,
    });
    assert.deepEqual(calls.probes, [ACCESS, NEW_ACCESS]);
    assert.equal(calls.refreshes, 1);
    assert.deepEqual(
      calls.written.map((write) => write.rows),
      [[missOf(1)]],
    );
  });

  it("skips as needs_reconnect when the refresh is refused", async () => {
    const { deps, calls } = fake({
      query: refuse,
      probe: refuse,
      refresh: refuse,
    });
    assert.equal(
      (await readTiktokPosts("hire-1", NOW, deps)).skipped,
      "needs_reconnect",
    );
    assert.deepEqual(calls.marked, ["refresh_refused"]);
    assert.deepEqual(calls.written, []);
  });

  it("is unavailable when TikTok can't refresh the token", async () => {
    const { deps, calls } = fake({
      query: refuse,
      probe: refuse,
      refresh: () => {
        throw tiktokError("unavailable");
      },
    });
    assert.equal(
      (await readTiktokPosts("hire-1", NOW, deps)).skipped,
      "unavailable",
    );
    assert.deepEqual([calls.marked, calls.written], [[], []]);
  });

  it("gives up after one refresh", async () => {
    const { deps, calls } = fake({
      query: refuse,
      probe: refuse,
      refresh: () => {},
    });
    assert.equal(
      (await readTiktokPosts("hire-1", NOW, deps)).skipped,
      "unavailable",
    );
    assert.equal(calls.refreshes, 1);
    assert.deepEqual(calls.written, []);
    assert.ok(!logged.join(" ").includes("secret"));
  });

  for (const code of ["rate_limited", "unavailable", "unknown"] as const) {
    it(`writes nothing when the probe is ${code}`, async () => {
      const { deps, calls } = fake({
        query: refuse,
        probe: () => {
          throw tiktokError(code);
        },
      });
      assert.equal(
        (await readTiktokPosts("hire-1", NOW, deps)).skipped,
        "unavailable",
      );
      assert.deepEqual([calls.refreshes, calls.written], [0, []]);
      assert.ok(logged.some((line) => line.includes(code)));
    });

    it(`writes nothing when the retry is ${code}`, async () => {
      const { deps, calls } = fake({
        query: (_ids, accessToken) => {
          throw tiktokError(accessToken === ACCESS ? "refused" : code);
        },
        probe: deadProbe,
        refresh: () => {},
      });
      assert.equal(
        (await readTiktokPosts("hire-1", NOW, deps)).skipped,
        "unavailable",
      );
      assert.deepEqual(calls.written, []);
    });
  }

  it("skips a connection without video.list before any TikTok call", async () => {
    const { deps, calls } = fake({
      stored: {
        ...connection,
        scopes: ["user.info.profile"],
        accessExpiresAt: NOW,
      },
    });
    assert.deepEqual(await readTiktokPosts("hire-1", NOW, deps), {
      read: 0,
      unmatched: 0,
      skipped: "missing_scope",
    });
    assert.deepEqual(
      [calls.refreshes, calls.queries, calls.written],
      [0, [], []],
    );
  });

  it("keeps the batches that answered when another is all refused", async () => {
    const { deps } = fake({
      links: numbers(21).map(linkOf),
      query: (ids) => {
        if (ids.includes(idOf(20))) throw tiktokError("refused");
        return ids.map(videoOf);
      },
    });
    assert.deepEqual(await readTiktokPosts("hire-1", NOW, deps), {
      read: 20,
      unmatched: 1,
      skipped: null,
    });
  });

  for (const code of ["rate_limited", "unavailable", "unknown"] as const) {
    it(`writes nothing when a later batch is ${code}`, async () => {
      const { deps, calls } = fake({
        links: numbers(21).map(linkOf),
        query: (ids) => {
          if (ids.length === 1) throw tiktokError(code);
          return ids.map(videoOf);
        },
      });
      assert.deepEqual(await readTiktokPosts("hire-1", NOW, deps), {
        read: 0,
        unmatched: 0,
        skipped: "unavailable",
      });
      assert.deepEqual(calls.written, []);
      assert.ok(logged.some((line) => line.includes(code)));
      assert.ok(!logged.join(" ").includes(ACCESS));
    });
  }

  it("writes nothing when a retry is rate limited", async () => {
    const { deps, calls } = fake({
      links: numbers(3).map(linkOf),
      query: (ids) => {
        if (ids.length > 1) throw tiktokError("refused");
        if (ids[0] === idOf(2)) throw tiktokError("rate_limited");
        return ids.map(videoOf);
      },
    });
    assert.equal(
      (await readTiktokPosts("hire-1", NOW, deps)).skipped,
      "unavailable",
    );
    assert.deepEqual(calls.written, []);
  });

  // A video read before and since deleted or made private is left out like this.
  it("sends a video TikTok no longer returns as not found", async () => {
    const { deps, calls } = fake({
      links: numbers(2).map(linkOf),
      query: () => [videoOf(idOf(0))],
    });
    assert.deepEqual(await readTiktokPosts("hire-1", NOW, deps), {
      read: 1,
      unmatched: 1,
      skipped: null,
    });
    assert.equal(calls.written.length, 1);
    assert.deepEqual(calls.written[0].rows[1], missOf(1));
  });

  it("records the misses when nothing at all matched", async () => {
    const { deps, calls } = fake({ query: () => [] });
    assert.deepEqual(await readTiktokPosts("hire-1", NOW, deps), {
      read: 0,
      unmatched: 1,
      skipped: null,
    });
    assert.deepEqual(calls.written, [
      { engagementId: "hire-1", rows: [missOf(1)] },
    ]);
  });

  it("sends one miss for a video named by two addresses", async () => {
    const mobile = `https://m.tiktok.com/@ada/video/${idOf(1)}`;
    const short = "https://vt.tiktok.com/ZSabc123/";
    const { deps, calls } = fake({
      links: [linkOf(1), mobile, short, "https://youtu.be/abc"],
      query: () => [],
    });
    await readTiktokPosts("hire-1", NOW, deps);
    assert.deepEqual(calls.written[0].rows, [missOf(1)]);
  });

  it("sends no miss for a video matched under another address", async () => {
    const mobile = `https://m.tiktok.com/@ada/video/${idOf(1)}`;
    const { deps, calls } = fake({ links: [mobile, linkOf(1)] });
    await readTiktokPosts("hire-1", NOW, deps);
    assert.deepEqual(
      calls.written[0].rows.map((row) => [row.url, "views" in row]),
      [[mobile, true]],
    );
  });

  it("sends no miss when TikTok can't answer", async () => {
    const { deps, calls } = fake({
      query: () => {
        throw tiktokError("unavailable");
      },
    });
    assert.equal(
      (await readTiktokPosts("hire-1", NOW, deps)).skipped,
      "unavailable",
    );
    assert.deepEqual(calls.written, []);
  });

  it("skips when the creator disconnected during the read", async () => {
    const { deps } = fake({ record: { ok: false, reason: "no_connection" } });
    assert.deepEqual(await readTiktokPosts("hire-1", NOW, deps), {
      read: 0,
      unmatched: 0,
      skipped: "not_connected",
    });
  });

  it("skips a hire that has stopped running", async () => {
    const { deps } = fake({
      record: { ok: false, reason: "engagement_locked" },
    });
    assert.equal(
      (await readTiktokPosts("hire-1", NOW, deps)).skipped,
      "engagement_locked",
    );
  });

  it("fails on a refusal it doesn't expect", async () => {
    const { deps } = fake({ record: { ok: false, reason: "not_allowed" } });
    await assert.rejects(readTiktokPosts("hire-1", NOW, deps));
  });
});

describe("readHirePostsQuietly", () => {
  it("logs a failure by its kind and never throws", async () => {
    const { deps } = fake();
    await readHirePostsQuietly(
      () => {
        throw new TypeError(`secret ${ACCESS}`);
      },
      NOW,
      deps,
    );
    assert.deepEqual(logged, ["post read failed: after TypeError"]);
  });

  it("reads nothing when the hire can't be found", async () => {
    const { deps, calls } = fake();
    await readHirePostsQuietly(async () => null, NOW, deps);
    assert.equal(calls.links, 0);
  });

  it("never throws when a platform's read does, and says which", async () => {
    const { deps } = fake();
    deps.hireLinks = async () => {
      throw new TypeError(`secret ${ACCESS}`);
    };
    await readHirePostsQuietly(() => "hire-1", NOW, deps);
    assert.deepEqual(logged, [
      "tiktok post read failed: read TypeError",
      "youtube post read failed: read TypeError",
      "instagram post read failed: read TypeError",
    ]);
  });
});

// YouTube -------------------------------------------------------------------------

const CHANNEL = "UCchannel0000000000000001";
const ytId = (n: number) => `AAAAAAAAA${String(n).padStart(2, "0")}`;
const ytLink = (n: number) => `https://www.youtube.com/watch?v=${ytId(n)}`;
const ytVideo = (
  n: number,
  over: Partial<YoutubeVideo> = {},
): YoutubeVideo => ({
  id: ytId(n),
  channelId: CHANNEL,
  publishedAt: new Date("2026-12-01T10:00:00Z"),
  views: 900,
  likes: 40,
  comments: 5,
  durationSeconds: 300,
  widthPixels: null,
  heightPixels: null,
  privacy: "public",
  ...over,
});
const ytFound = (n: number, url = ytLink(n)) => ({
  platform: "youtube",
  post_id: ytId(n),
  url,
  views: 900,
  likes: 40,
  comments: 5,
});
const ytMiss = (n: number, url = ytLink(n)) => ({
  platform: "youtube",
  post_id: ytId(n),
  url,
  found: false,
});

describe("matchYoutubePosts", () => {
  it("counts a video of the connected channel, without a share count", () => {
    assert.deepEqual(matchYoutubePosts([ytLink(1)], [ytVideo(1)], CHANNEL), {
      found: [ytFound(1)],
      missed: [],
      unmatched: [],
    });
  });

  it("makes one post of one video linked three ways, by the first link", () => {
    const short = `https://youtu.be/${ytId(1)}`;
    const shorts = `https://www.youtube.com/shorts/${ytId(1)}`;
    assert.deepEqual(
      matchYoutubePosts([short, ytLink(1), shorts], [ytVideo(1)], CHANNEL),
      { found: [ytFound(1, short)], missed: [], unmatched: [] },
    );
    assert.deepEqual(
      matchYoutubePosts([short, ytLink(1)], [], CHANNEL).missed,
      [ytMiss(1, short)],
    );
  });

  it("does not count a video on another channel, and does not miss it", () => {
    assert.deepEqual(
      matchYoutubePosts(
        [ytLink(1)],
        [ytVideo(1, { channelId: "UCsomeoneelse" })],
        CHANNEL,
      ),
      { found: [], missed: [], unmatched: [ytLink(1)] },
    );
  });

  it("misses the channel's own video that has been made private", () => {
    // Google still returns a private video to its owner.
    assert.deepEqual(
      matchYoutubePosts(
        [ytLink(1)],
        [ytVideo(1, { privacy: "private" })],
        CHANNEL,
      ),
      { found: [], missed: [ytMiss(1)], unmatched: [] },
    );
  });

  it("still counts an unlisted video, and leaves another channel's private one unmatched", () => {
    assert.deepEqual(
      matchYoutubePosts(
        [ytLink(1), ytLink(2)],
        [
          ytVideo(1, { privacy: "unlisted" }),
          ytVideo(2, { channelId: "UCsomeoneelse", privacy: "private" }),
        ],
        CHANNEL,
      ),
      { found: [ytFound(1)], missed: [], unmatched: [ytLink(2)] },
    );
  });

  it("misses a linked video Google did not return", () => {
    assert.deepEqual(
      matchYoutubePosts([ytLink(1), ytLink(2)], [ytVideo(1)], CHANNEL),
      { found: [ytFound(1)], missed: [ytMiss(2)], unmatched: [] },
    );
  });

  it("stores a hidden like or comment count as null, never zero", () => {
    const [row] = matchYoutubePosts(
      [ytLink(1)],
      [ytVideo(1, { likes: null, comments: null })],
      CHANNEL,
    ).found;
    assert.deepEqual(row, { ...ytFound(1), likes: null, comments: null });
  });

  it("leaves a link that isn't a video unmatched", () => {
    const channel = "https://www.youtube.com/@ada";
    const playlist = "https://www.youtube.com/playlist?list=PLabcdefghijk";
    assert.deepEqual(
      matchYoutubePosts([channel, ytLink(1), playlist], [ytVideo(1)], CHANNEL),
      { found: [ytFound(1)], missed: [], unmatched: [channel, playlist] },
    );
  });
});

const ytConnection: StoredConnection = {
  ...connection,
  platform: "youtube",
  externalId: CHANNEL,
  handle: "ada",
  scopes: [],
};

type YoutubeFake = {
  links?: string[];
  stored?: StoredConnection | null;
  configured?: boolean;
  fetch?: (ids: string[], accessToken: string) => YoutubeVideo[];
  refresh?: () => void;
  record?: Result<void>;
  /** A TikTok video the TikTok side returns, so both can be read together. */
  tiktokQuery?: (ids: string[]) => TikTokVideo[];
};

function youtubeFake(options: YoutubeFake = {}) {
  const { deps, calls } = fake({
    links: options.links ?? [ytLink(1)],
    configured: options.configured,
    record: options.record,
    query: options.tiktokQuery,
    stored: null,
  });
  const youtubeCalls = {
    fetches: [] as string[][],
    tokens: [] as string[],
    refreshes: 0,
    marked: [] as string[],
  };
  deps.readStoredConnection = async (_userId, platform) => {
    if (platform === "tiktok") return connection;
    return options.stored === undefined ? ytConnection : options.stored;
  };
  deps.refresh.youtube = async () => {
    youtubeCalls.refreshes += 1;
    if (!options.refresh) throw new Error("no refresh expected");
    options.refresh();
    return {
      accessToken: NEW_ACCESS,
      refreshToken: "new-refresh-secret",
      accessExpiresAt: ytConnection.accessExpiresAt,
      refreshExpiresAt: ytConnection.refreshExpiresAt,
      grantedScopes: [],
    };
  };
  deps.markNeedsReconnect = async (_userId, platform, code) => {
    youtubeCalls.marked.push(`${platform}:${code}`);
  };
  deps.fetchVideos = async (accessToken, ids, opts) => {
    assert.equal(opts, undefined, "other channels' videos: no fileDetails");
    youtubeCalls.fetches.push(ids);
    youtubeCalls.tokens.push(accessToken);
    return (options.fetch ?? ((got) => got.map((_, i) => ytVideo(i + 1))))(
      ids,
      accessToken,
    );
  };
  return { deps, calls, youtubeCalls };
}

const youtubeError = (code: ConstructorParameters<typeof YoutubeError>[1]) =>
  new YoutubeError("fixed text", code, 400);

describe("readYoutubePosts", () => {
  it("writes a reading for each of the creator's own videos", async () => {
    const { deps, calls } = youtubeFake({
      links: [ytLink(1), "https://www.youtube.com/@ada", linkOf(1)],
      fetch: () => [ytVideo(1)],
    });
    assert.deepEqual(await readYoutubePosts("hire-1", NOW, deps), {
      read: 1,
      unmatched: 0,
      skipped: null,
    });
    assert.deepEqual(calls.written, [
      { engagementId: "hire-1", rows: [ytFound(1)] },
    ]);
  });

  it("asks once for a video linked more than one way", async () => {
    const { deps, calls, youtubeCalls } = youtubeFake({
      links: [ytLink(1), `https://youtu.be/${ytId(1)}`],
      fetch: () => [ytVideo(1)],
    });
    assert.equal((await readYoutubePosts("hire-1", NOW, deps)).read, 1);
    assert.deepEqual(youtubeCalls.fetches, [[ytId(1)]]);
    assert.equal(calls.written[0].rows.length, 1);
  });

  it("does nothing where YouTube isn't set up", async () => {
    const { deps, calls } = youtubeFake({ configured: false });
    assert.equal(
      (await readYoutubePosts("hire-1", NOW, deps)).skipped,
      "not_configured",
    );
    assert.deepEqual([calls.links, calls.written], [0, []]);
  });

  it("makes no token or Google call when no link names a video", async () => {
    const { deps, calls, youtubeCalls } = youtubeFake({
      links: ["https://www.youtube.com/@ada", linkOf(1)],
    });
    assert.deepEqual(await readYoutubePosts("hire-1", NOW, deps), {
      read: 0,
      unmatched: 0,
      skipped: null,
    });
    assert.deepEqual(
      [calls.token, youtubeCalls.fetches, calls.written],
      [0, [], []],
    );
  });

  it("skips a creator with no YouTube connection", async () => {
    const { deps, calls, youtubeCalls } = youtubeFake({ stored: null });
    assert.equal(
      (await readYoutubePosts("hire-1", NOW, deps)).skipped,
      "not_connected",
    );
    assert.deepEqual([youtubeCalls.fetches, calls.written], [[], []]);
  });

  it("skips a connection that needs reconnecting", async () => {
    const { deps, calls } = youtubeFake({
      stored: { ...ytConnection, status: "needs_reconnect" },
    });
    assert.equal(
      (await readYoutubePosts("hire-1", NOW, deps)).skipped,
      "needs_reconnect",
    );
    assert.deepEqual(calls.written, []);
  });

  it("does not count a video on another channel, nor miss it", async () => {
    const { deps, calls } = youtubeFake({
      links: [ytLink(1), ytLink(2)],
      fetch: () => [ytVideo(1, { channelId: "UCsomeoneelse" }), ytVideo(2)],
    });
    assert.deepEqual(await readYoutubePosts("hire-1", NOW, deps), {
      read: 1,
      unmatched: 1,
      skipped: null,
    });
    assert.deepEqual(calls.written[0].rows, [ytFound(2)]);
  });

  it("writes nothing when every video is another channel's", async () => {
    const { deps, calls } = youtubeFake({
      fetch: () => [ytVideo(1, { channelId: "UCsomeoneelse" })],
    });
    assert.deepEqual(await readYoutubePosts("hire-1", NOW, deps), {
      read: 0,
      unmatched: 1,
      skipped: null,
    });
    assert.deepEqual(calls.written, []);
  });

  it("sends a video Google no longer returns as not found", async () => {
    const { deps, calls } = youtubeFake({
      links: [ytLink(1), ytLink(2)],
      fetch: () => [ytVideo(1)],
    });
    await readYoutubePosts("hire-1", NOW, deps);
    assert.deepEqual(calls.written[0].rows, [ytFound(1), ytMiss(2)]);
  });

  it("writes hidden counts as null", async () => {
    const { deps, calls } = youtubeFake({
      fetch: () => [ytVideo(1, { likes: null, comments: null })],
    });
    await readYoutubePosts("hire-1", NOW, deps);
    assert.deepEqual(calls.written[0].rows, [
      { ...ytFound(1), likes: null, comments: null },
    ]);
  });

  it("refreshes a refused token once and reads again", async () => {
    const { deps, calls, youtubeCalls } = youtubeFake({
      refresh: () => {},
      fetch: (ids, accessToken) => {
        if (accessToken === ACCESS) throw youtubeError("refused");
        return ids.map((_, i) => ytVideo(i + 1));
      },
    });
    assert.equal((await readYoutubePosts("hire-1", NOW, deps)).read, 1);
    assert.deepEqual(youtubeCalls.tokens, [ACCESS, NEW_ACCESS]);
    assert.equal(youtubeCalls.refreshes, 1);
    assert.equal(calls.written.length, 1);
  });

  it("gives up quietly after one refresh, writing nothing", async () => {
    const { deps, calls, youtubeCalls } = youtubeFake({
      refresh: () => {},
      fetch: () => {
        throw youtubeError("refused");
      },
    });
    assert.equal(
      (await readYoutubePosts("hire-1", NOW, deps)).skipped,
      "unavailable",
    );
    assert.equal(youtubeCalls.refreshes, 1);
    assert.deepEqual([calls.written, youtubeCalls.marked], [[], []]);
    assert.ok(!logged.join(" ").includes("secret"));
  });

  it("asks the creator to reconnect only when the refresh is refused", async () => {
    const { deps, calls, youtubeCalls } = youtubeFake({
      refresh: () => {
        throw youtubeError("refused");
      },
      fetch: () => {
        throw youtubeError("refused");
      },
    });
    assert.equal(
      (await readYoutubePosts("hire-1", NOW, deps)).skipped,
      "needs_reconnect",
    );
    assert.deepEqual(youtubeCalls.marked, ["youtube:refresh_refused"]);
    assert.deepEqual(calls.written, []);
  });

  for (const code of ["rate_limited", "unavailable", "unknown"] as const) {
    it(`writes no miss and marks nothing when Google is ${code}`, async () => {
      const { deps, calls, youtubeCalls } = youtubeFake({
        links: [ytLink(1), ytLink(2)],
        fetch: () => {
          throw youtubeError(code);
        },
      });
      assert.equal(
        (await readYoutubePosts("hire-1", NOW, deps)).skipped,
        "unavailable",
      );
      assert.deepEqual([calls.written, youtubeCalls.marked], [[], []]);
      assert.ok(logged.some((line) => line.includes(code)));
    });
  }

  it("stops on quota: nothing written, nothing marked, no refresh", async () => {
    const { deps, calls, youtubeCalls } = youtubeFake({
      fetch: () => {
        throw youtubeError("quota");
      },
    });
    assert.equal(
      (await readYoutubePosts("hire-1", NOW, deps)).skipped,
      "quota",
    );
    assert.deepEqual([calls.written, youtubeCalls.marked], [[], []]);
    assert.equal(youtubeCalls.refreshes, 0);
  });

  it("skips when the creator disconnected or the hire stopped during the read", async () => {
    for (const [reason, skipped] of [
      ["no_connection", "not_connected"],
      ["engagement_locked", "engagement_locked"],
    ] as const) {
      const { deps } = youtubeFake({
        record: { ok: false, reason },
        fetch: () => [ytVideo(1)],
      });
      assert.equal(
        (await readYoutubePosts("hire-1", NOW, deps)).skipped,
        skipped,
      );
    }
  });

  it("fails on a refusal it doesn't expect", async () => {
    const { deps } = youtubeFake({
      record: { ok: false, reason: "not_allowed" },
      fetch: () => [ytVideo(1)],
    });
    await assert.rejects(readYoutubePosts("hire-1", NOW, deps));
  });
});

describe("readHirePosts", () => {
  it("reads TikTok and YouTube links on one hire, each on its own account", async () => {
    const { deps, calls } = youtubeFake({
      links: [linkOf(1), ytLink(1)],
      fetch: () => [ytVideo(1)],
    });
    const result = await readHirePosts("hire-1", NOW, deps);
    assert.deepEqual([result.tiktok.read, result.youtube.read], [1, 1]);
    assert.deepEqual(
      calls.written.map((w) => w.rows.map((r) => r.platform)),
      [["tiktok"], ["youtube"]],
    );
  });

  it("with no YouTube connection skips YouTube links and still reads TikTok", async () => {
    const { deps, calls } = youtubeFake({
      links: [linkOf(1), ytLink(1)],
      stored: null,
    });
    const result = await readHirePosts("hire-1", NOW, deps);
    assert.deepEqual(
      [result.tiktok.skipped, result.tiktok.read, result.youtube.skipped],
      [null, 1, "not_connected"],
    );
    assert.deepEqual(
      calls.written.map((w) => w.rows.map((r) => r.platform)),
      [["tiktok"]],
    );
  });

  it("a YouTube failure never stops or erases the TikTok read", async () => {
    const { deps, calls } = youtubeFake({
      links: [linkOf(1), ytLink(1)],
      fetch: () => {
        throw new TypeError(`secret ${ACCESS}`);
      },
    });
    const result = await readHirePosts("hire-1", NOW, deps);
    assert.deepEqual(
      [result.tiktok.read, result.youtube.skipped],
      [1, "unavailable"],
    );
    assert.equal(calls.written.length, 1);
    assert.deepEqual(logged, ["youtube post read failed: read TypeError"]);
  });

  it("a TikTok failure never stops the YouTube read", async () => {
    const { deps, calls } = youtubeFake({
      links: [linkOf(1), ytLink(1)],
      fetch: () => [ytVideo(1)],
      record: undefined,
    });
    const record = deps.recordPostSnapshots;
    deps.recordPostSnapshots = async (id, rows) => {
      if (rows[0].platform === "tiktok") {
        return { ok: false, reason: "not_allowed" };
      }
      return record(id, rows);
    };
    const result = await readHirePosts("hire-1", NOW, deps);
    assert.deepEqual(
      [result.tiktok.skipped, result.youtube.read],
      ["unavailable", 1],
    );
    assert.equal(calls.written.length, 1);
  });

  it("skips YouTube without a call when told its quota is spent", async () => {
    const { deps, youtubeCalls } = youtubeFake({ links: [ytLink(1)] });
    const result = await readHirePosts("hire-1", NOW, deps, {
      skipYoutube: true,
    });
    assert.equal(result.youtube.skipped, "quota");
    assert.deepEqual(youtubeCalls.fetches, []);
  });
});

describe("runSocialReads", () => {
  const done: HirePostsResult = { read: 1, unmatched: 0, skipped: null };
  const idle: HirePostsResult = { read: 0, unmatched: 0, skipped: null };
  const notConnected: HirePostsResult = {
    read: 0,
    unmatched: 0,
    skipped: "not_connected",
  };
  const both = (
    tiktok: HirePostsResult,
    youtube: HirePostsResult = idle,
    instagram: HirePostsResult = notConnected,
  ): HireReadResult => ({ tiktok, youtube, instagram });
  const noneYet = {
    tiktok: { hires: 0, failed: 0 },
    youtube: { hires: 0, failed: 0 },
    instagram: { hires: 0, failed: 0 },
    failed: 0,
    youtubeQuotaStopped: false,
    instagramQuotaStopped: false,
  };

  function job(
    results: Record<string, HireReadResult | Error>,
    configured = true,
  ) {
    const seen: {
      id: string;
      skipYoutube: boolean;
      skipInstagram: boolean;
    }[] = [];
    const deps: SocialReadsDeps = {
      configured: () => configured,
      dueHires: async () => Object.keys(results),
      readHirePosts: async (engagementId, _now, options) => {
        seen.push({
          id: engagementId,
          skipYoutube: options.skipYoutube,
          skipInstagram: options.skipInstagram,
        });
        const result = results[engagementId];
        if (result instanceof Error) throw result;
        return result;
      },
    };
    return { deps, seen };
  }

  it("carries on after one hire fails", async () => {
    const { deps, seen } = job({
      a: both(done),
      b: new Error(`secret ${ACCESS}`),
      c: both(done),
    });
    assert.deepEqual(await runSocialReads(NOW, deps), {
      ...noneYet,
      tiktok: { hires: 2, failed: 0 },
      youtube: { hires: 2, failed: 0 },
      failed: 1,
    });
    assert.deepEqual(
      seen.map((s) => s.id),
      ["a", "b", "c"],
    );
    assert.ok(!logged.join(" ").includes(ACCESS));
  });

  for (const skipped of [
    "not_connected",
    "needs_reconnect",
    "missing_scope",
    "not_configured",
    "engagement_locked",
    "no_such_engagement",
  ] as const) {
    it(`counts a hire skipped as ${skipped} as neither`, async () => {
      const skip = { read: 0, unmatched: 0, skipped };
      const { deps } = job({ a: both(skip, skip) });
      assert.deepEqual(await runSocialReads(NOW, deps), noneYet);
    });
  }

  it("counts a hire it couldn't read as failed, and carries on", async () => {
    const { deps, seen } = job({
      a: both({ read: 0, unmatched: 0, skipped: "unavailable" }),
      b: both(done),
    });
    assert.deepEqual(await runSocialReads(NOW, deps), {
      ...noneYet,
      tiktok: { hires: 1, failed: 1 },
      youtube: { hires: 2, failed: 0 },
      failed: 1,
    });
    assert.deepEqual(
      seen.map((s) => s.id),
      ["a", "b"],
    );
  });

  it("counts a stored token that can't be opened as failed", async () => {
    const { deps: hire, calls } = fake();
    hire.readStoredConnection = async () => {
      throw new SocialCryptoError("fixed text");
    };
    const result = await runSocialReads(NOW, {
      configured: () => true,
      dueHires: async () => ["a"],
      readHirePosts: (engagementId, now) =>
        readHirePosts(engagementId, now, hire),
    });
    assert.deepEqual(result.tiktok, { hires: 0, failed: 1 });
    assert.equal(result.failed, 1);
    assert.deepEqual([calls.queries, calls.written], [[], []]);
  });

  it("does nothing where neither platform is set up", async () => {
    const { deps, seen } = job({ a: both(done) }, false);
    assert.deepEqual(await runSocialReads(NOW, deps), noneYet);
    assert.deepEqual(seen, []);
  });

  it("counts YouTube hires apart from TikTok's", async () => {
    const { deps } = job({
      a: both(done, { read: 0, unmatched: 0, skipped: "unavailable" }),
      b: both({ read: 0, unmatched: 0, skipped: "not_connected" }, done),
    });
    assert.deepEqual(await runSocialReads(NOW, deps), {
      ...noneYet,
      tiktok: { hires: 1, failed: 0 },
      youtube: { hires: 1, failed: 1 },
      failed: 1,
    });
  });

  it("stops YouTube for the rest of the run on quota, and TikTok carries on", async () => {
    const quota = { read: 0, unmatched: 0, skipped: "quota" as const };
    const { deps, seen } = job({
      a: both(done, done),
      b: both(done, quota),
      c: both(done, quota),
    });
    assert.deepEqual(await runSocialReads(NOW, deps), {
      ...noneYet,
      tiktok: { hires: 3, failed: 0 },
      youtube: { hires: 1, failed: 0 },
      youtubeQuotaStopped: true,
    });
    assert.deepEqual(
      seen.map((s) => s.skipYoutube),
      [false, false, true],
    );
  });

  it("runs the real reader through a quota failure without marking anything", async () => {
    const {
      deps: hire,
      calls,
      youtubeCalls,
    } = youtubeFake({
      links: [linkOf(1), ytLink(1)],
      fetch: () => {
        throw youtubeError("quota");
      },
    });
    const result = await runSocialReads(NOW, {
      configured: () => true,
      dueHires: async () => ["a", "b"],
      readHirePosts: (id, now, options) =>
        readHirePosts(id, now, hire, options),
    });
    assert.deepEqual(result, {
      ...noneYet,
      tiktok: { hires: 2, failed: 0 },
      // No Instagram link on either hire, so nothing was asked of Instagram.
      instagram: { hires: 2, failed: 0 },
      youtubeQuotaStopped: true,
    });
    // One Google call for the whole run, and only TikTok figures written.
    assert.equal(youtubeCalls.fetches.length, 1);
    assert.deepEqual(youtubeCalls.marked, []);
    assert.ok(calls.written.every((w) => w.rows[0].platform === "tiktok"));
  });
});

// Instagram ------------------------------------------------------------------------

const igCode = (n: number) => `Cabc${String(n).padStart(3, "0")}`;
const igLink = (n: number) => `https://www.instagram.com/reel/${igCode(n)}/`;
const igMedia = (
  n: number,
  over: Partial<InstagramMedia> = {},
): InstagramMedia => ({
  id: `media-${n}`,
  permalink: igLink(n),
  shortcode: igCode(n),
  isReel: true,
  publishedAt: new Date("2026-12-01T10:00:00Z"),
  ...over,
});
const igFigures = (
  over: Partial<InstagramInsights> = {},
): InstagramInsights => ({
  views: 1200,
  likes: 80,
  comments: 6,
  shares: 3,
  ...over,
});
const igInsights = (...ns: number[]) =>
  new Map<string, InstagramInsights | null>(
    ns.map((n) => [`media-${n}`, igFigures()]),
  );
const igFound = (n: number, url = igLink(n)) => ({
  platform: "instagram",
  post_id: igCode(n),
  url,
  views: 1200,
  likes: 80,
  comments: 6,
  shares: 3,
});
const igMiss = (n: number, url = igLink(n)) => ({
  platform: "instagram",
  post_id: igCode(n),
  url,
  found: false,
});

describe("matchInstagramPosts", () => {
  it("counts a post the creator's own media list returned", () => {
    assert.deepEqual(
      matchInstagramPosts([igLink(1)], [igMedia(1)], igInsights(1)),
      { found: [igFound(1)], missed: [], unmatched: [] },
    );
  });

  it("keeps a hidden count null, never zero", () => {
    const insights = new Map([
      ["media-1", igFigures({ likes: null, comments: null, shares: null })],
    ]);
    const [row] = matchInstagramPosts(
      [igLink(1)],
      [igMedia(1)],
      insights,
    ).found;
    assert.deepEqual(row, {
      platform: "instagram",
      post_id: igCode(1),
      url: igLink(1),
      views: 1200,
      likes: null,
      comments: null,
      shares: null,
    });
  });

  it("treats /reel/ and /p/ links to one shortcode as one post, by the first link", () => {
    const post = `https://www.instagram.com/p/${igCode(1)}/`;
    assert.deepEqual(
      matchInstagramPosts([igLink(1), post], [igMedia(1)], igInsights(1)),
      { found: [igFound(1)], missed: [], unmatched: [] },
    );
    assert.deepEqual(
      matchInstagramPosts([post, igLink(1)], [igMedia(1)], igInsights(1)).found,
      [igFound(1, post)],
    );
  });

  it("calls a link not in the creator's media unmatched, never a miss", () => {
    // Another account's media, or one older than the window we read.
    assert.deepEqual(
      matchInstagramPosts([igLink(1), igLink(2)], [igMedia(1)], igInsights(1)),
      { found: [igFound(1)], missed: [], unmatched: [igLink(2)] },
    );
  });

  it("calls it a miss only when the whole media list was read", () => {
    assert.deepEqual(
      matchInstagramPosts([igLink(2)], [igMedia(1)], igInsights(1), true),
      { found: [], missed: [igMiss(2)], unmatched: [] },
    );
  });

  it("leaves out a post whose views Instagram didn't give", () => {
    const insights = new Map<string, InstagramInsights | null>([
      ["media-1", null],
      ["media-2", igFigures({ views: null })],
    ]);
    assert.deepEqual(
      matchInstagramPosts(
        [igLink(1), igLink(2)],
        [igMedia(1), igMedia(2)],
        insights,
        true,
      ),
      { found: [], missed: [], unmatched: [igLink(1), igLink(2)] },
    );
  });

  it("never counts a look-alike address or a page that isn't a post", () => {
    const lookAlike = `https://notinstagram.com/p/${igCode(1)}/`;
    const profile = "https://www.instagram.com/ada/";
    assert.deepEqual(
      matchInstagramPosts(
        [lookAlike, profile],
        [igMedia(1)],
        igInsights(1),
        true,
      ),
      { found: [], missed: [], unmatched: [lookAlike, profile] },
    );
  });
});

const igConnection: StoredConnection = {
  ...connection,
  platform: "instagram",
  externalId: "ig-1",
  handle: "ada",
  scopes: [...INSTAGRAM_SCOPES],
  accessExpiresAt: new Date(NOW.getTime() + 30 * 24 * 60 * 60_000),
  refreshExpiresAt: new Date(NOW.getTime() + 30 * 24 * 60 * 60_000),
};

type InstagramFake = {
  links?: string[];
  stored?: StoredConnection | null;
  configured?: boolean;
  media?: (accessToken: string) => InstagramMedia[];
  /** What listMedia says; by default, whether fewer than the limit came back. */
  complete?: boolean;
  insights?: (
    ids: string[],
    accessToken: string,
  ) => Map<string, InstagramInsights | null>;
  refresh?: () => void;
  record?: Result<void>;
};

function instagramFake(options: InstagramFake = {}) {
  const { deps, calls } = fake({
    links: options.links ?? [igLink(1)],
    configured: options.configured,
    record: options.record,
    stored: null,
  });
  const igCalls = {
    lists: [] as { limit: number; accessToken: string }[],
    insights: [] as string[][],
    refreshes: 0,
    marked: [] as string[],
  };
  deps.readStoredConnection = async (_userId, platform) => {
    if (platform === "tiktok") return connection;
    return options.stored === undefined ? igConnection : options.stored;
  };
  deps.refresh.instagram = async () => {
    igCalls.refreshes += 1;
    if (!options.refresh) throw new Error("no refresh expected");
    options.refresh();
    return {
      accessToken: NEW_ACCESS,
      refreshToken: NEW_ACCESS,
      accessExpiresAt: igConnection.accessExpiresAt,
      refreshExpiresAt: igConnection.refreshExpiresAt,
      grantedScopes: [...INSTAGRAM_SCOPES],
    };
  };
  deps.markNeedsReconnect = async (_userId, platform, code) => {
    igCalls.marked.push(`${platform}:${code}`);
  };
  deps.listMedia = async (accessToken, { limit }) => {
    igCalls.lists.push({ limit, accessToken });
    const media = (options.media ?? (() => [igMedia(1)]))(accessToken);
    return { media, complete: options.complete ?? media.length < limit };
  };
  deps.fetchInsights = async (accessToken, ids) => {
    igCalls.insights.push(ids);
    return (
      options.insights ?? ((got) => igInsights(...got.map((_, i) => i + 1)))
    )(ids, accessToken);
  };
  return { deps, calls, igCalls };
}

const instagramError = (
  code: ConstructorParameters<typeof InstagramError>[1],
) => new InstagramError("fixed text", code, 400);

describe("readInstagramPosts", () => {
  it("writes a reading for each of the creator's own posts, asking insights only for those", async () => {
    const { deps, calls, igCalls } = instagramFake({
      links: [
        igLink(1),
        igLink(2),
        "https://www.instagram.com/ada/",
        linkOf(1),
      ],
      // Short, so complete: the post that isn't in it is sent as a miss (the
      // database drops it unless it had been read before).
      media: () => [igMedia(1), igMedia(3)],
      insights: () => igInsights(1),
    });
    assert.deepEqual(await readInstagramPosts("hire-1", NOW, deps), {
      read: 1,
      unmatched: 1,
      skipped: null,
    });
    assert.deepEqual(igCalls.insights, [["media-1"]]);
    assert.deepEqual(calls.written, [
      { engagementId: "hire-1", rows: [igFound(1), igMiss(2)] },
    ]);
  });

  it("reads the newest 50 posts: the window a hire's links are looked for in", async () => {
    const { deps, igCalls } = instagramFake();
    await readInstagramPosts("hire-1", NOW, deps);
    assert.deepEqual(
      igCalls.lists.map((l) => l.limit),
      [50],
    );
  });

  it("asks once for a post linked as both /reel/ and /p/", async () => {
    const { deps, calls, igCalls } = instagramFake({
      links: [igLink(1), `https://www.instagram.com/p/${igCode(1)}/`],
    });
    assert.equal((await readInstagramPosts("hire-1", NOW, deps)).read, 1);
    assert.deepEqual(igCalls.insights, [["media-1"]]);
    assert.equal(calls.written[0].rows.length, 1);
  });

  it("does nothing where Instagram isn't set up", async () => {
    const { deps, calls, igCalls } = instagramFake({ configured: false });
    assert.equal(
      (await readInstagramPosts("hire-1", NOW, deps)).skipped,
      "not_configured",
    );
    assert.deepEqual([calls.links, igCalls.lists], [0, []]);
  });

  it("opens no token and asks nothing when no link is an Instagram post", async () => {
    const { deps, calls, igCalls } = instagramFake({
      links: ["https://www.instagram.com/ada/", linkOf(1), ytLink(1)],
    });
    assert.deepEqual(await readInstagramPosts("hire-1", NOW, deps), {
      read: 0,
      unmatched: 0,
      skipped: null,
    });
    assert.deepEqual(
      [calls.token, igCalls.lists, igCalls.insights, calls.written],
      [0, [], [], []],
    );
  });

  it("skips without a call when the creator isn't connected", async () => {
    const { deps, calls, igCalls } = instagramFake({ stored: null });
    assert.equal(
      (await readInstagramPosts("hire-1", NOW, deps)).skipped,
      "not_connected",
    );
    assert.deepEqual([igCalls.lists, calls.written], [[], []]);
  });

  it("skips a connection that needs to be remade", async () => {
    const { deps, igCalls } = instagramFake({
      stored: { ...igConnection, status: "needs_reconnect" },
    });
    assert.equal(
      (await readInstagramPosts("hire-1", NOW, deps)).skipped,
      "needs_reconnect",
    );
    assert.deepEqual(igCalls.lists, []);
  });

  it("skips a connection without the insights permission", async () => {
    const { deps, igCalls } = instagramFake({
      stored: { ...igConnection, scopes: [INSTAGRAM_SCOPES[0]] },
    });
    assert.equal(
      (await readInstagramPosts("hire-1", NOW, deps)).skipped,
      "missing_scope",
    );
    assert.deepEqual(igCalls.lists, []);
  });

  it("refreshes once and retries when Instagram refuses the token", async () => {
    const { deps, calls, igCalls } = instagramFake({
      refresh: () => {},
      media: (accessToken) => {
        if (accessToken === ACCESS) throw instagramError("refused");
        return [igMedia(1)];
      },
    });
    assert.equal((await readInstagramPosts("hire-1", NOW, deps)).read, 1);
    assert.deepEqual(
      igCalls.lists.map((l) => l.accessToken),
      [ACCESS, NEW_ACCESS],
    );
    assert.equal(igCalls.refreshes, 1);
    assert.equal(calls.written.length, 1);
  });

  it("gives up as unavailable when it is refused again, marking nothing", async () => {
    const { deps, calls, igCalls } = instagramFake({
      refresh: () => {},
      media: () => {
        throw instagramError("refused");
      },
    });
    assert.equal(
      (await readInstagramPosts("hire-1", NOW, deps)).skipped,
      "unavailable",
    );
    assert.equal(igCalls.refreshes, 1);
    assert.deepEqual([calls.written, igCalls.marked], [[], []]);
  });

  for (const code of ["quota", "rate_limited"] as const) {
    it(`stops on ${code} without writing, marking or recording a miss`, async () => {
      const { deps, calls, igCalls } = instagramFake({
        media: () => {
          throw instagramError(code);
        },
      });
      assert.equal(
        (await readInstagramPosts("hire-1", NOW, deps)).skipped,
        "quota",
      );
      assert.deepEqual([calls.written, igCalls.marked], [[], []]);
      assert.equal(igCalls.refreshes, 0);
    });
  }

  it("a rate limit in the insights calls also stops the read, with no misses", async () => {
    const { deps, calls } = instagramFake({
      // A short list, so a missing post would be a miss if the read finished.
      links: [igLink(1), igLink(2)],
      media: () => [igMedia(1)],
      insights: () => {
        throw instagramError("rate_limited");
      },
    });
    assert.equal(
      (await readInstagramPosts("hire-1", NOW, deps)).skipped,
      "quota",
    );
    assert.deepEqual(calls.written, []);
  });

  for (const code of [
    "unavailable",
    "unknown",
    "unsupported_account",
  ] as const) {
    it(`records no miss when the read failed with ${code}`, async () => {
      const { deps, calls, igCalls } = instagramFake({
        links: [igLink(1), igLink(2)],
        insights: () => {
          throw instagramError(code);
        },
      });
      assert.equal(
        (await readInstagramPosts("hire-1", NOW, deps)).skipped,
        "unavailable",
      );
      assert.deepEqual([calls.written, igCalls.marked], [[], []]);
      assert.deepEqual(logged, [`instagram post read failed: query ${code}`]);
    });
  }

  it("takes a permission error as a missing permission and writes nothing", async () => {
    const { deps, calls, igCalls } = instagramFake({
      insights: () => {
        throw instagramError("permission");
      },
    });
    assert.equal(
      (await readInstagramPosts("hire-1", NOW, deps)).skipped,
      "missing_scope",
    );
    assert.deepEqual([calls.written, igCalls.marked], [[], []]);
  });

  it("sends a miss for a post a complete list no longer has, and none when the list may be cut short", async () => {
    const complete = instagramFake({
      links: [igLink(1), igLink(2)],
      media: () => [igMedia(1)],
    });
    assert.deepEqual(await readInstagramPosts("hire-1", NOW, complete.deps), {
      read: 1,
      unmatched: 1,
      skipped: null,
    });
    assert.deepEqual(complete.calls.written[0].rows, [igFound(1), igMiss(2)]);

    // Fifty posts back is the limit we asked for: older ones may exist.
    const cutShort = instagramFake({
      links: [igLink(1), igLink(2)],
      media: () => [
        igMedia(1),
        ...Array.from({ length: 49 }, (_, i) => igMedia(i + 3)),
      ],
      insights: () => igInsights(1),
    });
    await readInstagramPosts("hire-1", NOW, cutShort.deps);
    assert.deepEqual(cutShort.calls.written[0].rows, [igFound(1)]);
  });

  it("sends no miss when a full page of 50 had one malformed item (49 left) and a link is absent", async () => {
    // Graph returned 50 and listMedia skipped one: older posts may exist, so
    // the absent link is unmatched, not a miss.
    const { deps, calls } = instagramFake({
      links: [igLink(1), igLink(2)],
      media: () => [
        igMedia(1),
        ...Array.from({ length: 48 }, (_, i) => igMedia(i + 3)),
      ],
      complete: false,
      insights: () => igInsights(1),
    });
    assert.deepEqual(await readInstagramPosts("hire-1", NOW, deps), {
      read: 1,
      unmatched: 1,
      skipped: null,
    });
    assert.deepEqual(calls.written[0].rows, [igFound(1)]);
  });

  it("treats a short list with a skipped malformed item as incomplete: no miss", async () => {
    const { deps, calls } = instagramFake({
      links: [igLink(1), igLink(2)],
      media: () => [igMedia(1)],
      complete: false,
    });
    await readInstagramPosts("hire-1", NOW, deps);
    assert.deepEqual(calls.written[0].rows, [igFound(1)]);
  });

  it("writes nothing when every link is another account's or too old", async () => {
    const { deps, calls, igCalls } = instagramFake({
      links: [igLink(2)],
      media: () => Array.from({ length: 50 }, (_, i) => igMedia(i + 10)),
    });
    assert.deepEqual(await readInstagramPosts("hire-1", NOW, deps), {
      read: 0,
      unmatched: 1,
      skipped: null,
    });
    assert.deepEqual([calls.written, igCalls.insights], [[], []]);
  });

  it("skips when the connection or the hire changed while Instagram answered", async () => {
    for (const reason of ["no_connection", "engagement_locked"] as const) {
      const { deps } = instagramFake({ record: { ok: false, reason } });
      assert.equal(
        (await readInstagramPosts("hire-1", NOW, deps)).skipped,
        reason === "no_connection" ? "not_connected" : "engagement_locked",
      );
    }
  });

  it("fails on a refusal it doesn't expect", async () => {
    const { deps } = instagramFake({
      record: { ok: false, reason: "not_allowed" },
    });
    await assert.rejects(readInstagramPosts("hire-1", NOW, deps));
  });
});

describe("readHirePosts with Instagram", () => {
  it("reads all three platforms on one hire, each on its own account", async () => {
    const { deps, calls } = instagramFake({
      links: [linkOf(1), igLink(1)],
    });
    const result = await readHirePosts("hire-1", NOW, deps);
    assert.deepEqual(
      [result.tiktok.read, result.youtube.read, result.instagram.read],
      [1, 0, 1],
    );
    assert.deepEqual(
      calls.written.map((w) => w.rows.map((r) => r.platform)),
      [["tiktok"], ["instagram"]],
    );
  });

  it("an Instagram failure never stops or erases the TikTok read", async () => {
    const { deps, calls } = instagramFake({
      links: [linkOf(1), igLink(1)],
      media: () => {
        throw new TypeError(`secret ${ACCESS}`);
      },
    });
    const result = await readHirePosts("hire-1", NOW, deps);
    assert.deepEqual(
      [result.tiktok.read, result.instagram.skipped],
      [1, "unavailable"],
    );
    assert.equal(calls.written.length, 1);
    assert.deepEqual(logged, ["instagram post read failed: read TypeError"]);
  });

  it("a TikTok failure never stops the Instagram read", async () => {
    const { deps, calls } = instagramFake({ links: [linkOf(1), igLink(1)] });
    const record = deps.recordPostSnapshots;
    deps.recordPostSnapshots = async (id, rows) =>
      rows[0].platform === "tiktok"
        ? { ok: false, reason: "not_allowed" }
        : record(id, rows);
    const result = await readHirePosts("hire-1", NOW, deps);
    assert.deepEqual(
      [result.tiktok.skipped, result.instagram.read],
      ["unavailable", 1],
    );
    assert.equal(calls.written.length, 1);
  });

  it("skips Instagram without a call when told its limit is spent", async () => {
    const { deps, igCalls } = instagramFake();
    const result = await readHirePosts("hire-1", NOW, deps, {
      skipInstagram: true,
    });
    assert.equal(result.instagram.skipped, "quota");
    assert.deepEqual(igCalls.lists, []);
  });
});

describe("runSocialReads with Instagram", () => {
  const done: HirePostsResult = { read: 1, unmatched: 0, skipped: null };
  const quota: HirePostsResult = { read: 0, unmatched: 0, skipped: "quota" };
  const notConnected: HirePostsResult = {
    read: 0,
    unmatched: 0,
    skipped: "not_connected",
  };

  it("stops Instagram for the rest of the run on a spent limit; the others carry on", async () => {
    const seen: boolean[] = [];
    const results: Record<string, HireReadResult> = {
      a: { tiktok: done, youtube: done, instagram: done },
      b: { tiktok: done, youtube: done, instagram: quota },
      c: { tiktok: done, youtube: done, instagram: quota },
    };
    const answer = await runSocialReads(NOW, {
      configured: () => true,
      dueHires: async () => Object.keys(results),
      readHirePosts: async (id, _now, options) => {
        seen.push(options.skipInstagram);
        return results[id];
      },
    });
    assert.deepEqual(answer, {
      tiktok: { hires: 3, failed: 0 },
      youtube: { hires: 3, failed: 0 },
      instagram: { hires: 1, failed: 0 },
      failed: 0,
      youtubeQuotaStopped: false,
      instagramQuotaStopped: true,
    });
    assert.deepEqual(seen, [false, false, true]);
  });

  it("counts an Instagram hire that couldn't be read as failed", async () => {
    const answer = await runSocialReads(NOW, {
      configured: () => true,
      dueHires: async () => ["a"],
      readHirePosts: async () => ({
        tiktok: notConnected,
        youtube: notConnected,
        instagram: { read: 0, unmatched: 0, skipped: "unavailable" },
      }),
    });
    assert.deepEqual(answer.instagram, { hires: 0, failed: 1 });
    assert.equal(answer.failed, 1);
  });

  it("runs the real reader through a rate limit without marking anything", async () => {
    const {
      deps: hire,
      calls,
      igCalls,
    } = instagramFake({
      links: [igLink(1)],
      media: () => {
        throw instagramError("rate_limited");
      },
    });
    const answer = await runSocialReads(NOW, {
      configured: (platform) => platform === "instagram",
      dueHires: async () => ["a", "b"],
      readHirePosts: (id, now, options) =>
        readHirePosts(id, now, hire, options),
    });
    assert.equal(answer.failed, 0);
    assert.equal(answer.instagramQuotaStopped, true);
    // One Instagram call for the whole run.
    assert.equal(igCalls.lists.length, 1);
    assert.deepEqual([igCalls.marked, calls.written], [[], []]);
  });

  it("does nothing where no platform is set up", async () => {
    let asked = 0;
    const answer = await runSocialReads(NOW, {
      configured: () => false,
      dueHires: async () => {
        asked += 1;
        return ["a"];
      },
      readHirePosts: async () => {
        throw new Error("not expected");
      },
    });
    assert.equal(asked, 0);
    assert.equal(answer.failed, 0);
  });
});
