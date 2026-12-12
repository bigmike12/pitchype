import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { SocialCryptoError } from "./social-crypto.ts";
import {
  canRead,
  readTiktokAudience,
  recentQualifyingViews,
  type AudienceReadDeps,
} from "./social-reads.ts";
import type { StoredConnection } from "./social-rows.ts";
import { TikTokError, type TikTokVideo, type TokenSet } from "./tiktok.ts";

const NOW = new Date("2026-12-11T12:00:00Z");
const DAY = 24 * 60 * 60_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);

const SCOPES = [
  "user.info.basic",
  "user.info.profile",
  "user.info.stats",
  "video.list",
];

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

function video(daysOld: number, views: number): TikTokVideo {
  return {
    id: `v${daysOld}-${views}`,
    createdAt: ago(daysOld * DAY),
    views,
    likes: 1,
    comments: 1,
    shares: 1,
  };
}

describe("recentQualifyingViews", () => {
  it("leaves out a video more than 90 days old", () => {
    assert.deepEqual(
      recentQualifyingViews([video(1, 10), video(90, 20), video(91, 30)], NOW),
      [10, 20],
    );
  });

  it("keeps the newest 10, newest first, whatever order they arrive in", () => {
    const videos = Array.from({ length: 11 }, (_, i) =>
      video(i + 1, (i + 1) * 100),
    ).reverse();
    assert.deepEqual(
      recentQualifyingViews(videos, NOW),
      [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000],
    );
  });

  it("caps a view count at what the column holds", () => {
    assert.deepEqual(
      recentQualifyingViews([video(1, 3_000_000_000)], NOW),
      [2_147_483_647],
    );
  });

  it("gives nothing for no videos", () => {
    assert.deepEqual(recentQualifyingViews([], NOW), []);
  });
});

describe("canRead", () => {
  it("allows a first read", () => {
    assert.equal(canRead(null, NOW), true);
  });

  it("refuses within 24 hours", () => {
    assert.equal(canRead(ago(DAY - 60_000), NOW), false);
  });

  it("allows again at exactly 24 hours", () => {
    assert.equal(canRead(ago(DAY), NOW), true);
  });
});

function stored(over: Partial<StoredConnection> = {}): StoredConnection {
  return {
    userId: "creator-1",
    platform: "tiktok",
    externalId: "open-1",
    handle: "bayocooks",
    scopes: SCOPES,
    status: "connected",
    accessToken: "access-old",
    refreshToken: "refresh-old",
    accessExpiresAt: new Date(NOW.getTime() + 60 * 60_000),
    refreshExpiresAt: new Date(NOW.getTime() + 30 * DAY),
    lastReadAt: null,
    ...over,
  };
}

const NEW_TOKENS: TokenSet = {
  accessToken: "access-new",
  refreshToken: "refresh-new",
  accessExpiresAt: new Date(NOW.getTime() + DAY),
  refreshExpiresAt: new Date(NOW.getTime() + 365 * DAY),
  openId: "open-1",
  grantedScopes: SCOPES,
};

type Account = Awaited<ReturnType<AudienceReadDeps["fetchAccount"]>>;

const ACCOUNT: Account = {
  openId: "open-1",
  handle: "bayocooks",
  followerCount: 7000,
};

type Script = {
  connection?: StoredConnection | null | Error;
  refresh?: TokenSet | Error;
  account?: Partial<Account>;
  /** One per data call, in turn; after them the call succeeds. */
  accountErrors?: (Error | null)[];
  videoErrors?: (Error | null)[];
  videos?: TikTokVideo[];
  record?: Awaited<ReturnType<AudienceReadDeps["recordConnectedCheck"]>>;
};

function fakes(script: Script = {}) {
  const calls: string[] = [];
  const written: unknown[][] = [];
  const accountErrors = [...(script.accountErrors ?? [])];
  const videoErrors = [...(script.videoErrors ?? [])];
  let connection =
    script.connection === undefined ? stored() : script.connection;
  const deps: AudienceReadDeps = {
    readStoredConnection: async () => {
      if (connection instanceof Error) throw connection;
      return connection;
    },
    refresh: {
      tiktok: async (token) => {
        calls.push(`refresh ${token}`);
        const next = script.refresh ?? NEW_TOKENS;
        if (next instanceof Error) throw next;
        return next;
      },
      youtube: async () => {
        throw new Error("not expected");
      },
    },
    saveRefreshedTokens: async (_userId, _platform, access, refresh) => {
      calls.push("save");
      if (connection && !(connection instanceof Error)) {
        connection = {
          ...connection,
          accessToken: access,
          refreshToken: refresh,
        };
      }
    },
    markNeedsReconnect: async (_userId, _platform, code) => {
      calls.push(`mark ${code}`);
    },
    fetchAccount: async (accessToken, scopes) => {
      calls.push(`account ${accessToken}`);
      assert.deepEqual(scopes, SCOPES);
      const error = accountErrors.shift();
      if (error) throw error;
      return { ...ACCOUNT, ...script.account };
    },
    listVideos: async (accessToken, cursor) => {
      calls.push(`videos ${accessToken} ${cursor}`);
      const error = videoErrors.shift();
      if (error) throw error;
      return {
        videos: script.videos ?? [video(1, 250), video(2, 300)],
        nextCursor: 123,
      };
    },
    recordConnectedCheck: async (...args) => {
      calls.push("record");
      written.push(args);
      return script.record ?? { ok: true, value: { checkId: "check-1" } };
    },
    touchLastRead: async (userId, platform, at) => {
      calls.push(`touch ${userId} ${platform} ${at.toISOString()}`);
    },
  };
  return { deps, calls, written };
}

const run = (script: Script = {}, options?: { ignoreDailyLimit?: boolean }) => {
  const fake = fakes(script);
  return readTiktokAudience("creator-1", NOW, options, fake.deps).then(
    (result) => ({ result, ...fake }),
  );
};

const failed = (reason: string) => ({ ok: false, reason });
const refused = () => new TikTokError("no", "refused", 401);
const touched = `touch creator-1 tiktok ${NOW.toISOString()}`;

describe("readTiktokAudience", () => {
  it("writes the followers and recent views, then records the read", async () => {
    const { result, calls, written } = await run();
    assert.deepEqual(result, { ok: true, value: { checkId: "check-1" } });
    assert.deepEqual(written, [
      ["creator-1", "tiktok", "bayocooks", 7000, [250, 300]],
    ]);
    // One page only, even though TikTok says there is more.
    assert.deepEqual(calls, [
      "account access-old",
      "videos access-old null",
      "record",
      touched,
    ]);
  });

  it("writes a check with no views when nothing is recent enough", async () => {
    const { result, written } = await run({ videos: [video(200, 5000)] });
    assert.equal(result.ok, true);
    assert.deepEqual(written[0][4], []);
  });

  it("refreshes a nearly expired token first", async () => {
    const { result, calls } = await run({
      connection: stored({ accessExpiresAt: NOW }),
    });
    assert.equal(result.ok, true);
    assert.deepEqual(calls.slice(0, 3), [
      "refresh refresh-old",
      "save",
      "account access-new",
    ]);
  });

  it("refuses a second read within a day, calling nothing", async () => {
    const { result, calls } = await run({
      connection: stored({ lastReadAt: ago(60_000), accessExpiresAt: NOW }),
    });
    assert.deepEqual(result, failed("read_too_soon"));
    assert.deepEqual(calls, []);
  });

  it("can be told to ignore the daily limit", async () => {
    const { result } = await run(
      { connection: stored({ lastReadAt: ago(60_000) }) },
      { ignoreDailyLimit: true },
    );
    assert.equal(result.ok, true);
  });

  for (const scope of ["user.info.profile", "user.info.stats", "video.list"]) {
    it(`reads nothing without ${scope}`, async () => {
      const { result, calls } = await run({
        connection: stored({ scopes: SCOPES.filter((s) => s !== scope) }),
      });
      assert.deepEqual(result, failed("missing_scope"));
      assert.deepEqual(calls, []);
    });
  }

  it("says not_connected without a connection", async () => {
    const { result, calls } = await run({ connection: null });
    assert.deepEqual(result, failed("not_connected"));
    assert.deepEqual(calls, []);
  });

  it("says needs_reconnect for a connection already marked", async () => {
    const { result, calls } = await run({
      connection: stored({ status: "needs_reconnect" }),
    });
    assert.deepEqual(result, failed("needs_reconnect"));
    assert.deepEqual(calls, []);
  });

  it("says unavailable when a stored token can't be opened", async () => {
    const { result, calls } = await run({
      connection: new SocialCryptoError("The stored token could not be opened"),
    });
    assert.deepEqual(result, failed("unavailable"));
    assert.deepEqual(calls, []);
  });

  it("refreshes once and retries when TikTok rejects an unexpired token", async () => {
    const { result, calls } = await run({ videoErrors: [refused()] });
    assert.equal(result.ok, true);
    assert.deepEqual(calls, [
      "account access-old",
      "videos access-old null",
      "refresh refresh-old",
      "save",
      "account access-new",
      "videos access-new null",
      "record",
      touched,
    ]);
  });

  it("marks the connection when that refresh is refused too", async () => {
    const { result, calls } = await run({
      accountErrors: [refused()],
      refresh: new TikTokError("no", "refused", 400),
    });
    assert.deepEqual(result, failed("needs_reconnect"));
    assert.deepEqual(calls, [
      "account access-old",
      "refresh refresh-old",
      "mark refresh_refused",
    ]);
  });

  it("gives up, marking nothing, when the retry is refused as well", async () => {
    const { result, calls } = await run({
      accountErrors: [refused(), refused()],
    });
    assert.deepEqual(result, failed("unavailable"));
    assert.equal(calls.filter((c) => c.startsWith("refresh")).length, 1);
    assert.equal(calls.filter((c) => c.startsWith("account")).length, 2);
    assert.ok(!calls.some((c) => /^(mark|record|touch)/.test(c)));
  });

  for (const code of ["rate_limited", "unavailable", "unknown"] as const) {
    it(`writes nothing when TikTok is ${code}`, async () => {
      const { result, calls } = await run({
        videoErrors: [new TikTokError("later", code, 500)],
      });
      assert.deepEqual(result, failed("unavailable"));
      assert.ok(!calls.some((c) => /^(refresh|mark|record|touch)/.test(c)));
      assert.equal(logged.length, 1);
      assert.ok(logged[0].includes(code));
      assert.ok(!logged[0].includes("access-old"));
    });
  }

  for (const [name, account] of [
    ["follower count", { followerCount: null }],
    ["handle", { handle: null }],
  ] as const) {
    it(`never writes a check without a ${name}`, async () => {
      const { result, calls } = await run({ account });
      assert.deepEqual(result, failed("unavailable"));
      assert.ok(!calls.some((c) => /^(record|touch)/.test(c)));
    });
  }

  for (const [refusal, reason] of [
    ["no_connection", "not_connected"],
    ["handle_changed", "handle_changed"],
    ["not_verified", "not_verified"],
    ["too_few_to_clear", "too_few_to_clear"],
    ["not_allowed", "unavailable"],
  ] as const) {
    it(`does not count a read the database refused with ${refusal}`, async () => {
      const { result, calls } = await run({
        record: { ok: false, reason: refusal },
      });
      assert.deepEqual(result, failed(reason));
      assert.ok(!calls.some((c) => c.startsWith("touch")));
    });
  }
});
