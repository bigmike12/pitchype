// Run with: npm test
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, test } from "node:test";

import type { Result } from "./db/refusal.ts";
import { SocialCryptoError } from "./social-crypto.ts";
import {
  matchPosts,
  readHirePosts,
  readHirePostsQuietly,
  runSocialReads,
  type HirePostsDeps,
  type HirePostsResult,
  type PostSnapshot,
  type SocialReadsDeps,
} from "./social-posts.ts";
import type { StoredConnection } from "./social-rows.ts";
import { TikTokError, type TikTokVideo } from "./tiktok.ts";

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
    },
    saveRefreshedTokens: async () => {},
    markNeedsReconnect: async (_userId, _platform, code) => {
      calls.marked.push(code);
    },
    queryVideos: async (accessToken, ids) => {
      calls.queries.push(ids);
      return query(ids, accessToken);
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

describe("readHirePosts", () => {
  it("writes a reading for each of the creator's own videos", async () => {
    const other = "https://youtu.be/abc";
    const { deps, calls } = fake({ links: [linkOf(1), other] });
    assert.deepEqual(await readHirePosts("hire-1", NOW, deps), {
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
    assert.deepEqual(await readHirePosts("hire-1", NOW, deps), {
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
    assert.deepEqual(await readHirePosts("hire-1", NOW, deps), {
      read: 0,
      unmatched: 2,
      skipped: null,
    });
    assert.deepEqual([calls.token, calls.queries, calls.written], [0, [], []]);
  });

  it("skips a creator who hasn't connected", async () => {
    const { deps, calls } = fake({ stored: null });
    assert.deepEqual(await readHirePosts("hire-1", NOW, deps), {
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
      (await readHirePosts("hire-1", NOW, deps)).skipped,
      "needs_reconnect",
    );
    assert.deepEqual([calls.queries, calls.written], [[], []]);
  });

  it("asks about each video once, 20 at a time", async () => {
    const mobile = `https://m.tiktok.com/@ada/video/${idOf(0)}`;
    const { deps, calls } = fake({
      links: [...numbers(45).map(linkOf), mobile],
    });
    const result = await readHirePosts("hire-1", NOW, deps);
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
    assert.deepEqual(await readHirePosts("hire-1", NOW, deps), {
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
    assert.deepEqual(await readHirePosts("hire-1", NOW, deps), {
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
    assert.deepEqual(await readHirePosts("hire-1", NOW, deps), {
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
    assert.deepEqual(await readHirePosts("hire-1", NOW, deps), {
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
      (await readHirePosts("hire-1", NOW, deps)).skipped,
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
      (await readHirePosts("hire-1", NOW, deps)).skipped,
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
      (await readHirePosts("hire-1", NOW, deps)).skipped,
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
        (await readHirePosts("hire-1", NOW, deps)).skipped,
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
        (await readHirePosts("hire-1", NOW, deps)).skipped,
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
    assert.deepEqual(await readHirePosts("hire-1", NOW, deps), {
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
    assert.deepEqual(await readHirePosts("hire-1", NOW, deps), {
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
      assert.deepEqual(await readHirePosts("hire-1", NOW, deps), {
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
      (await readHirePosts("hire-1", NOW, deps)).skipped,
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
    assert.deepEqual(await readHirePosts("hire-1", NOW, deps), {
      read: 1,
      unmatched: 1,
      skipped: null,
    });
    assert.equal(calls.written.length, 1);
    assert.deepEqual(calls.written[0].rows[1], missOf(1));
  });

  it("records the misses when nothing at all matched", async () => {
    const { deps, calls } = fake({ query: () => [] });
    assert.deepEqual(await readHirePosts("hire-1", NOW, deps), {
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
    await readHirePosts("hire-1", NOW, deps);
    assert.deepEqual(calls.written[0].rows, [missOf(1)]);
  });

  it("sends no miss for a video matched under another address", async () => {
    const mobile = `https://m.tiktok.com/@ada/video/${idOf(1)}`;
    const { deps, calls } = fake({ links: [mobile, linkOf(1)] });
    await readHirePosts("hire-1", NOW, deps);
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
      (await readHirePosts("hire-1", NOW, deps)).skipped,
      "unavailable",
    );
    assert.deepEqual(calls.written, []);
  });

  it("skips when the creator disconnected during the read", async () => {
    const { deps } = fake({ record: { ok: false, reason: "no_connection" } });
    assert.deepEqual(await readHirePosts("hire-1", NOW, deps), {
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
      (await readHirePosts("hire-1", NOW, deps)).skipped,
      "engagement_locked",
    );
  });

  it("fails on a refusal it doesn't expect", async () => {
    const { deps } = fake({ record: { ok: false, reason: "not_allowed" } });
    await assert.rejects(readHirePosts("hire-1", NOW, deps));
  });
});

describe("readHirePostsQuietly", () => {
  it("logs a failure by its kind and never throws", async () => {
    const { deps } = fake();
    deps.hireLinks = async () => {
      throw new TypeError(`secret ${ACCESS}`);
    };
    await readHirePostsQuietly(() => "hire-1", NOW, deps);
    assert.deepEqual(logged, ["tiktok post read failed: after TypeError"]);
  });

  it("reads nothing when the hire can't be found", async () => {
    const { deps, calls } = fake();
    await readHirePostsQuietly(async () => null, NOW, deps);
    assert.equal(calls.links, 0);
  });
});

describe("runSocialReads", () => {
  const done: HirePostsResult = { read: 1, unmatched: 0, skipped: null };

  function job(
    results: Record<string, HirePostsResult | Error>,
    configured = true,
  ) {
    const seen: string[] = [];
    const deps: SocialReadsDeps = {
      configured: () => configured,
      dueHires: async () => Object.keys(results),
      readHirePosts: async (engagementId) => {
        seen.push(engagementId);
        const result = results[engagementId];
        if (result instanceof Error) throw result;
        return result;
      },
    };
    return { deps, seen };
  }

  it("carries on after one hire fails", async () => {
    const { deps, seen } = job({
      a: done,
      b: new Error(`secret ${ACCESS}`),
      c: done,
    });
    assert.deepEqual(await runSocialReads(NOW, deps), { hires: 2, failed: 1 });
    assert.deepEqual(seen, ["a", "b", "c"]);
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
      const { deps } = job({ a: { read: 0, unmatched: 0, skipped } });
      assert.deepEqual(await runSocialReads(NOW, deps), {
        hires: 0,
        failed: 0,
      });
    });
  }

  it("counts a hire it couldn't read as failed, and carries on", async () => {
    const { deps, seen } = job({
      a: { read: 0, unmatched: 0, skipped: "unavailable" },
      b: done,
    });
    assert.deepEqual(await runSocialReads(NOW, deps), { hires: 1, failed: 1 });
    assert.deepEqual(seen, ["a", "b"]);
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
    assert.deepEqual(result, { hires: 0, failed: 1 });
    assert.deepEqual([calls.queries, calls.written], [[], []]);
  });

  it("does nothing where TikTok isn't set up", async () => {
    const { deps, seen } = job({ a: done }, false);
    assert.deepEqual(await runSocialReads(NOW, deps), { hires: 0, failed: 0 });
    assert.deepEqual(seen, []);
  });
});
