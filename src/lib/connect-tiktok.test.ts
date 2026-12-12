import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";

import {
  connectCookieOptions,
  connectResultUrl,
  finishConnectTiktok,
  startConnectTiktok,
  type FinishConnectDeps,
} from "./connect-tiktok.ts";
import { refused } from "./db/refusal.ts";
import { parseConnectState, serialiseConnectState } from "./social-connect.ts";
import { SITE_URL } from "./site.ts";
import { codeChallenge, TIKTOK_SCOPES, TikTokError } from "./tiktok.ts";

const REDIRECT_URI = `${SITE_URL}/api/connect/tiktok/callback`;
const STATE = "state-value-1";
const VERIFIER = "verifier-value-1";
const CODE = "code-value-1";
const ACCESS = "access-token-1";
const REFRESH = "refresh-token-1";
const SECRETS = [STATE, VERIFIER, CODE, ACCESS, REFRESH];

const ACCESS_EXPIRES = new Date("2026-12-12T00:00:00Z");
const REFRESH_EXPIRES = new Date("2027-12-11T00:00:00Z");

const input = (
  overrides: Partial<Parameters<typeof finishConnectTiktok>[0]> = {},
) => ({
  userId: "creator-1",
  cookie: serialiseConnectState({ state: STATE, verifier: VERIFIER }),
  state: STATE,
  code: CODE,
  error: null,
  ...overrides,
});

/** Fakes that record each call as [name, ...arguments]. */
function fakes(
  overrides: {
    scopes?: string[];
    handle?: string | null;
    followerCount?: number | null;
    exchange?: Error;
    account?: Error;
    save?: { ok: false; reason: string } | Error;
  } = {},
) {
  const calls: unknown[][] = [];
  const scopes = overrides.scopes ?? [...TIKTOK_SCOPES];
  const deps: FinishConnectDeps = {
    exchangeCode: async (request) => {
      calls.push(["exchangeCode", request]);
      if (overrides.exchange) throw overrides.exchange;
      return {
        accessToken: ACCESS,
        refreshToken: REFRESH,
        accessExpiresAt: ACCESS_EXPIRES,
        refreshExpiresAt: REFRESH_EXPIRES,
        openId: "open-1",
        grantedScopes: scopes,
      };
    },
    fetchAccount: async (...args) => {
      calls.push(["fetchAccount", ...args]);
      if (overrides.account) throw overrides.account;
      return {
        openId: "open-1",
        handle: overrides.handle === undefined ? "ada" : overrides.handle,
        followerCount:
          overrides.followerCount === undefined
            ? 1200
            : overrides.followerCount,
      };
    },
    saveSocialConnection: async (connection) => {
      calls.push(["saveSocialConnection", connection]);
      if (overrides.save instanceof Error) throw overrides.save;
      return overrides.save ?? { ok: true };
    },
  };
  const names = () => calls.map((call) => call[0]);
  return { calls, deps, names };
}

/** Silences console.error and returns what was logged, as one string a line. */
function captureLog(t: TestContext) {
  const lines: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  });
  return lines;
}

function assertNoSecrets(lines: string[]) {
  for (const secret of SECRETS) {
    assert.ok(!lines.join("\n").includes(secret), "a secret was logged");
  }
}

describe("finishConnectTiktok: the way back is checked first", () => {
  const cases = {
    "no cookie": { cookie: undefined },
    "a garbled cookie": { cookie: "not json" },
    "no returned state": { state: null },
    "a different state": { state: "someone-elses-state" },
    "a different state with access_denied": {
      state: "someone-elses-state",
      code: null,
      error: "access_denied",
    },
  };
  for (const [name, overrides] of Object.entries(cases)) {
    it(`refuses ${name} without calling TikTok`, async () => {
      const { deps, calls } = fakes();
      assert.deepEqual(await finishConnectTiktok(input(overrides), deps), {
        ok: false,
        reason: "state",
      });
      assert.deepEqual(calls, []);
    });
  }

  it("reads access_denied as declined", async () => {
    const { deps, calls } = fakes();
    const result = await finishConnectTiktok(
      input({ code: null, error: "access_denied" }),
      deps,
    );
    assert.deepEqual(result, { ok: false, reason: "declined" });
    assert.deepEqual(calls, []);
  });

  it("treats any other error from TikTok as failed, even with a code", async (t) => {
    const lines = captureLog(t);
    const { deps, calls } = fakes();
    const result = await finishConnectTiktok(
      input({ error: "text-from-the-url" }),
      deps,
    );
    assert.deepEqual(result, { ok: false, reason: "failed" });
    assert.deepEqual(calls, []);
    // The query is anyone's to write: none of it goes to the log.
    assert.ok(!lines.join("\n").includes("text-from-the-url"));
  });

  it("treats a return with no code and no error as failed", async (t) => {
    captureLog(t);
    const { deps, calls } = fakes();
    const result = await finishConnectTiktok(input({ code: null }), deps);
    assert.deepEqual(result, { ok: false, reason: "failed" });
    assert.deepEqual(calls, []);
  });
});

describe("finishConnectTiktok: connecting", () => {
  it("exchanges the code with the cookie's verifier and saves the account", async () => {
    const { deps, calls, names } = fakes();
    assert.deepEqual(await finishConnectTiktok(input(), deps), { ok: true });
    assert.deepEqual(names(), [
      "exchangeCode",
      "fetchAccount",
      "saveSocialConnection",
    ]);
    assert.deepEqual(calls[0][1], {
      code: CODE,
      verifier: VERIFIER,
      redirectUri: REDIRECT_URI,
    });
    assert.deepEqual(calls[1].slice(1), [ACCESS, [...TIKTOK_SCOPES]]);
    assert.deepEqual(calls[2][1], {
      userId: "creator-1",
      platform: "tiktok",
      externalId: "open-1",
      handle: "ada",
      scopes: [...TIKTOK_SCOPES],
      accessToken: ACCESS,
      refreshToken: REFRESH,
      accessExpiresAt: ACCESS_EXPIRES,
      refreshExpiresAt: REFRESH_EXPIRES,
      followerCount: 1200,
    });
  });

  it("still saves when stats and videos were declined", async () => {
    const scopes = ["user.info.basic", "user.info.profile"];
    const { deps, calls } = fakes({ scopes, followerCount: null });
    assert.deepEqual(await finishConnectTiktok(input(), deps), { ok: true });
    assert.deepEqual((calls[2][1] as { scopes: string[] }).scopes, scopes);
  });

  // The database keeps the connection and verifies nothing without a count.
  it("connects with no follower count when TikTok hides it", async () => {
    const { deps, calls, names } = fakes({ followerCount: null });
    assert.deepEqual(await finishConnectTiktok(input(), deps), { ok: true });
    assert.deepEqual(names(), [
      "exchangeCode",
      "fetchAccount",
      "saveSocialConnection",
    ]);
    assert.equal(
      (calls[2][1] as { followerCount: number | null }).followerCount,
      null,
    );
  });

  it("does not read a null follower count as a declined scope", async () => {
    const { deps, calls } = fakes({ followerCount: null });
    assert.deepEqual(await finishConnectTiktok(input(), deps), { ok: true });
    assert.deepEqual((calls[2][1] as { scopes: string[] }).scopes, [
      ...TIKTOK_SCOPES,
    ]);
  });

  // Revoking could end a working connection of the same TikTok account.
  it("saves and revokes nothing when the profile scope was declined", async (t) => {
    const lines = captureLog(t);
    const { deps, names } = fakes({ scopes: ["user.info.basic"] });
    assert.deepEqual(await finishConnectTiktok(input(), deps), {
      ok: false,
      reason: "missing_scope",
    });
    assert.deepEqual(names(), ["exchangeCode"]);
    // A swallowed revoke attempt would have been logged.
    assert.deepEqual(lines, []);
  });

  it("never saves a null handle, even with the profile scope granted", async (t) => {
    captureLog(t);
    const { deps, names } = fakes({ handle: null });
    assert.deepEqual(await finishConnectTiktok(input(), deps), {
      ok: false,
      reason: "failed",
    });
    assert.deepEqual(names(), ["exchangeCode", "fetchAccount"]);
  });
});

describe("finishConnectTiktok: refusals and failures", () => {
  const refusals = {
    handle_mismatch: "account_mismatch",
    handle_verified_elsewhere: "handle_taken",
    account_connected_elsewhere: "elsewhere",
  } as const;
  for (const [refusal, reason] of Object.entries(refusals)) {
    it(`reads ${refusal} as ${reason}`, async () => {
      const { deps } = fakes({ save: { ok: false, reason: refusal } });
      assert.deepEqual(await finishConnectTiktok(input(), deps), {
        ok: false,
        reason,
      });
    });
  }

  it("reads any other refusal as failed and logs its code", async (t) => {
    const lines = captureLog(t);
    const { deps } = fakes({ save: { ok: false, reason: "not_allowed" } });
    assert.deepEqual(await finishConnectTiktok(input(), deps), {
      ok: false,
      reason: "failed",
    });
    assert.deepEqual(lines, ["tiktok connect failed: save not_allowed"]);
  });

  /** What db/social.ts throws for a database error that isn't a refusal. */
  const databaseError = (code: string) => {
    try {
      refused({ code, message: `row ${ACCESS}` }, "save social connection");
    } catch (error) {
      return error as Error;
    }
    throw new Error("expected a throw");
  };

  it("logs the database code when saving fails", async (t) => {
    const lines = captureLog(t);
    const { deps } = fakes({ save: databaseError("23514") });
    assert.deepEqual(await finishConnectTiktok(input(), deps), {
      ok: false,
      reason: "failed",
    });
    assert.deepEqual(lines, ["tiktok connect failed: save 23514"]);
    assertNoSecrets(lines);
  });

  const thrown = {
    "the code exchange": {
      overrides: {
        exchange: new TikTokError("TikTok refused the request", "refused", 400),
      },
      line: "tiktok connect failed: exchange refused",
    },
    "reading the account": {
      overrides: {
        account: new TikTokError("TikTok is unavailable", "unavailable", 503),
      },
      line: "tiktok connect failed: account unavailable",
    },
    saving: {
      overrides: { save: new Error(`row quoting ${ACCESS}`) },
      line: "tiktok connect failed: save Error",
    },
  };
  for (const [name, { overrides, line }] of Object.entries(thrown)) {
    it(`answers failed when ${name} throws, logging no secrets`, async (t) => {
      const lines = captureLog(t);
      const { deps } = fakes(overrides);
      assert.deepEqual(await finishConnectTiktok(input(), deps), {
        ok: false,
        reason: "failed",
      });
      assert.deepEqual(lines, [line]);
      assertNoSecrets(lines);
    });
  }
});

describe("startConnectTiktok", () => {
  const setUp = () => {
    process.env.TIKTOK_CLIENT_KEY = "client-key-for-tests";
    process.env.TIKTOK_CLIENT_SECRET = "client-secret-for-tests";
    process.env.SOCIAL_TOKEN_KEY = "token-key-for-tests";
  };

  it("refuses where TikTok isn't fully set up", async () => {
    for (const name of ["TIKTOK_CLIENT_SECRET", "SOCIAL_TOKEN_KEY"]) {
      setUp();
      delete process.env[name];
      await assert.rejects(
        startConnectTiktok({ requireCreator: async () => {} }),
        /not set up/,
        name,
      );
    }
  });

  it("checks for a creator, then sends them to TikTok with a matching cookie", async () => {
    setUp();
    let checked = 0;
    const { location, cookie } = await startConnectTiktok({
      requireCreator: async () => {
        checked += 1;
      },
    });
    assert.equal(checked, 1);
    const stored = parseConnectState(cookie);
    assert.ok(stored);
    const url = new URL(location);
    assert.equal(url.origin, "https://www.tiktok.com");
    assert.equal(url.searchParams.get("state"), stored.state);
    assert.equal(
      url.searchParams.get("code_challenge"),
      codeChallenge(stored.verifier),
    );
    assert.equal(url.searchParams.get("redirect_uri"), REDIRECT_URI);
    assert.ok(!location.includes(stored.verifier));
  });

  it("goes no further for anyone who isn't a creator", async () => {
    const sentAway = new Error("NEXT_REDIRECT");
    await assert.rejects(
      startConnectTiktok({
        requireCreator: async () => {
          throw sentAway;
        },
      }),
      sentAway,
    );
  });
});

describe("the cookie and the way back to the profile", () => {
  it("keeps the state cookie from scripts and cross-site posts", () => {
    assert.deepEqual(connectCookieOptions(600), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/connect/tiktok",
      maxAge: 600,
    });
  });

  it("builds a fixed address on our own site", () => {
    assert.equal(
      connectResultUrl("account_mismatch"),
      `${SITE_URL}/profile?tiktok=account_mismatch#platforms`,
    );
  });
});
