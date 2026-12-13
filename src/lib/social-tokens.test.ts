import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { SocialCryptoError } from "./social-crypto.ts";
import type {
  ProviderTokens,
  SocialPlatform,
  StoredConnection,
} from "./social-rows.ts";
import {
  connectedAccessToken,
  REFRESH_LEAD_MS,
  type TokenDeps,
} from "./social-tokens.ts";
import { InstagramError } from "./instagram.ts";
import { TikTokError } from "./tiktok.ts";
import { YoutubeError } from "./youtube.ts";

const NOW = new Date("2026-12-11T12:00:00Z");
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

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

// Each case runs for both platforms, with that platform's own error class.
const PLATFORMS: Record<
  SocialPlatform,
  (code: "refused" | "rate_limited" | "unavailable" | "unknown") => Error
> = {
  tiktok: (code) => new TikTokError("no", code, code === "refused" ? 400 : 503),
  youtube: (code) =>
    new YoutubeError("no", code, code === "refused" ? 400 : 503),
  instagram: (code) =>
    new InstagramError("no", code, code === "refused" ? 400 : 503),
};

function baseStored(over: Partial<StoredConnection> = {}): StoredConnection {
  return {
    userId: "creator-1",
    platform: "tiktok",
    externalId: "open-1",
    handle: "bayocooks",
    scopes: ["user.info.basic", "video.list"],
    status: "connected",
    accessToken: "access-old",
    refreshToken: "refresh-old",
    accessExpiresAt: minutes(60),
    refreshExpiresAt: minutes(60 * 24 * 30),
    lastReadAt: null,
    ...over,
  };
}

const NEW_TOKENS: ProviderTokens = {
  accessToken: "access-new",
  refreshToken: "refresh-new",
  accessExpiresAt: minutes(60 * 24),
  refreshExpiresAt: minutes(60 * 24 * 365),
  grantedScopes: ["user.info.basic", "video.list"],
};

type Script = {
  /** What each read of the stored connection finds; the last one repeats. */
  reads?: (StoredConnection | null | Error)[];
  refresh?: ProviderTokens | Error;
  save?: Error;
};

function baseFakes(script: Script, platform: SocialPlatform) {
  const calls: string[] = [];
  const reads = script.reads ?? [baseStored({ platform })];
  let read = 0;
  const marked: Date[] = [];
  const refreshedBy: SocialPlatform[] = [];
  const deps: TokenDeps = {
    readStoredConnection: async (userId, platform) => {
      calls.push(`read ${userId} ${platform}`);
      const next = reads[Math.min(read++, reads.length - 1)];
      if (next instanceof Error) throw next;
      return next;
    },
    refresh: {
      tiktok: async (token) => {
        refreshedBy.push("tiktok");
        calls.push(`refresh ${token}`);
        const next = script.refresh ?? NEW_TOKENS;
        if (next instanceof Error) throw next;
        return next;
      },
      youtube: async (token) => {
        refreshedBy.push("youtube");
        calls.push(`refresh ${token}`);
        const next = script.refresh ?? NEW_TOKENS;
        if (next instanceof Error) throw next;
        return next;
      },
      instagram: async (token) => {
        refreshedBy.push("instagram");
        calls.push(`refresh ${token}`);
        const next = script.refresh ?? NEW_TOKENS;
        if (next instanceof Error) throw next;
        return next;
      },
    },
    saveRefreshedTokens: async (_userId, _platform, access, refresh) => {
      calls.push(`save ${access} ${refresh}`);
      if (script.save) throw script.save;
    },
    markNeedsReconnect: async (_userId, _platform, code, seen) => {
      calls.push(`mark ${code}`);
      marked.push(seen);
    },
  };
  return { deps, calls, marked, refreshedBy };
}

for (const platform of ["tiktok", "youtube"] as const) {
  const stored = (over: Partial<StoredConnection> = {}) =>
    baseStored({ platform, ...over });
  const fakes = (script: Script = {}) => baseFakes(script, platform);
  const access = (
    userId: string,
    now: Date,
    deps: TokenDeps,
    options?: { rejectedToken?: string },
  ) => connectedAccessToken(userId, platform, now, deps, options);
  const read = `read creator-1 ${platform}`;

  describe(`connectedAccessToken (${platform})`, () => {
    it("uses the stored token while 5 minutes or more remain", async () => {
      const connection = stored({ accessExpiresAt: minutes(5) });
      const { deps, calls } = fakes({ reads: [connection] });
      assert.deepEqual(await access("creator-1", NOW, deps), {
        ok: true,
        accessToken: "access-old",
        connection,
      });
      assert.deepEqual(calls, [read]);
    });

    it("refreshes and stores the new pair under 5 minutes", async () => {
      const { deps, calls } = fakes({
        reads: [stored({ accessExpiresAt: minutes(4) })],
      });
      const result = await access("creator-1", NOW, deps);
      assert.ok(result.ok);
      assert.equal(result.accessToken, "access-new");
      assert.equal(result.connection.refreshToken, "refresh-new");
      assert.deepEqual(result.connection.scopes, [
        "user.info.basic",
        "video.list",
      ]);
      assert.deepEqual(calls, [
        read,
        "refresh refresh-old",
        "save access-new refresh-new",
      ]);
    });

    it("refreshes an unexpired token that TikTok has rejected", async () => {
      const { deps, calls } = fakes();
      const result = await access("creator-1", NOW, deps, {
        rejectedToken: "access-old",
      });
      assert.ok(result.ok);
      assert.equal(result.accessToken, "access-new");
      assert.equal(calls[1], "refresh refresh-old");
    });

    it("does not refresh when the rejected token has already been replaced", async () => {
      const { deps, calls } = fakes({
        reads: [stored({ accessToken: "access-other" })],
      });
      const result = await access("creator-1", NOW, deps, {
        rejectedToken: "access-old",
      });
      assert.ok(result.ok);
      assert.equal(result.accessToken, "access-other");
      assert.deepEqual(calls, [read]);
    });

    it("says not_connected when there is no connection", async () => {
      const { deps, calls } = fakes({ reads: [null] });
      assert.deepEqual(await access("creator-1", NOW, deps), {
        ok: false,
        reason: "not_connected",
      });
      assert.deepEqual(calls, [read]);
    });

    it("does not call TikTok for a connection that needs reconnecting", async () => {
      const { deps, calls } = fakes({
        reads: [
          stored({ status: "needs_reconnect", accessExpiresAt: minutes(0) }),
        ],
      });
      assert.deepEqual(await access("creator-1", NOW, deps), {
        ok: false,
        reason: "needs_reconnect",
      });
      assert.deepEqual(calls, [read]);
    });

    it("marks the connection when a refresh is refused", async () => {
      const connection = stored({ accessExpiresAt: minutes(1) });
      const { deps, calls, marked } = fakes({
        reads: [connection],
        refresh: PLATFORMS[platform]("refused"),
      });
      assert.deepEqual(await access("creator-1", NOW, deps), {
        ok: false,
        reason: "needs_reconnect",
      });
      assert.deepEqual(calls, [
        read,
        "refresh refresh-old",
        read,
        "mark refresh_refused",
      ]);
      assert.deepEqual(marked, [minutes(1)]);
    });

    // The database changes the row only while it still has this expiry, so the
    // value must be the one seen before TikTok was asked, not a later read's.
    it("marks against the expiry it saw before asking TikTok", async () => {
      const { deps, marked } = fakes({
        reads: [
          stored({ accessExpiresAt: minutes(1) }),
          stored({ accessExpiresAt: minutes(60 * 24) }),
        ],
        refresh: PLATFORMS[platform]("refused"),
      });
      await access("creator-1", NOW, deps);
      assert.deepEqual(marked, [minutes(1)]);
    });

    it("uses the stored token when another process had already refreshed", async () => {
      const { deps, calls } = fakes({
        reads: [
          stored({ accessExpiresAt: minutes(1) }),
          stored({
            accessToken: "access-theirs",
            refreshToken: "refresh-theirs",
          }),
        ],
        refresh: PLATFORMS[platform]("refused"),
      });
      const result = await access("creator-1", NOW, deps);
      assert.ok(result.ok);
      assert.equal(result.accessToken, "access-theirs");
      assert.deepEqual(calls, [read, "refresh refresh-old", read]);
    });

    it("says not_connected when the creator disconnected before a refusal", async () => {
      const { deps, calls } = fakes({
        reads: [stored({ accessExpiresAt: minutes(1) }), null],
        refresh: PLATFORMS[platform]("refused"),
      });
      assert.deepEqual(await access("creator-1", NOW, deps), {
        ok: false,
        reason: "not_connected",
      });
      assert.ok(!calls.some((call) => call.startsWith("mark")));
    });

    for (const code of ["rate_limited", "unavailable", "unknown"] as const) {
      it(`marks nothing when a refresh is ${code}`, async () => {
        const { deps, calls } = fakes({
          reads: [stored({ accessExpiresAt: minutes(1) })],
          refresh: PLATFORMS[platform](code),
        });
        assert.deepEqual(await access("creator-1", NOW, deps), {
          ok: false,
          reason: "unavailable",
        });
        assert.deepEqual(calls, [read, "refresh refresh-old"]);
      });
    }

    it("marks the connection when the refresh token has expired", async () => {
      const { deps, calls, marked } = fakes({
        reads: [
          stored({
            accessExpiresAt: minutes(-60),
            refreshExpiresAt: minutes(0),
          }),
        ],
      });
      assert.deepEqual(await access("creator-1", NOW, deps), {
        ok: false,
        reason: "needs_reconnect",
      });
      assert.deepEqual(calls, [read, "mark refresh_expired"]);
      assert.deepEqual(marked, [minutes(-60)]);
    });

    it("says not_connected when the creator disconnected during the refresh", async () => {
      const { deps } = fakes({
        reads: [stored({ accessExpiresAt: minutes(1) }), null],
        save: new Error("save refreshed tokens failed (P0001)"),
      });
      assert.deepEqual(await access("creator-1", NOW, deps), {
        ok: false,
        reason: "not_connected",
      });
    });

    it("says unavailable when the new pair can't be stored", async () => {
      const { deps, calls } = fakes({
        reads: [stored({ accessExpiresAt: minutes(1) })],
        save: new Error("save refreshed tokens failed (08006)"),
      });
      assert.deepEqual(await access("creator-1", NOW, deps), {
        ok: false,
        reason: "unavailable",
      });
      assert.ok(!calls.some((call) => call.startsWith("mark")));
      assert.equal(logged.length, 1);
      assert.doesNotMatch(logged[0], /access-|refresh-(old|new)/);
    });

    it("says unavailable, marking nothing, when a stored token can't be opened", async () => {
      const { deps, calls } = fakes({
        reads: [new SocialCryptoError("The stored token could not be opened")],
      });
      assert.deepEqual(await access("creator-1", NOW, deps), {
        ok: false,
        reason: "unavailable",
      });
      assert.deepEqual(calls, [read]);
    });

    it("lets a database failure through", async () => {
      const { deps } = fakes({
        reads: [new Error("read social connection failed (08006)")],
      });
      await assert.rejects(
        access("creator-1", NOW, deps),
        /read social connection failed/,
      );
    });

    it("refreshes through this platform's own refresher and no other", async () => {
      const { deps, refreshedBy } = fakes({
        reads: [stored({ accessExpiresAt: minutes(1) })],
      });
      await access("creator-1", NOW, deps);
      assert.deepEqual(refreshedBy, [platform]);
    });

    it("stores the refreshed pair for this platform", async () => {
      let saved: unknown[] = [];
      const { deps } = fakes({
        reads: [stored({ accessExpiresAt: minutes(1) })],
      });
      deps.saveRefreshedTokens = async (...args) => {
        saved = args;
      };
      await access("creator-1", NOW, deps);
      assert.deepEqual(saved, [
        "creator-1",
        platform,
        "access-new",
        "refresh-new",
        NEW_TOKENS.accessExpiresAt,
        NEW_TOKENS.refreshExpiresAt,
      ]);
    });

    it("lets an error that isn't the provider's through", async () => {
      const { deps, calls } = fakes({
        reads: [stored({ accessExpiresAt: minutes(1) })],
        refresh: new Error("boom"),
      });
      await assert.rejects(access("creator-1", NOW, deps), /boom/);
      assert.ok(!calls.some((call) => call.startsWith("mark")));
    });
  });
}

describe("refresh lead times", () => {
  it("is 5 minutes for TikTok and YouTube and 7 days for Instagram", () => {
    assert.equal(REFRESH_LEAD_MS.tiktok, 5 * 60_000);
    assert.equal(REFRESH_LEAD_MS.youtube, 5 * 60_000);
    assert.equal(REFRESH_LEAD_MS.instagram, 7 * 24 * 60 * 60_000);
  });

  for (const platform of ["tiktok", "youtube"] as const) {
    it(`${platform}: 6 minutes left is used, 4 minutes left is refreshed`, async () => {
      const six = baseFakes(
        { reads: [baseStored({ platform, accessExpiresAt: minutes(6) })] },
        platform,
      );
      const used = await connectedAccessToken(
        "creator-1",
        platform,
        NOW,
        six.deps,
      );
      assert.ok(used.ok);
      assert.equal(used.accessToken, "access-old");
      assert.deepEqual(six.refreshedBy, []);

      const four = baseFakes(
        { reads: [baseStored({ platform, accessExpiresAt: minutes(4) })] },
        platform,
      );
      const refreshed = await connectedAccessToken(
        "creator-1",
        platform,
        NOW,
        four.deps,
      );
      assert.ok(refreshed.ok);
      assert.equal(refreshed.accessToken, "access-new");
    });
  }
});

// Instagram has no refresh token: the long-lived token is refreshed with
// itself, so both expiries are the same instant and the token must be at least
// 24 hours old (Meta) and not expired.
describe("connectedAccessToken (instagram)", () => {
  const days = (n: number) => minutes(n * 24 * 60);
  const stored = (
    accessExpiresAt: Date,
    over: Partial<StoredConnection> = {},
  ) =>
    baseStored({
      platform: "instagram",
      scopes: [
        "instagram_business_basic",
        "instagram_business_manage_insights",
      ],
      accessToken: "ig-old",
      refreshToken: "ig-old",
      accessExpiresAt,
      refreshExpiresAt: accessExpiresAt,
      ...over,
    });
  const fakes = (script: Script = {}) => baseFakes(script, "instagram");
  const access = (deps: TokenDeps, options?: { rejectedToken?: string }) =>
    connectedAccessToken("creator-1", "instagram", NOW, deps, options);
  const read = "read creator-1 instagram";
  const IG_NEW: ProviderTokens = {
    accessToken: "ig-new",
    refreshToken: "ig-new",
    accessExpiresAt: days(60),
    refreshExpiresAt: days(60),
    grantedScopes: [],
  };

  it("uses a token with 8 days left", async () => {
    const connection = stored(days(8));
    const { deps, calls } = fakes({ reads: [connection] });
    assert.deepEqual(await access(deps), {
      ok: true,
      accessToken: "ig-old",
      connection,
    });
    assert.deepEqual(calls, [read]);
  });

  it("refreshes a token with 6 days left with itself and stores the new one", async () => {
    const { deps, calls } = fakes({
      reads: [stored(days(6))],
      refresh: IG_NEW,
    });
    const result = await access(deps);
    assert.ok(result.ok);
    assert.equal(result.accessToken, "ig-new");
    assert.equal(result.connection.refreshToken, "ig-new");
    assert.deepEqual(calls, [read, "refresh ig-old", "save ig-new ig-new"]);
  });

  it("keeps the stored scopes when the refresh returns none", async () => {
    const { deps } = fakes({ reads: [stored(days(6))], refresh: IG_NEW });
    const result = await access(deps);
    assert.ok(result.ok);
    assert.deepEqual(result.connection.scopes, [
      "instagram_business_basic",
      "instagram_business_manage_insights",
    ]);
  });

  it("marks an expired token needs_reconnect without calling Instagram", async () => {
    const { deps, calls, marked } = fakes({ reads: [stored(days(-1))] });
    assert.deepEqual(await access(deps), {
      ok: false,
      reason: "needs_reconnect",
    });
    assert.deepEqual(calls, [read, "mark refresh_expired"]);
    assert.deepEqual(marked, [days(-1)]);
  });

  it("marks a refused refresh of the stored token", async () => {
    const { deps, calls, marked } = fakes({
      reads: [stored(days(6))],
      refresh: PLATFORMS.instagram("refused"),
    });
    assert.deepEqual(await access(deps), {
      ok: false,
      reason: "needs_reconnect",
    });
    assert.deepEqual(calls, [
      read,
      "refresh ig-old",
      read,
      "mark refresh_refused",
    ]);
    assert.deepEqual(marked, [days(6)]);
  });

  it("uses the token another process already stored after a refusal", async () => {
    const { deps, calls } = fakes({
      reads: [
        stored(days(6)),
        stored(days(60), {
          accessToken: "ig-theirs",
          refreshToken: "ig-theirs",
        }),
      ],
      refresh: PLATFORMS.instagram("refused"),
    });
    const result = await access(deps);
    assert.ok(result.ok);
    assert.equal(result.accessToken, "ig-theirs");
    assert.ok(!calls.some((call) => call.startsWith("mark")));
  });

  // The token is still valid for up to 7 days after the lead window opens, so
  // an outage doesn't take it away.
  for (const code of ["rate_limited", "unavailable", "unknown"] as const) {
    it(`uses the stored token, marking nothing, when a refresh is ${code}`, async () => {
      const connection = stored(days(6));
      const { deps, calls } = fakes({
        reads: [connection],
        refresh: PLATFORMS.instagram(code),
      });
      assert.deepEqual(await access(deps), {
        ok: true,
        accessToken: "ig-old",
        connection,
      });
      assert.deepEqual(calls, [read, "refresh ig-old"]);
      assert.equal(logged.length, 1);
      assert.match(logged[0], new RegExp(`instagram.*${code}`));
    });

    it(`marks refresh_expired without refreshing again when ${code} comes after the token expired`, async () => {
      const { deps, calls } = fakes({
        reads: [stored(days(-1))],
        refresh: PLATFORMS.instagram(code),
      });
      assert.deepEqual(await access(deps), {
        ok: false,
        reason: "needs_reconnect",
      });
      assert.deepEqual(calls, [read, "mark refresh_expired"]);
    });

    it(`is unavailable when ${code} comes for a token Instagram rejected`, async () => {
      const { deps } = fakes({
        reads: [stored(days(6))],
        refresh: PLATFORMS.instagram(code),
      });
      assert.deepEqual(await access(deps, { rejectedToken: "ig-old" }), {
        ok: false,
        reason: "unavailable",
      });
    });

    it(`uses a token with a minute left when a refresh is ${code}`, async () => {
      const connection = stored(minutes(1));
      const { deps } = fakes({
        reads: [connection],
        refresh: PLATFORMS.instagram(code),
      });
      const result = await access(deps);
      assert.ok(result.ok);
      assert.equal(result.accessToken, "ig-old");
    });
  }

  it("treats just over 59 days left as too new and just under as old enough", async () => {
    const left = (ms: number) => new Date(NOW.getTime() + ms);
    const day = 24 * 3_600_000;
    const over = fakes({ reads: [stored(left(59 * day + 1000))] });
    assert.deepEqual(await access(over.deps, { rejectedToken: "ig-old" }), {
      ok: false,
      reason: "unavailable",
    });
    assert.deepEqual(over.calls, [read]);

    const under = fakes({
      reads: [stored(left(59 * day - 1000))],
      refresh: IG_NEW,
    });
    const result = await access(under.deps, { rejectedToken: "ig-old" });
    assert.ok(result.ok);
    assert.equal(result.accessToken, "ig-new");
  });

  // Meta refuses a token under 24 hours old, and the error is unconfirmed, so
  // a token that new is never sent, whatever asked for the refresh.
  it("never refreshes a token under 24 hours old, even one Instagram rejected", async () => {
    const issuedHourAgo = new Date(
      NOW.getTime() + 60 * 24 * 3_600_000 - 3_600_000,
    );
    const { deps, calls } = fakes({ reads: [stored(issuedHourAgo)] });
    assert.deepEqual(await access(deps, { rejectedToken: "ig-old" }), {
      ok: false,
      reason: "unavailable",
    });
    assert.deepEqual(calls, [read]);
  });

  it("refreshes a rejected token that is over 24 hours old", async () => {
    const twoDaysOld = days(58);
    const { deps, calls } = fakes({
      reads: [stored(twoDaysOld)],
      refresh: IG_NEW,
    });
    const result = await access(deps, { rejectedToken: "ig-old" });
    assert.ok(result.ok);
    assert.equal(result.accessToken, "ig-new");
    assert.equal(calls[1], "refresh ig-old");
  });
});
