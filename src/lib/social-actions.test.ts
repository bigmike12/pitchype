import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";

import {
  READERS,
  disconnectSocial,
  isSocialPlatform,
  readAudienceQuietly,
  type DisconnectDeps,
} from "./social-actions.ts";
import { SocialCryptoError } from "./social-crypto.ts";
import type { StoredConnection } from "./social-rows.ts";
import { TikTokError } from "./tiktok.ts";
import { YoutubeError } from "./youtube.ts";

const NOW = new Date("2026-12-11T12:00:00Z");
const HOUR = 60 * 60_000;
const later = (ms: number) => new Date(NOW.getTime() + ms);

const stored = (
  overrides: Partial<StoredConnection> = {},
): StoredConnection => ({
  userId: "creator-1",
  platform: "tiktok",
  externalId: "open-1",
  handle: "ada",
  scopes: [],
  status: "connected",
  accessToken: "access-token-1",
  refreshToken: "refresh-token-1",
  accessExpiresAt: later(HOUR),
  refreshExpiresAt: later(24 * HOUR),
  lastReadAt: null,
  ...overrides,
});

function fakes(
  overrides: {
    connection?: StoredConnection | null | Error;
    refresh?: Error;
    revoke?: Error;
    remove?: Error;
  } = {},
) {
  const calls: unknown[][] = [];
  const revoker = (platform: string) => async (token: string) => {
    calls.push(["revokeAccess", platform, token]);
    if (overrides.revoke) throw overrides.revoke;
  };
  const deps: DisconnectDeps = {
    readStoredConnection: async (_userId, platform) => {
      if (overrides.connection instanceof Error) throw overrides.connection;
      return overrides.connection === undefined
        ? stored({ platform })
        : overrides.connection;
    },
    refresh: {
      tiktok: async () => {
        calls.push(["refreshTokens"]);
        if (overrides.refresh) throw overrides.refresh;
        throw new Error("not expected");
      },
      youtube: async () => {
        calls.push(["refreshTokens"]);
        if (overrides.refresh) throw overrides.refresh;
        throw new Error("not expected");
      },
      instagram: async () => {
        calls.push(["refreshTokens"]);
        if (overrides.refresh) throw overrides.refresh;
        throw new Error("not expected");
      },
    },
    saveRefreshedTokens: async () => {
      calls.push(["saveRefreshedTokens"]);
    },
    revokeAccess: {
      tiktok: revoker("tiktok"),
      youtube: revoker("youtube"),
      instagram: revoker("instagram"),
    },
    disconnectSocialConnection: async (userId, platform) => {
      calls.push(["delete", userId, platform]);
      if (overrides.remove) throw overrides.remove;
    },
  };
  return { calls, deps };
}

function captureLog(t: TestContext) {
  const lines: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  });
  return lines;
}

const DELETE = ["delete", "creator-1", "tiktok"];

describe("disconnectSocial", () => {
  it("withdraws the access at TikTok, then deletes the connection", async () => {
    const { deps, calls } = fakes();
    await disconnectSocial("creator-1", "tiktok", NOW, deps);
    assert.deepEqual(calls, [
      ["revokeAccess", "tiktok", "access-token-1"],
      DELETE,
    ]);
  });

  it("withdraws the access at Google for a YouTube connection", async () => {
    const { deps, calls } = fakes();
    await disconnectSocial("creator-1", "youtube", NOW, deps);
    assert.deepEqual(calls, [
      ["revokeAccess", "youtube", "access-token-1"],
      ["delete", "creator-1", "youtube"],
    ]);
  });

  it("deletes an Instagram connection's tokens; there is nothing to tell Instagram", async () => {
    // A token with weeks left isn't refreshed first.
    const { deps, calls } = fakes({
      connection: stored({
        platform: "instagram",
        accessExpiresAt: later(30 * 24 * HOUR),
      }),
    });
    await disconnectSocial("creator-1", "instagram", NOW, deps);
    assert.deepEqual(calls, [
      ["revokeAccess", "instagram", "access-token-1"],
      ["delete", "creator-1", "instagram"],
    ]);
  });

  it("deletes the connection when TikTok can't be told", async (t) => {
    const lines = captureLog(t);
    const { deps, calls } = fakes({
      revoke: new TikTokError("TikTok is unavailable", "unavailable", 503),
    });
    await disconnectSocial("creator-1", "tiktok", NOW, deps);
    assert.deepEqual(calls.at(-1), DELETE);
    assert.ok(!lines.join("\n").includes("access-token-1"));
  });

  it("deletes the YouTube connection when Google can't be told", async (t) => {
    const lines = captureLog(t);
    const { deps, calls } = fakes({
      revoke: new YoutubeError("Google is unavailable", "unavailable", 503),
    });
    await disconnectSocial("creator-1", "youtube", NOW, deps);
    assert.deepEqual(calls.at(-1), ["delete", "creator-1", "youtube"]);
    assert.deepEqual(lines, ["youtube disconnect failed: revoke unavailable"]);
  });

  it("deletes the connection when the tokens can't be opened", async (t) => {
    captureLog(t);
    for (const connection of [
      new SocialCryptoError("could not open"),
      new Error("anything else"),
    ]) {
      const { deps, calls } = fakes({ connection });
      await disconnectSocial("creator-1", "tiktok", NOW, deps);
      assert.deepEqual(calls, [DELETE]);
    }
  });

  it("deletes a connection that needs reconnecting without calling the platform", async () => {
    for (const platform of ["tiktok", "youtube"] as const) {
      const { deps, calls } = fakes({
        connection: stored({ platform, status: "needs_reconnect" }),
      });
      await disconnectSocial("creator-1", platform, NOW, deps);
      assert.deepEqual(calls, [["delete", "creator-1", platform]]);
    }
  });

  // The deps have no way to mark a connection: one that is being deleted must
  // not be marked "needs reconnect" (and its owner told) on the way out.
  it("deletes without marking anything when the refresh is refused", async (t) => {
    captureLog(t);
    const { deps, calls } = fakes({
      connection: stored({ accessExpiresAt: later(-HOUR) }),
      refresh: new TikTokError("TikTok refused the request", "refused", 400),
    });
    await disconnectSocial("creator-1", "tiktok", NOW, deps);
    assert.deepEqual(calls, [["refreshTokens"], DELETE]);
  });

  it("fails when the connection can't be deleted", async () => {
    const { deps } = fakes({ remove: new Error("disconnect failed (XX000)") });
    await assert.rejects(disconnectSocial("creator-1", "tiktok", NOW, deps));
  });
});

describe("readAudienceQuietly", () => {
  it("passes on whether the daily limit applies", async () => {
    for (const options of [{}, { ignoreDailyLimit: true }]) {
      let passed: unknown;
      const wrote = await readAudienceQuietly(
        "creator-1",
        "tiktok",
        options,
        async (...args) => {
          passed = args[2];
          return { ok: true, value: { checkId: "check-1" } };
        },
      );
      assert.equal(wrote, true);
      assert.deepEqual(passed, options);
    }
  });

  it("answers false and logs the platform and reason when the read is refused", async (t) => {
    const lines = captureLog(t);
    const wrote = await readAudienceQuietly(
      "creator-1",
      "youtube",
      {},
      async () => ({ ok: false, reason: "quota" }),
    );
    assert.equal(wrote, false);
    assert.deepEqual(lines, ["youtube read failed: quiet quota"]);
  });

  it("logs nothing when there is no connection or it was read today", async (t) => {
    const lines = captureLog(t);
    for (const reason of ["not_connected", "read_too_soon"] as const) {
      const wrote = await readAudienceQuietly(
        "creator-1",
        "tiktok",
        {},
        async () => ({ ok: false, reason }),
      );
      assert.equal(wrote, false);
    }
    assert.deepEqual(lines, []);
  });

  it("never throws, and never logs an error's words", async (t) => {
    const lines = captureLog(t);
    const wrote = await readAudienceQuietly(
      "creator-1",
      "tiktok",
      {},
      async () => {
        throw new Error("row quoting access-token-1");
      },
    );
    assert.equal(wrote, false);
    assert.deepEqual(lines, ["tiktok read failed: quiet Error"]);
  });
});

describe("isSocialPlatform and READERS", () => {
  it("accepts exactly the platforms that can connect", () => {
    for (const platform of ["tiktok", "youtube", "instagram"]) {
      assert.equal(isSocialPlatform(platform), true);
    }
    for (const value of [
      "",
      "x",
      "TikTok",
      "toString",
      "__proto__",
      "constructor",
    ]) {
      assert.equal(isSocialPlatform(value), false);
    }
  });

  it("has a reader of its own for each platform", () => {
    const readers = new Set(Object.values(READERS));
    assert.equal(readers.size, 3);
    assert.deepEqual(Object.keys(READERS).sort(), [
      "instagram",
      "tiktok",
      "youtube",
    ]);
  });

  it("never gives Instagram the TikTok reader", () => {
    assert.notEqual(READERS.instagram, READERS.tiktok);
    assert.notEqual(READERS.instagram, READERS.youtube);
  });
});
