import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";

import {
  disconnectTiktok,
  readTiktokQuietly,
  type DisconnectDeps,
} from "./social-actions.ts";
import { SocialCryptoError } from "./social-crypto.ts";
import type { StoredConnection } from "./social-rows.ts";
import { TikTokError } from "./tiktok.ts";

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
  const deps: DisconnectDeps = {
    readStoredConnection: async () => {
      if (overrides.connection instanceof Error) throw overrides.connection;
      return overrides.connection === undefined
        ? stored()
        : overrides.connection;
    },
    refresh: {
      tiktok: async () => {
        calls.push(["refreshTokens"]);
        if (overrides.refresh) throw overrides.refresh;
        throw new Error("not expected");
      },
      youtube: async () => {
        throw new Error("not expected");
      },
    },
    saveRefreshedTokens: async () => {
      calls.push(["saveRefreshedTokens"]);
    },
    revokeAccess: async (token) => {
      calls.push(["revokeAccess", token]);
      if (overrides.revoke) throw overrides.revoke;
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

describe("disconnectTiktok", () => {
  it("withdraws the access at TikTok, then deletes the connection", async () => {
    const { deps, calls } = fakes();
    await disconnectTiktok("creator-1", NOW, deps);
    assert.deepEqual(calls, [["revokeAccess", "access-token-1"], DELETE]);
  });

  it("deletes the connection when TikTok can't be told", async (t) => {
    const lines = captureLog(t);
    const { deps, calls } = fakes({
      revoke: new TikTokError("TikTok is unavailable", "unavailable", 503),
    });
    await disconnectTiktok("creator-1", NOW, deps);
    assert.deepEqual(calls.at(-1), DELETE);
    assert.ok(!lines.join("\n").includes("access-token-1"));
  });

  it("deletes the connection when the tokens can't be opened", async (t) => {
    captureLog(t);
    for (const connection of [
      new SocialCryptoError("could not open"),
      new Error("anything else"),
    ]) {
      const { deps, calls } = fakes({ connection });
      await disconnectTiktok("creator-1", NOW, deps);
      assert.deepEqual(calls, [DELETE]);
    }
  });

  it("deletes a connection that needs reconnecting without calling TikTok", async () => {
    const { deps, calls } = fakes({
      connection: stored({ status: "needs_reconnect" }),
    });
    await disconnectTiktok("creator-1", NOW, deps);
    assert.deepEqual(calls, [DELETE]);
  });

  // The deps have no way to mark a connection: one that is being deleted must
  // not be marked "needs reconnect" (and its owner told) on the way out.
  it("deletes without marking anything when the refresh is refused", async (t) => {
    captureLog(t);
    const { deps, calls } = fakes({
      connection: stored({ accessExpiresAt: later(-HOUR) }),
      refresh: new TikTokError("TikTok refused the request", "refused", 400),
    });
    await disconnectTiktok("creator-1", NOW, deps);
    assert.deepEqual(calls, [["refreshTokens"], DELETE]);
  });

  it("fails when the connection can't be deleted", async () => {
    const { deps } = fakes({ remove: new Error("disconnect failed (XX000)") });
    await assert.rejects(disconnectTiktok("creator-1", NOW, deps));
  });
});

describe("readTiktokQuietly", () => {
  it("passes on whether the daily limit applies", async () => {
    for (const options of [{}, { ignoreDailyLimit: true }]) {
      let passed: unknown;
      const wrote = await readTiktokQuietly(
        "creator-1",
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

  it("answers false and logs the reason when the read is refused", async (t) => {
    const lines = captureLog(t);
    const wrote = await readTiktokQuietly("creator-1", {}, async () => ({
      ok: false,
      reason: "too_few_to_clear",
    }));
    assert.equal(wrote, false);
    assert.deepEqual(lines, ["tiktok read failed: quiet too_few_to_clear"]);
  });

  it("logs nothing when there is no connection or it was read today", async (t) => {
    const lines = captureLog(t);
    for (const reason of ["not_connected", "read_too_soon"] as const) {
      const wrote = await readTiktokQuietly("creator-1", {}, async () => ({
        ok: false,
        reason,
      }));
      assert.equal(wrote, false);
    }
    assert.deepEqual(lines, []);
  });

  it("never throws, and never logs an error's words", async (t) => {
    const lines = captureLog(t);
    const wrote = await readTiktokQuietly("creator-1", {}, async () => {
      throw new Error("row quoting access-token-1");
    });
    assert.equal(wrote, false);
    assert.deepEqual(lines, ["tiktok read failed: quiet Error"]);
  });
});
