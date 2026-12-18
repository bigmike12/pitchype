import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import {
  InstagramError,
  type InstagramAccount,
  type InstagramInsights,
  type InstagramMedia,
} from "./instagram.ts";
import { SocialCryptoError } from "./social-crypto.ts";
import {
  canRead,
  readInstagramAudience,
  readTiktokAudience,
  readYoutubeAudience,
  recentQualifyingViews,
  type AudienceReadDeps,
  type InstagramReadDeps,
  type YoutubeReadDeps,
} from "./social-reads.ts";
import type { ProviderTokens, StoredConnection } from "./social-rows.ts";
import { TikTokError, type TikTokVideo, type TokenSet } from "./tiktok.ts";
import {
  YOUTUBE_SCOPE,
  YoutubeError,
  type YoutubeChannel,
  type YoutubeVideo,
} from "./youtube.ts";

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
      instagram: async () => {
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

// YouTube ----------------------------------------------------------------------

const CHANNEL_ID = "UC-ada";

function ytStored(over: Partial<StoredConnection> = {}): StoredConnection {
  return stored({
    platform: "youtube",
    externalId: CHANNEL_ID,
    handle: "bayocooks",
    scopes: [YOUTUBE_SCOPE],
    ...over,
  });
}

const YT_TOKENS: ProviderTokens = {
  accessToken: "access-new",
  refreshToken: "refresh-new",
  accessExpiresAt: new Date(NOW.getTime() + 60 * 60_000),
  refreshExpiresAt: new Date(NOW.getTime() + 180 * DAY),
  grantedScopes: [YOUTUBE_SCOPE],
};

const CHANNEL: YoutubeChannel = {
  id: CHANNEL_ID,
  handle: "bayocooks",
  subscriberCount: 7000,
  uploadsPlaylistId: "UU-ada",
};

/** A long landscape video by default; `short` makes it a vertical Short. */
function ytVideo(
  daysOld: number,
  views: number | null,
  over: Partial<YoutubeVideo> & { short?: boolean } = {},
): YoutubeVideo {
  const { short, ...rest } = over;
  return {
    id: `yt-${daysOld}-${views}${short ? "-short" : ""}`,
    channelId: CHANNEL_ID,
    publishedAt: ago(daysOld * DAY),
    views,
    likes: 1,
    comments: 1,
    durationSeconds: short ? 45 : 600,
    widthPixels: short ? 1080 : 1920,
    heightPixels: short ? 1920 : 1080,
    privacy: "public",
    ...rest,
  };
}

type YtScript = {
  connection?: StoredConnection | null | Error;
  refresh?: ProviderTokens | Error;
  channels?: YoutubeChannel[];
  /** One per data call, in turn, across all three calls. */
  errors?: (Error | null)[];
  videos?: YoutubeVideo[];
  record?: Awaited<ReturnType<YoutubeReadDeps["recordConnectedCheck"]>>;
};

function ytFakes(script: YtScript = {}) {
  const calls: string[] = [];
  const written: unknown[][] = [];
  const errors = [...(script.errors ?? [])];
  const videos = script.videos ?? [ytVideo(1, 250), ytVideo(2, 300)];
  let connection =
    script.connection === undefined ? ytStored() : script.connection;
  const next = () => {
    const error = errors.shift();
    if (error) throw error;
  };
  const deps: YoutubeReadDeps = {
    readStoredConnection: async () => {
      if (connection instanceof Error) throw connection;
      return connection;
    },
    refresh: {
      tiktok: async () => {
        throw new Error("not expected");
      },
      youtube: async (token) => {
        calls.push(`refresh ${token}`);
        const result = script.refresh ?? YT_TOKENS;
        if (result instanceof Error) throw result;
        return result;
      },
      instagram: async () => {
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
    fetchChannels: async (accessToken) => {
      calls.push(`channels ${accessToken}`);
      next();
      return script.channels ?? [CHANNEL];
    },
    listUploads: async (accessToken, playlistId, max) => {
      calls.push(`uploads ${accessToken} ${playlistId} ${max}`);
      next();
      return videos.map((v) => ({ videoId: v.id, publishedAt: v.publishedAt }));
    },
    fetchVideos: async (accessToken, ids, options) => {
      calls.push(
        `videos ${accessToken} ${ids.length} ${options?.includeFileDetails}`,
      );
      next();
      return videos.filter((v) => ids.includes(v.id));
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

const runYt = (
  script: YtScript = {},
  options?: { ignoreDailyLimit?: boolean },
) => {
  const fake = ytFakes(script);
  return readYoutubeAudience("creator-1", NOW, options, fake.deps).then(
    (result) => ({ result, ...fake }),
  );
};

const ytRefused = () => new YoutubeError("no", "refused", 401);
const ytTouched = `touch creator-1 youtube ${NOW.toISOString()}`;

describe("readYoutubeAudience", () => {
  it("writes the subscribers and recent views, then records the read", async () => {
    const { result, calls, written } = await runYt();
    assert.deepEqual(result, { ok: true, value: { checkId: "check-1" } });
    assert.deepEqual(written, [
      ["creator-1", "youtube", "bayocooks", 7000, [250, 300]],
    ]);
    // The creator's own uploads, so the file details can be asked for.
    assert.deepEqual(calls, [
      "channels access-old",
      "uploads access-old UU-ada 50",
      "videos access-old 2 true",
      "record",
      ytTouched,
    ]);
  });

  it("counts the 10 newest long videos, newest first, leaving Shorts out", async () => {
    const longs = Array.from({ length: 12 }, (_, i) =>
      ytVideo(i + 2, (i + 1) * 100),
    );
    const shorts = [1, 4, 6].map((d) => ytVideo(d, 99_999, { short: true }));
    const { result, written } = await runYt({
      // Shuffled: order must not matter.
      videos: [...shorts, ...longs].reverse(),
    });
    assert.equal(result.ok, true);
    assert.deepEqual(
      written[0][4],
      [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000],
    );
  });

  it("leaves out an upload older than 90 days", async () => {
    const { result, written, calls } = await runYt({
      videos: [ytVideo(1, 10), ytVideo(90, 20), ytVideo(91, 30)],
    });
    assert.equal(result.ok, true);
    assert.deepEqual(written[0][4], [10, 20]);
    // The old one isn't even asked about.
    assert.ok(calls.includes("videos access-old 2 true"));
  });

  it("leaves out another channel's video", async () => {
    const { written } = await runYt({
      videos: [ytVideo(1, 10), ytVideo(2, 20, { channelId: "UC-other" })],
    });
    assert.deepEqual(written[0][4], [10]);
  });

  it("leaves out an upload that has been made private", async () => {
    const { written } = await runYt({
      videos: [ytVideo(1, 10, { privacy: "private" }), ytVideo(2, 20)],
    });
    assert.deepEqual(written[0][4], [20]);
  });

  it("leaves out a video whose views are hidden", async () => {
    const { written } = await runYt({
      videos: [ytVideo(1, null), ytVideo(2, 20)],
    });
    assert.deepEqual(written[0][4], [20]);
  });

  it("leaves out a short video of unknown shape", async () => {
    const { written } = await runYt({
      videos: [
        ytVideo(1, 10, {
          durationSeconds: 60,
          widthPixels: null,
          heightPixels: null,
        }),
        ytVideo(2, 20),
      ],
    });
    assert.deepEqual(written[0][4], [20]);
  });

  it("caps a view count at what the column holds", async () => {
    const { written } = await runYt({ videos: [ytVideo(1, 3_000_000_000)] });
    assert.deepEqual(written[0][4], [2_147_483_647]);
  });

  it("still writes the check with fewer than 5 long videos", async () => {
    const { result, written, calls } = await runYt({
      videos: [ytVideo(1, 10), ytVideo(2, 20, { short: true })],
    });
    assert.equal(result.ok, true);
    assert.deepEqual(written[0][4], [10]);
    assert.ok(calls.includes(ytTouched));
  });

  it("writes a check with no views when nothing is recent enough", async () => {
    const { result, written } = await runYt({
      videos: [ytVideo(200, 5000)],
    });
    assert.equal(result.ok, true);
    assert.deepEqual(written[0][4], []);
  });

  it("picks the channel by its id, not its handle", async () => {
    const { written } = await runYt({
      channels: [
        { ...CHANNEL, id: "UC-other", handle: "bayocooks", subscriberCount: 1 },
        { ...CHANNEL, handle: "renamed", subscriberCount: 4200 },
      ],
    });
    assert.deepEqual(written[0].slice(2, 4), ["renamed", 4200]);
  });

  it("says unavailable, writing nothing, when the channel is gone", async () => {
    const { result, calls } = await runYt({ channels: [] });
    assert.deepEqual(result, failed("unavailable"));
    assert.ok(!calls.some((c) => /^(record|touch)/.test(c)));
  });

  it("writes nothing when the channel hides its subscriber count", async () => {
    const { result, calls } = await runYt({
      channels: [{ ...CHANNEL, subscriberCount: null }],
    });
    assert.deepEqual(result, failed("no_follower_count"));
    assert.ok(!calls.some((c) => /^(uploads|videos|record|touch)/.test(c)));
  });

  it("never writes a check without a handle", async () => {
    const { result, calls } = await runYt({
      channels: [{ ...CHANNEL, handle: null }],
    });
    assert.deepEqual(result, failed("unavailable"));
    assert.ok(!calls.some((c) => /^(record|touch)/.test(c)));
  });

  it("returns quota, writing nothing and marking nothing", async () => {
    for (const at of [0, 1, 2]) {
      const errors: (Error | null)[] = [null, null, null];
      errors[at] = new YoutubeError("quota", "quota", 403);
      const { result, calls } = await runYt({ errors });
      assert.deepEqual(result, failed("quota"));
      assert.ok(!calls.some((c) => /^(refresh|mark|record|touch)/.test(c)));
    }
  });

  it("refreshes once and retries when Google rejects an unexpired token", async () => {
    const { result, calls } = await runYt({ errors: [null, ytRefused()] });
    assert.equal(result.ok, true);
    assert.deepEqual(calls, [
      "channels access-old",
      "uploads access-old UU-ada 50",
      "refresh refresh-old",
      "save",
      "channels access-new",
      "uploads access-new UU-ada 50",
      "videos access-new 2 true",
      "record",
      ytTouched,
    ]);
  });

  it("marks the connection when that refresh is refused too", async () => {
    const { result, calls } = await runYt({
      errors: [ytRefused()],
      refresh: new YoutubeError("no", "refused", 400),
    });
    assert.deepEqual(result, failed("needs_reconnect"));
    assert.deepEqual(calls, [
      "channels access-old",
      "refresh refresh-old",
      "mark refresh_refused",
    ]);
  });

  it("gives up, marking nothing, when the retry is refused as well", async () => {
    const { result, calls } = await runYt({
      errors: [ytRefused(), ytRefused()],
    });
    assert.deepEqual(result, failed("unavailable"));
    assert.equal(calls.filter((c) => c.startsWith("refresh")).length, 1);
    assert.ok(!calls.some((c) => /^(mark|record|touch)/.test(c)));
  });

  it("refreshes a nearly expired token first", async () => {
    const { result, calls } = await runYt({
      connection: ytStored({ accessExpiresAt: NOW }),
    });
    assert.equal(result.ok, true);
    assert.deepEqual(calls.slice(0, 3), [
      "refresh refresh-old",
      "save",
      "channels access-new",
    ]);
  });

  for (const code of ["rate_limited", "unavailable", "unknown"] as const) {
    it(`writes nothing when Google is ${code}`, async () => {
      const { result, calls } = await runYt({
        errors: [new YoutubeError("later", code, 500)],
      });
      assert.deepEqual(result, failed("unavailable"));
      assert.ok(!calls.some((c) => /^(refresh|mark|record|touch)/.test(c)));
      assert.equal(logged.length, 1);
      assert.ok(logged[0].includes(code));
      assert.ok(!logged[0].includes("access-old"));
    });
  }

  it("names the fileDetails step when the video call fails unexpectedly", async () => {
    const { result } = await runYt({
      errors: [null, null, new YoutubeError("x", "unknown", 403)],
    });
    assert.deepEqual(result, failed("unavailable"));
    assert.deepEqual(logged, [
      "youtube read failed: videos fileDetails unknown",
    ]);
  });

  it("fails the whole read when a video item is malformed", async () => {
    // fetchVideos throws "unknown" for one bad item; nothing is written.
    const { result, calls } = await runYt({
      errors: [null, null, new YoutubeError("bad item", "unknown", 200)],
    });
    assert.deepEqual(result, failed("unavailable"));
    assert.ok(!calls.some((c) => /^(record|touch)/.test(c)));
  });

  it("refuses a second read within a day, calling nothing", async () => {
    const { result, calls } = await runYt({
      connection: ytStored({ lastReadAt: ago(60_000), accessExpiresAt: NOW }),
    });
    assert.deepEqual(result, failed("read_too_soon"));
    assert.deepEqual(calls, []);
  });

  it("can be told to ignore the daily limit", async () => {
    const { result } = await runYt(
      { connection: ytStored({ lastReadAt: ago(60_000) }) },
      { ignoreDailyLimit: true },
    );
    assert.equal(result.ok, true);
  });

  it("reads nothing without the YouTube scope", async () => {
    const { result, calls } = await runYt({
      connection: ytStored({ scopes: [] }),
    });
    assert.deepEqual(result, failed("missing_scope"));
    assert.deepEqual(calls, []);
  });

  it("says not_connected without a connection", async () => {
    const { result } = await runYt({ connection: null });
    assert.deepEqual(result, failed("not_connected"));
  });

  it("says needs_reconnect for a connection already marked", async () => {
    const { result, calls } = await runYt({
      connection: ytStored({ status: "needs_reconnect" }),
    });
    assert.deepEqual(result, failed("needs_reconnect"));
    assert.deepEqual(calls, []);
  });

  for (const [refusal, reason] of [
    ["no_connection", "not_connected"],
    ["handle_changed", "handle_changed"],
    ["not_verified", "not_verified"],
    ["too_few_to_clear", "too_few_to_clear"],
    ["not_allowed", "unavailable"],
  ] as const) {
    it(`does not count a read the database refused with ${refusal}`, async () => {
      const { result, calls } = await runYt({
        record: { ok: false, reason: refusal },
      });
      assert.deepEqual(result, failed(reason));
      assert.ok(!calls.some((c) => c.startsWith("touch")));
    });
  }
});

// Instagram ---------------------------------------------------------------------

const IG_SCOPES = [
  "instagram_business_basic",
  "instagram_business_manage_insights",
];

function igStored(over: Partial<StoredConnection> = {}): StoredConnection {
  return stored({
    platform: "instagram",
    externalId: "ig-1",
    handle: "bayocooks",
    scopes: IG_SCOPES,
    // One token that is both access and refresh token.
    accessToken: "ig-old",
    refreshToken: "ig-old",
    accessExpiresAt: new Date(NOW.getTime() + 30 * DAY),
    refreshExpiresAt: new Date(NOW.getTime() + 30 * DAY),
    ...over,
  });
}

const IG_ACCOUNT: InstagramAccount = {
  id: "ig-1",
  username: "bayocooks",
  accountType: "BUSINESS",
  followers: 7000,
};

function igMedia(
  daysOld: number,
  over: Partial<InstagramMedia> & { post?: boolean } = {},
): InstagramMedia {
  const { post, ...rest } = over;
  return {
    id: `m-${daysOld}${post ? "-post" : ""}`,
    permalink: "https://www.instagram.com/reel/x/",
    shortcode: "x",
    isReel: !post,
    publishedAt: ago(daysOld * DAY),
    ...rest,
  };
}

type IgScript = {
  connection?: StoredConnection | null;
  account?: InstagramAccount;
  media?: InstagramMedia[];
  /** Views by media id; a missing id gets its position-based default. */
  views?: Record<string, number | null>;
  /** One per data call (account, media, insights), in turn. */
  errors?: (Error | null)[];
  record?: Awaited<ReturnType<InstagramReadDeps["recordConnectedCheck"]>>;
};

function igFakes(script: IgScript = {}) {
  const calls: string[] = [];
  const written: unknown[][] = [];
  const errors = [...(script.errors ?? [])];
  const media = script.media ?? [igMedia(1), igMedia(2)];
  const connection =
    script.connection === undefined ? igStored() : script.connection;
  const next = () => {
    const error = errors.shift();
    if (error) throw error;
  };
  const deps: InstagramReadDeps = {
    readStoredConnection: async () => connection,
    refresh: {
      tiktok: async () => {
        throw new Error("not expected");
      },
      youtube: async () => {
        throw new Error("not expected");
      },
      instagram: async (token) => {
        calls.push(`refresh ${token}`);
        return {
          accessToken: "ig-new",
          refreshToken: "ig-new",
          accessExpiresAt: new Date(NOW.getTime() + 60 * DAY),
          refreshExpiresAt: new Date(NOW.getTime() + 60 * DAY),
          grantedScopes: [],
        };
      },
    },
    saveRefreshedTokens: async () => {
      calls.push("save");
    },
    markNeedsReconnect: async (_userId, _platform, code) => {
      calls.push(`mark ${code}`);
    },
    fetchInstagramAccount: async (token) => {
      calls.push(`account ${token}`);
      next();
      return script.account ?? IG_ACCOUNT;
    },
    listInstagramMedia: async (token, options) => {
      calls.push(`media ${token} ${options.limit}`);
      next();
      return { media, complete: true };
    },
    fetchInstagramInsights: async (token, ids) => {
      calls.push(`insights ${token} ${ids.join(",")}`);
      next();
      const result = new Map<string, InstagramInsights | null>();
      ids.forEach((id, i) => {
        const views =
          script.views && id in script.views ? script.views[id] : (i + 1) * 100;
        result.set(id, {
          views,
          likes: null,
          comments: null,
          shares: null,
        });
      });
      return result;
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

const runIg = (
  script: IgScript = {},
  options?: { ignoreDailyLimit?: boolean },
) => {
  const fake = igFakes(script);
  return readInstagramAudience("creator-1", NOW, options, fake.deps).then(
    (result) => ({ result, ...fake }),
  );
};

const igTouched = `touch creator-1 instagram ${NOW.toISOString()}`;
const noWrite = (calls: string[]) =>
  !calls.some((c) => /^(record|touch)/.test(c));

describe("readInstagramAudience", () => {
  it("records the followers and the views of the Reels, then counts the read", async () => {
    const { result, calls, written } = await runIg();
    assert.deepEqual(result, { ok: true, value: { checkId: "check-1" } });
    // Newest first: m-1 gets 100, m-2 gets 200.
    assert.deepEqual(written, [
      ["creator-1", "instagram", "bayocooks", 7000, [100, 200]],
    ]);
    assert.deepEqual(calls, [
      "account ig-old",
      "media ig-old 25",
      "insights ig-old m-1,m-2",
      "record",
      igTouched,
    ]);
  });

  it("counts the 10 newest Reels of the last 90 days", async () => {
    const media = Array.from({ length: 12 }, (_, i) => igMedia(i + 1));
    const { result, written, calls } = await runIg({
      // Shuffled: order must not matter.
      media: [...media].reverse(),
      views: Object.fromEntries(media.map((m, i) => [m.id, (i + 1) * 10])),
    });
    assert.equal(result.ok, true);
    assert.deepEqual(written[0][4], [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    // Only the 10 are asked about.
    assert.ok(
      calls.includes(
        `insights ig-old ${media
          .slice(0, 10)
          .map((m) => m.id)
          .join(",")}`,
      ),
    );
  });

  it("leaves feed posts out", async () => {
    const { written, calls } = await runIg({
      media: [
        igMedia(1, { post: true }),
        igMedia(2),
        igMedia(3, { post: true }),
      ],
    });
    assert.deepEqual(written[0][4], [100]);
    assert.ok(calls.includes("insights ig-old m-2"));
  });

  it("leaves out a Reel older than 90 days", async () => {
    const { written, calls } = await runIg({
      media: [igMedia(1), igMedia(90), igMedia(91)],
    });
    assert.deepEqual(written[0][4], [100, 200]);
    assert.ok(calls.includes("insights ig-old m-1,m-90"));
  });

  it("leaves out a Reel whose views are unavailable, never counting it as 0", async () => {
    const { result, written } = await runIg({
      media: [igMedia(1), igMedia(2), igMedia(3)],
      views: { "m-1": null, "m-2": 50, "m-3": 60 },
    });
    assert.equal(result.ok, true);
    assert.deepEqual(written[0][4], [50, 60]);
  });

  it("leaves out a Reel whose insights couldn't be had", async () => {
    const fake = igFakes({ media: [igMedia(1), igMedia(2)] });
    const original = fake.deps.fetchInstagramInsights;
    fake.deps.fetchInstagramInsights = async (token, ids) => {
      const map = await original(token, ids);
      map.set("m-1", null);
      return map;
    };
    const result = await readInstagramAudience(
      "creator-1",
      NOW,
      undefined,
      fake.deps,
    );
    assert.equal(result.ok, true);
    assert.deepEqual(fake.written[0][4], [200]);
  });

  it("writes nothing and says unavailable when every Reel's views are missing", async () => {
    const { result, calls } = await runIg({
      views: { "m-1": null, "m-2": null },
    });
    assert.deepEqual(result, failed("unavailable"));
    assert.ok(noWrite(calls));
    assert.equal(logged.length, 1);
    assert.ok(logged[0].includes("instagram read failed"));
  });

  // A read that lost many Reels' views would set the median on a skewed few.
  for (const [asked, usable, writes] of [
    [10, 4, false],
    [10, 5, true],
    [3, 2, true],
    [3, 1, false],
  ] as const) {
    it(`${writes ? "writes" : "refuses"} a read with ${usable} of ${asked} Reels' views`, async () => {
      const media = Array.from({ length: asked }, (_, i) => igMedia(i + 1));
      const { result, written, calls } = await runIg({
        media,
        views: Object.fromEntries(
          media.map((m, i) => [m.id, i < usable ? (i + 1) * 10 : null]),
        ),
      });
      if (writes) {
        assert.equal(result.ok, true);
        assert.equal((written[0][4] as number[]).length, usable);
      } else {
        assert.deepEqual(result, failed("unavailable"));
        assert.ok(noWrite(calls));
      }
    });
  }

  it("caps a view count at what the column holds", async () => {
    const { written } = await runIg({
      media: [igMedia(1)],
      views: { "m-1": 3_000_000_000 },
    });
    assert.deepEqual(written[0][4], [2_147_483_647]);
  });

  it("still writes the check with fewer than 5 Reels", async () => {
    const { result, written, calls } = await runIg({
      media: [igMedia(1), igMedia(2, { post: true })],
    });
    assert.equal(result.ok, true);
    assert.deepEqual(written[0][4], [100]);
    assert.ok(calls.includes(igTouched));
  });

  it("writes a check with no views when there are no recent Reels, asking for no insights", async () => {
    const { result, written, calls } = await runIg({
      media: [igMedia(200), igMedia(1, { post: true })],
    });
    assert.equal(result.ok, true);
    assert.deepEqual(written[0][4], []);
    assert.ok(!calls.some((c) => c.startsWith("insights")));
  });

  it("writes nothing when the account shows no follower count", async () => {
    const { result, calls } = await runIg({
      account: { ...IG_ACCOUNT, followers: null },
    });
    assert.deepEqual(result, failed("no_follower_count"));
    assert.ok(!calls.some((c) => /^(media|insights|record|touch)/.test(c)));
  });

  it("never writes a check without a username", async () => {
    const { result, calls } = await runIg({
      account: { ...IG_ACCOUNT, username: null },
    });
    assert.deepEqual(result, failed("unavailable"));
    assert.ok(noWrite(calls));
  });

  it("writes nothing when the account's username is no longer the verified handle", async () => {
    const { result, calls } = await runIg({
      account: { ...IG_ACCOUNT, username: "renamed" },
    });
    assert.deepEqual(result, failed("not_verified"));
    assert.ok(!calls.some((c) => /^(media|insights|record|touch)/.test(c)));
  });

  it("compares the username without regard to case", async () => {
    const { result } = await runIg({
      account: { ...IG_ACCOUNT, username: "BayoCooks" },
    });
    assert.equal(result.ok, true);
  });

  it("refreshes once and retries when Instagram rejects an unexpired token", async () => {
    const { result, calls } = await runIg({
      errors: [null, new InstagramError("no", "refused", 400)],
    });
    assert.equal(result.ok, true);
    assert.deepEqual(calls, [
      "account ig-old",
      "media ig-old 25",
      "refresh ig-old",
      "save",
      "account ig-new",
      "media ig-new 25",
      "insights ig-new m-1,m-2",
      "record",
      igTouched,
    ]);
  });

  it("marks the connection when that refresh is refused too", async () => {
    const fake = igFakes({
      errors: [new InstagramError("no", "refused", 400)],
    });
    fake.deps.refresh.instagram = async () => {
      throw new InstagramError("no", "refused", 400);
    };
    const result = await readInstagramAudience(
      "creator-1",
      NOW,
      undefined,
      fake.deps,
    );
    assert.deepEqual(result, failed("needs_reconnect"));
    assert.ok(fake.calls.some((c) => c.startsWith("mark")));
    assert.ok(noWrite(fake.calls));
  });

  it("gives up, marking nothing, when the retry is refused as well", async () => {
    const { result, calls } = await runIg({
      errors: [
        new InstagramError("no", "refused", 400),
        null,
        null,
        new InstagramError("no", "refused", 400),
      ],
    });
    assert.deepEqual(result, failed("unavailable"));
    assert.equal(calls.filter((c) => c.startsWith("refresh")).length, 1);
    assert.ok(!calls.some((c) => /^(mark|record|touch)/.test(c)));
  });

  for (const code of ["rate_limited", "unavailable", "unknown"] as const) {
    for (const at of [0, 1, 2]) {
      it(`writes nothing and marks nothing when Instagram is ${code} (call ${at})`, async () => {
        const errors: (Error | null)[] = [null, null, null];
        errors[at] = new InstagramError("later", code, 500);
        const { result, calls } = await runIg({ errors });
        assert.deepEqual(result, failed("unavailable"));
        assert.ok(!calls.some((c) => /^(refresh|mark|record|touch)/.test(c)));
        assert.equal(logged.length, 1);
        assert.ok(logged[0].includes(code));
        assert.ok(!logged[0].includes("ig-old"));
      });
    }
  }

  it("asks the creator to reconnect when every Reel's insights are not permitted", async () => {
    const { result, calls } = await runIg({
      errors: [null, null, new InstagramError("denied", "permission", 400)],
    });
    assert.deepEqual(result, failed("missing_scope"));
    assert.ok(!calls.some((c) => /^(refresh|mark|record|touch)/.test(c)));
  });

  it("reads nothing without the insights permission on the connection", async () => {
    const { result, calls } = await runIg({
      connection: igStored({ scopes: ["instagram_business_basic"] }),
    });
    assert.deepEqual(result, failed("missing_scope"));
    assert.deepEqual(calls, []);
  });

  it("refuses a second read within a day, calling nothing", async () => {
    const { result, calls } = await runIg({
      connection: igStored({ lastReadAt: ago(60_000) }),
    });
    assert.deepEqual(result, failed("read_too_soon"));
    assert.deepEqual(calls, []);
  });

  it("can be told to ignore the daily limit", async () => {
    const { result } = await runIg(
      { connection: igStored({ lastReadAt: ago(60_000) }) },
      { ignoreDailyLimit: true },
    );
    assert.equal(result.ok, true);
  });

  it("says not_connected without a connection", async () => {
    const { result } = await runIg({ connection: null });
    assert.deepEqual(result, failed("not_connected"));
  });

  it("says needs_reconnect for a connection already marked", async () => {
    const { result, calls } = await runIg({
      connection: igStored({ status: "needs_reconnect" }),
    });
    assert.deepEqual(result, failed("needs_reconnect"));
    assert.deepEqual(calls, []);
  });

  for (const [refusal, reason] of [
    ["no_connection", "not_connected"],
    ["handle_changed", "handle_changed"],
    ["not_verified", "not_verified"],
    ["too_few_to_clear", "too_few_to_clear"],
    ["not_allowed", "unavailable"],
  ] as const) {
    it(`does not count a read the database refused with ${refusal}`, async () => {
      const { result, calls } = await runIg({
        record: { ok: false, reason: refusal },
      });
      assert.deepEqual(result, failed(reason));
      assert.ok(!calls.some((c) => c.startsWith("touch")));
    });
  }
});
