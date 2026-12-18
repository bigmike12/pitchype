import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";

import {
  finishConnectYoutube,
  startConnectYoutube,
  type FinishConnectDeps,
} from "./connect-youtube.ts";
import { refused } from "./db/refusal.ts";
import { parseConnectState, serialiseConnectState } from "./social-connect.ts";
import { SITE_URL } from "./site.ts";
import { codeChallenge, YOUTUBE_SCOPE, YoutubeError } from "./youtube.ts";

const REDIRECT_URI = `${SITE_URL}/api/connect/youtube/callback`;
const STATE = "state-value-1";
const VERIFIER = "verifier-value-1";
const CODE = "code-value-1";
const ACCESS = "access-token-1";
const REFRESH = "refresh-token-1";
const SECRETS = [STATE, VERIFIER, CODE, ACCESS, REFRESH];

const ACCESS_EXPIRES = new Date("2026-12-12T01:00:00Z");
const REFRESH_EXPIRES = new Date("2027-06-10T00:00:00Z");

type Channel = {
  id: string;
  handle: string | null;
  subscriberCount: number | null;
  uploadsPlaylistId: string | null;
};

const channel = (overrides: Partial<Channel> = {}): Channel => ({
  id: "UC-ada",
  handle: "ada",
  subscriberCount: 1200,
  uploadsPlaylistId: "UU-ada",
  ...overrides,
});

const input = (
  overrides: Partial<Parameters<typeof finishConnectYoutube>[0]> = {},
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
    channels?: Channel[];
    profileHandle?: string | null;
    exchange?: Error;
    fetch?: Error;
    save?: { ok: false; reason: string } | Error;
  } = {},
) {
  const calls: unknown[][] = [];
  const deps: FinishConnectDeps = {
    exchangeCode: async (request) => {
      calls.push(["exchangeCode", request]);
      if (overrides.exchange) throw overrides.exchange;
      return {
        accessToken: ACCESS,
        refreshToken: REFRESH,
        accessExpiresAt: ACCESS_EXPIRES,
        refreshExpiresAt: REFRESH_EXPIRES,
        grantedScopes: overrides.scopes ?? [YOUTUBE_SCOPE],
      };
    },
    fetchChannels: async (...args) => {
      calls.push(["fetchChannels", ...args]);
      if (overrides.fetch) throw overrides.fetch;
      return overrides.channels ?? [channel()];
    },
    profileHandle: async (userId) => {
      calls.push(["profileHandle", userId]);
      return overrides.profileHandle === undefined
        ? "ada"
        : overrides.profileHandle;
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

/** Silences console.error and returns what was logged, one string a line. */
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

describe("finishConnectYoutube: the way back is checked first", () => {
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
    it(`refuses ${name} without calling Google`, async () => {
      const { deps, calls } = fakes();
      assert.deepEqual(await finishConnectYoutube(input(overrides), deps), {
        ok: false,
        reason: "state",
      });
      assert.deepEqual(calls, []);
    });
  }

  it("reads access_denied as declined", async () => {
    const { deps, calls } = fakes();
    const result = await finishConnectYoutube(
      input({ code: null, error: "access_denied" }),
      deps,
    );
    assert.deepEqual(result, { ok: false, reason: "declined" });
    assert.deepEqual(calls, []);
  });

  it("treats any other error from Google as failed, even with a code", async (t) => {
    const lines = captureLog(t);
    const { deps, calls } = fakes();
    const result = await finishConnectYoutube(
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
    const result = await finishConnectYoutube(input({ code: null }), deps);
    assert.deepEqual(result, { ok: false, reason: "failed" });
    assert.deepEqual(calls, []);
  });
});

describe("finishConnectYoutube: connecting", () => {
  it("exchanges the code with the cookie's verifier and saves the channel", async () => {
    const { deps, calls, names } = fakes();
    assert.deepEqual(await finishConnectYoutube(input(), deps), { ok: true });
    assert.deepEqual(names(), [
      "exchangeCode",
      "fetchChannels",
      "profileHandle",
      "saveSocialConnection",
    ]);
    assert.deepEqual(calls[0][1], {
      code: CODE,
      verifier: VERIFIER,
      redirectUri: REDIRECT_URI,
    });
    assert.deepEqual(calls[1].slice(1), [ACCESS]);
    assert.deepEqual(calls[2].slice(1), ["creator-1"]);
    assert.deepEqual(calls[3][1], {
      userId: "creator-1",
      platform: "youtube",
      externalId: "UC-ada",
      handle: "ada",
      scopes: [YOUTUBE_SCOPE],
      accessToken: ACCESS,
      refreshToken: REFRESH,
      accessExpiresAt: ACCESS_EXPIRES,
      refreshExpiresAt: REFRESH_EXPIRES,
      followerCount: 1200,
    });
  });

  it("saves the channel whose handle is the profile's, case and @ ignored", async () => {
    const { deps, calls } = fakes({
      profileHandle: "@Ada_Channel",
      channels: [
        channel({ id: "UC-other", handle: "other" }),
        channel({ id: "UC-none", handle: null }),
        channel({ id: "UC-ada", handle: "ada_channel", subscriberCount: 77 }),
      ],
    });
    assert.deepEqual(await finishConnectYoutube(input(), deps), { ok: true });
    const saved = calls.find((c) => c[0] === "saveSocialConnection")?.[1] as {
      externalId: string;
      handle: string;
      followerCount: number | null;
    };
    assert.equal(saved.externalId, "UC-ada");
    assert.equal(saved.handle, "ada_channel");
    assert.equal(saved.followerCount, 77);
  });

  it("refuses as account_mismatch when no channel has the profile's handle", async () => {
    const { deps, names } = fakes({
      channels: [
        channel({ id: "UC-other", handle: "other" }),
        channel({ id: "UC-none", handle: null }),
      ],
    });
    assert.deepEqual(await finishConnectYoutube(input(), deps), {
      ok: false,
      reason: "account_mismatch",
    });
    assert.ok(!names().includes("saveSocialConnection"));
  });

  it("refuses as account_mismatch for a channel whose custom URL only looks like the handle", async () => {
    // fetchChannels gives null for "@\u212Aelly" (Kelvin sign), which
    // lower-cases to the profile's "kelly" but is not it.
    const { deps, names } = fakes({
      profileHandle: "kelly",
      channels: [channel({ id: "UC-kelvin", handle: null })],
    });
    assert.deepEqual(await finishConnectYoutube(input(), deps), {
      ok: false,
      reason: "account_mismatch",
    });
    assert.ok(!names().includes("saveSocialConnection"));
  });

  it("refuses as account_mismatch for a Google account with no channel", async () => {
    const { deps, names } = fakes({ channels: [] });
    assert.deepEqual(await finishConnectYoutube(input(), deps), {
      ok: false,
      reason: "account_mismatch",
    });
    assert.ok(!names().includes("saveSocialConnection"));
  });

  it("refuses as account_mismatch when the profile no longer has a YouTube handle", async () => {
    const { deps, names } = fakes({ profileHandle: null });
    assert.deepEqual(await finishConnectYoutube(input(), deps), {
      ok: false,
      reason: "account_mismatch",
    });
    assert.ok(!names().includes("saveSocialConnection"));
  });

  it("connects with no follower count when the subscriber count is hidden", async () => {
    const { deps, calls } = fakes({
      channels: [channel({ subscriberCount: null })],
    });
    assert.deepEqual(await finishConnectYoutube(input(), deps), { ok: true });
    const saved = calls.find((c) => c[0] === "saveSocialConnection")?.[1] as {
      followerCount: number | null;
    };
    assert.equal(saved.followerCount, null);
  });

  it("saves and reads nothing when youtube.readonly was not granted", async (t) => {
    const lines = captureLog(t);
    const { deps, names } = fakes({ scopes: ["openid"] });
    assert.deepEqual(await finishConnectYoutube(input(), deps), {
      ok: false,
      reason: "missing_scope",
    });
    assert.deepEqual(names(), ["exchangeCode"]);
    assert.deepEqual(lines, []);
  });
});

describe("finishConnectYoutube: refusals and failures", () => {
  const refusals = {
    handle_mismatch: "account_mismatch",
    handle_verified_elsewhere: "handle_taken",
    account_connected_elsewhere: "elsewhere",
    connection_corrected: "corrected",
  } as const;
  for (const [refusal, reason] of Object.entries(refusals)) {
    it(`reads ${refusal} as ${reason}`, async () => {
      const { deps } = fakes({ save: { ok: false, reason: refusal } });
      assert.deepEqual(await finishConnectYoutube(input(), deps), {
        ok: false,
        reason,
      });
    });
  }

  it("reads any other refusal as failed and logs its code", async (t) => {
    const lines = captureLog(t);
    const { deps } = fakes({ save: { ok: false, reason: "not_allowed" } });
    assert.deepEqual(await finishConnectYoutube(input(), deps), {
      ok: false,
      reason: "failed",
    });
    assert.deepEqual(lines, ["youtube connect failed: save not_allowed"]);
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
    assert.deepEqual(await finishConnectYoutube(input(), deps), {
      ok: false,
      reason: "failed",
    });
    assert.deepEqual(lines, ["youtube connect failed: save 23514"]);
    assertNoSecrets(lines);
  });

  const thrown = {
    "the code exchange": {
      overrides: {
        exchange: new YoutubeError(
          "Google refused the request",
          "refused",
          400,
        ),
      },
      line: "youtube connect failed: exchange refused",
    },
    "reading the channels": {
      overrides: {
        fetch: new YoutubeError("The YouTube quota is used up", "quota", 403),
      },
      line: "youtube connect failed: channels quota",
    },
    saving: {
      overrides: { save: new Error(`row quoting ${ACCESS}`) },
      line: "youtube connect failed: save Error",
    },
  };
  for (const [name, { overrides, line }] of Object.entries(thrown)) {
    it(`answers failed when ${name} throws, logging no secrets`, async (t) => {
      const lines = captureLog(t);
      const { deps } = fakes(overrides);
      assert.deepEqual(await finishConnectYoutube(input(), deps), {
        ok: false,
        reason: "failed",
      });
      assert.deepEqual(lines, [line]);
      assertNoSecrets(lines);
    });
  }

  it("returns no token, code or verifier in any result", async (t) => {
    captureLog(t);
    for (const overrides of [
      {},
      { scopes: ["openid"] },
      { channels: [] },
      { save: { ok: false as const, reason: "handle_mismatch" } },
      { exchange: new Error(`quoting ${ACCESS}`) },
    ]) {
      const { deps } = fakes(overrides);
      const result = JSON.stringify(await finishConnectYoutube(input(), deps));
      for (const secret of SECRETS) assert.ok(!result.includes(secret));
    }
  });
});

describe("startConnectYoutube", () => {
  const setUp = () => {
    process.env.YOUTUBE_CLIENT_ID = "client-id-for-tests";
    process.env.YOUTUBE_CLIENT_SECRET = "client-secret-for-tests";
    process.env.SOCIAL_TOKEN_KEY = "token-key-for-tests";
  };
  const creator = async () => ({ id: "creator-1" });
  const handleOf = async () => "ada";

  it("refuses where YouTube isn't fully set up", async () => {
    for (const name of ["YOUTUBE_CLIENT_SECRET", "SOCIAL_TOKEN_KEY"]) {
      setUp();
      delete process.env[name];
      await assert.rejects(
        startConnectYoutube({
          requireCreator: creator,
          profileHandle: handleOf,
        }),
        /not set up/,
        name,
      );
    }
  });

  it("checks for a creator, then sends them to Google with a matching cookie", async () => {
    setUp();
    let checked = 0;
    const result = await startConnectYoutube({
      requireCreator: async () => {
        checked += 1;
        return { id: "creator-1" };
      },
      profileHandle: handleOf,
    });
    assert.equal(checked, 1);
    assert.ok(result.ok);
    const stored = parseConnectState(result.cookie);
    assert.ok(stored);
    const url = new URL(result.location);
    assert.equal(url.origin, "https://accounts.google.com");
    assert.equal(url.searchParams.get("state"), stored.state);
    assert.equal(
      url.searchParams.get("code_challenge"),
      codeChallenge(stored.verifier),
    );
    assert.equal(url.searchParams.get("redirect_uri"), REDIRECT_URI);
    assert.ok(!result.location.includes(stored.verifier));
  });

  it("refuses a creator with no YouTube handle, sending nothing", async () => {
    setUp();
    assert.deepEqual(
      await startConnectYoutube({
        requireCreator: creator,
        profileHandle: async () => null,
      }),
      { ok: false, reason: "failed" },
    );
  });

  it("goes no further for anyone who isn't a creator", async () => {
    setUp();
    const sentAway = new Error("NEXT_REDIRECT");
    await assert.rejects(
      startConnectYoutube({
        requireCreator: async () => {
          throw sentAway;
        },
        profileHandle: handleOf,
      }),
      sentAway,
    );
  });
});
