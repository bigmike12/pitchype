import assert from "node:assert/strict";
import { beforeEach, describe, it, type TestContext } from "node:test";

import {
  finishConnectInstagram,
  startConnectInstagram,
  type FinishConnectDeps,
} from "./connect-instagram.ts";
import { refused } from "./db/refusal.ts";
import { INSTAGRAM_SCOPES, InstagramError } from "./instagram.ts";
import { parseConnectState, serialiseConnectState } from "./social-connect.ts";
import { SITE_URL } from "./site.ts";

const REDIRECT_URI = `${SITE_URL}/api/connect/instagram/callback`;
const STATE = "state-value-1";
const VERIFIER = "verifier-value-1";
const CODE = "code-value-1";
const ACCESS = "access-token-1";
const CLIENT_ID = "client-id-for-tests";
const CLIENT_SECRET = "client-secret-for-tests";
const SECRETS = [STATE, VERIFIER, CODE, ACCESS, CLIENT_SECRET];

const EXPIRES = new Date("2027-02-10T00:00:00Z");

type Account = {
  id: string;
  username: string | null;
  accountType: string;
  followers: number | null;
};

const account = (overrides: Partial<Account> = {}): Account => ({
  id: "17841-ada",
  username: "ada",
  accountType: "BUSINESS",
  followers: 1200,
  ...overrides,
});

const input = (
  overrides: Partial<Parameters<typeof finishConnectInstagram>[0]> = {},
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
    account?: Account;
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
        refreshToken: ACCESS,
        accessExpiresAt: EXPIRES,
        refreshExpiresAt: EXPIRES,
        grantedScopes: overrides.scopes ?? [...INSTAGRAM_SCOPES],
      };
    },
    fetchAccount: async (...args) => {
      calls.push(["fetchAccount", ...args]);
      if (overrides.fetch) throw overrides.fetch;
      return overrides.account ?? account();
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
  const saved = () =>
    calls.find((c) => c[0] === "saveSocialConnection")?.[1] as
      | {
          externalId: string;
          handle: string;
          scopes: string[];
          followerCount: number | null;
        }
      | undefined;
  return { calls, deps, names, saved };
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

beforeEach(() => {
  process.env.INSTAGRAM_CLIENT_ID = CLIENT_ID;
  process.env.INSTAGRAM_CLIENT_SECRET = CLIENT_SECRET;
  process.env.SOCIAL_TOKEN_KEY = "token-key-for-tests";
});

describe("finishConnectInstagram: the way back is checked first", () => {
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
    it(`refuses ${name} without calling Instagram`, async () => {
      const { deps, calls } = fakes();
      assert.deepEqual(await finishConnectInstagram(input(overrides), deps), {
        ok: false,
        reason: "state",
      });
      assert.deepEqual(calls, []);
    });
  }

  it("reads access_denied as declined", async () => {
    const { deps, calls } = fakes();
    const result = await finishConnectInstagram(
      input({ code: null, error: "access_denied" }),
      deps,
    );
    assert.deepEqual(result, { ok: false, reason: "declined" });
    assert.deepEqual(calls, []);
  });

  it("treats any other error as failed, even with a code, logging none of it", async (t) => {
    const lines = captureLog(t);
    const { deps, calls } = fakes();
    const result = await finishConnectInstagram(
      input({ error: "text-from-the-url" }),
      deps,
    );
    assert.deepEqual(result, { ok: false, reason: "failed" });
    assert.deepEqual(calls, []);
    assert.ok(!lines.join("\n").includes("text-from-the-url"));
  });

  it("treats a return with no code and no error as failed", async (t) => {
    captureLog(t);
    const { deps, calls } = fakes();
    const result = await finishConnectInstagram(input({ code: null }), deps);
    assert.deepEqual(result, { ok: false, reason: "failed" });
    assert.deepEqual(calls, []);
  });
});

describe("finishConnectInstagram: connecting", () => {
  it("exchanges the code and saves a Business account", async () => {
    const { deps, calls, names } = fakes();
    assert.deepEqual(await finishConnectInstagram(input(), deps), {
      ok: true,
    });
    assert.deepEqual(names(), [
      "exchangeCode",
      "fetchAccount",
      "profileHandle",
      "saveSocialConnection",
    ]);
    assert.deepEqual(calls[0][1], {
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      redirectUri: REDIRECT_URI,
      code: CODE,
    });
    assert.deepEqual(calls[1].slice(1), [ACCESS]);
    assert.deepEqual(calls[2].slice(1), ["creator-1"]);
    assert.deepEqual(calls[3][1], {
      userId: "creator-1",
      platform: "instagram",
      externalId: "17841-ada",
      handle: "ada",
      scopes: [...INSTAGRAM_SCOPES],
      accessToken: ACCESS,
      refreshToken: ACCESS,
      accessExpiresAt: EXPIRES,
      refreshExpiresAt: EXPIRES,
      followerCount: 1200,
    });
  });

  it("saves a Creator account the same way", async () => {
    const { deps, saved } = fakes({
      account: account({ accountType: "MEDIA_CREATOR", followers: 90 }),
    });
    assert.deepEqual(await finishConnectInstagram(input(), deps), {
      ok: true,
    });
    assert.equal(saved()?.externalId, "17841-ada");
    assert.equal(saved()?.followerCount, 90);
  });

  for (const accountType of [
    "business",
    "Business",
    "Media_Creator",
    "media_creator",
    "CREATOR",
    "Creator",
  ]) {
    it(`accepts the account type spelled ${accountType}`, async () => {
      const { deps, saved } = fakes({ account: account({ accountType }) });
      assert.deepEqual(await finishConnectInstagram(input(), deps), {
        ok: true,
      });
      assert.ok(saved());
    });
  }

  for (const accountType of ["PERSONAL", "Personal", "MEMBER", "", "BUSINESSES"]) {
    it(`refuses the account type "${accountType}" and stores nothing`, async () => {
      const { deps, names } = fakes({ account: account({ accountType }) });
      assert.deepEqual(await finishConnectInstagram(input(), deps), {
        ok: false,
        reason: "account_type_unsupported",
      });
      assert.ok(!names().includes("saveSocialConnection"));
    });
  }

  it("refuses an unsupported type before comparing handles", async () => {
    // The handle also differs; the type is what is reported, and the profile
    // isn't even read.
    const { deps, names } = fakes({
      account: account({ accountType: "PERSONAL", username: "someone-else" }),
    });
    assert.deepEqual(await finishConnectInstagram(input(), deps), {
      ok: false,
      reason: "account_type_unsupported",
    });
    assert.ok(!names().includes("profileHandle"));
    assert.ok(!names().includes("saveSocialConnection"));
  });

  it("matches the username to the profile's handle, case and @ ignored", async () => {
    const { deps, saved } = fakes({
      profileHandle: "@Ada.Studio",
      account: account({ username: "ada.studio" }),
    });
    assert.deepEqual(await finishConnectInstagram(input(), deps), {
      ok: true,
    });
    assert.equal(saved()?.handle, "ada.studio");
  });

  it("refuses as account_mismatch for a different username", async () => {
    const { deps, names } = fakes({
      account: account({ username: "someone_else" }),
    });
    assert.deepEqual(await finishConnectInstagram(input(), deps), {
      ok: false,
      reason: "account_mismatch",
    });
    assert.ok(!names().includes("saveSocialConnection"));
  });

  it("refuses as account_mismatch for a look-alike username", async () => {
    // fetchAccount gives null for "Kelly" (Kelvin sign), which
    // lower-cases to the profile's "kelly" but is not it.
    const { deps, names } = fakes({
      profileHandle: "kelly",
      account: account({ username: null }),
    });
    assert.deepEqual(await finishConnectInstagram(input(), deps), {
      ok: false,
      reason: "account_mismatch",
    });
    assert.ok(!names().includes("saveSocialConnection"));
  });

  it("refuses as account_mismatch when the profile no longer has an Instagram handle", async () => {
    const { deps, names } = fakes({ profileHandle: null });
    assert.deepEqual(await finishConnectInstagram(input(), deps), {
      ok: false,
      reason: "account_mismatch",
    });
    assert.ok(!names().includes("saveSocialConnection"));
  });

  it("connects with no follower count when Instagram gives none", async () => {
    const { deps, saved } = fakes({ account: account({ followers: null }) });
    assert.deepEqual(await finishConnectInstagram(input(), deps), {
      ok: true,
    });
    assert.equal(saved()?.followerCount, null);
  });

  it("saves the two requested scopes when Instagram reports none", async () => {
    const { deps, saved } = fakes({ scopes: [] });
    assert.deepEqual(await finishConnectInstagram(input(), deps), {
      ok: true,
    });
    assert.deepEqual(saved()?.scopes, [...INSTAGRAM_SCOPES]);
  });

  for (const scopes of [
    ["instagram_business_basic"],
    ["instagram_business_manage_insights"],
    ["something_else"],
  ]) {
    it(`saves and reads nothing when only ${scopes.join()} was reported`, async (t) => {
      const lines = captureLog(t);
      const { deps, names } = fakes({ scopes });
      assert.deepEqual(await finishConnectInstagram(input(), deps), {
        ok: false,
        reason: "missing_scope",
      });
      assert.deepEqual(names(), ["exchangeCode"]);
      assert.deepEqual(lines, []);
    });
  }
});

describe("finishConnectInstagram: refusals and failures", () => {
  const refusals = {
    handle_mismatch: "account_mismatch",
    handle_verified_elsewhere: "handle_taken",
    account_connected_elsewhere: "elsewhere",
    connection_corrected: "corrected",
  } as const;
  for (const [refusal, reason] of Object.entries(refusals)) {
    it(`reads ${refusal} as ${reason}`, async () => {
      const { deps } = fakes({ save: { ok: false, reason: refusal } });
      assert.deepEqual(await finishConnectInstagram(input(), deps), {
        ok: false,
        reason,
      });
    });
  }

  it("reads any other refusal as failed and logs its code", async (t) => {
    const lines = captureLog(t);
    const { deps } = fakes({ save: { ok: false, reason: "not_allowed" } });
    assert.deepEqual(await finishConnectInstagram(input(), deps), {
      ok: false,
      reason: "failed",
    });
    assert.deepEqual(lines, ["instagram connect failed: save not_allowed"]);
  });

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
    assert.deepEqual(await finishConnectInstagram(input(), deps), {
      ok: false,
      reason: "failed",
    });
    assert.deepEqual(lines, ["instagram connect failed: save 23514"]);
    assertNoSecrets(lines);
  });

  const thrown = {
    "the code exchange being refused": {
      overrides: {
        exchange: new InstagramError(
          "Instagram refused the request",
          "refused",
          400,
        ),
      },
      line: "instagram connect failed: exchange refused",
    },
    "the code exchange being unavailable": {
      overrides: {
        exchange: new InstagramError(
          "Instagram is unavailable",
          "unavailable",
          503,
        ),
      },
      line: "instagram connect failed: exchange unavailable",
    },
    "reading the account": {
      overrides: {
        fetch: new InstagramError(
          "Instagram is limiting requests",
          "rate_limited",
          429,
        ),
      },
      line: "instagram connect failed: account rate_limited",
    },
    saving: {
      overrides: { save: new Error(`row quoting ${ACCESS}`) },
      line: "instagram connect failed: save Error",
    },
  };
  for (const [name, { overrides, line }] of Object.entries(thrown)) {
    it(`answers failed when ${name} throws, logging no secrets`, async (t) => {
      const lines = captureLog(t);
      const { deps } = fakes(overrides);
      assert.deepEqual(await finishConnectInstagram(input(), deps), {
        ok: false,
        reason: "failed",
      });
      assert.deepEqual(lines, [line]);
      assertNoSecrets(lines);
    });
  }

  it("answers failed, logging a fixed word, when the app's keys are missing", async (t) => {
    const lines = captureLog(t);
    delete process.env.INSTAGRAM_CLIENT_SECRET;
    const { deps, calls } = fakes();
    assert.deepEqual(await finishConnectInstagram(input(), deps), {
      ok: false,
      reason: "failed",
    });
    assert.deepEqual(calls, []);
    assert.deepEqual(lines, ["instagram connect failed: setup Error"]);
  });

  it("returns no token, code or verifier in any result", async (t) => {
    captureLog(t);
    for (const overrides of [
      {},
      { scopes: ["instagram_business_basic"] },
      { account: account({ accountType: "PERSONAL" }) },
      { account: account({ username: "other" }) },
      { save: { ok: false as const, reason: "handle_mismatch" } },
      { exchange: new Error(`quoting ${ACCESS}`) },
    ]) {
      const { deps } = fakes(overrides);
      const result = JSON.stringify(
        await finishConnectInstagram(input(), deps),
      );
      for (const secret of SECRETS) assert.ok(!result.includes(secret));
    }
  });
});

describe("startConnectInstagram", () => {
  const creator = async () => ({ id: "creator-1" });
  const handleOf = async () => "ada";

  it("refuses where Instagram isn't fully set up", async () => {
    for (const name of [
      "INSTAGRAM_CLIENT_ID",
      "INSTAGRAM_CLIENT_SECRET",
      "SOCIAL_TOKEN_KEY",
    ]) {
      process.env.INSTAGRAM_CLIENT_ID = CLIENT_ID;
      process.env.INSTAGRAM_CLIENT_SECRET = CLIENT_SECRET;
      process.env.SOCIAL_TOKEN_KEY = "token-key-for-tests";
      delete process.env[name];
      await assert.rejects(
        startConnectInstagram({
          requireCreator: creator,
          profileHandle: handleOf,
        }),
        /not set up/,
        name,
      );
    }
  });

  it("checks for a creator, then sends them to Instagram with a matching cookie", async () => {
    let checked = 0;
    const result = await startConnectInstagram({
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
    assert.equal(url.origin, "https://www.instagram.com");
    assert.equal(url.searchParams.get("state"), stored.state);
    assert.equal(url.searchParams.get("client_id"), CLIENT_ID);
    assert.equal(url.searchParams.get("redirect_uri"), REDIRECT_URI);
    assert.equal(url.searchParams.get("scope"), INSTAGRAM_SCOPES.join(","));
    assert.equal(url.searchParams.get("code_challenge"), null);
    assert.ok(!result.location.includes(stored.verifier));
    assert.ok(!result.location.includes(CLIENT_SECRET));
  });

  it("refuses a creator with no Instagram handle, sending nothing", async () => {
    assert.deepEqual(
      await startConnectInstagram({
        requireCreator: creator,
        profileHandle: async () => null,
      }),
      { ok: false, reason: "failed" },
    );
  });

  it("goes no further for anyone who isn't a creator", async () => {
    const sentAway = new Error("NEXT_REDIRECT");
    await assert.rejects(
      startConnectInstagram({
        requireCreator: async () => {
          throw sentAway;
        },
        profileHandle: handleOf,
      }),
      sentAway,
    );
  });
});
