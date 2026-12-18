import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { inspect } from "node:util";

import {
  TIKTOK_SCOPES,
  TikTokError,
  authorizeUrl,
  codeChallenge,
  exchangeCode,
  fetchAccount,
  listVideos,
  queryVideos,
  refreshTokens,
  revokeAccess,
} from "./tiktok.ts";

const ENV = {
  TIKTOK_CLIENT_KEY: "client_key_test_1",
  TIKTOK_CLIENT_SECRET: "client_secret_do_not_leak",
};
const ACCESS = "act.access_do_not_leak";
const REFRESH = "rft.refresh_do_not_leak";
const REDIRECT = "https://pitchype.test/api/connect/tiktok/callback";
const VIDEO_FIELDS =
  "id,create_time,view_count,like_count,comment_count,share_count";

type Call = { url: string; init: RequestInit };
let calls: Call[] = [];
const realFetch = globalThis.fetch;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  calls = [];
  for (const [name, value] of Object.entries(ENV)) {
    saved[name] = process.env[name];
    process.env[name] = value;
  }
});

afterEach(() => {
  mock.restoreAll();
  globalThis.fetch = realFetch;
  for (const name of Object.keys(ENV)) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

/** A string body is sent as it is; anything else as JSON. */
function stub(body: unknown, status = 200) {
  globalThis.fetch = (async (
    url: string | URL | Request,
    init?: RequestInit,
  ) => {
    calls.push({ url: String(url), init: init ?? {} });
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return new Response(text, { status });
  }) as typeof fetch;
}

function headers(call: Call): Record<string, string> {
  return call.init.headers as Record<string, string>;
}

function form(call: Call): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(String(call.init.body)));
}

function json(call: Call): unknown {
  return JSON.parse(String(call.init.body));
}

async function rejection(promise: Promise<unknown>): Promise<TikTokError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof TikTokError, "expected a TikTokError");
    return error;
  }
  assert.fail("expected the call to throw");
}

/** Nothing secret, and nothing TikTok said, may be anywhere on the error. */
function assertClean(error: TikTokError) {
  const shown = `${inspect(error, { depth: 5 })} ${JSON.stringify(error)}`;
  for (const value of [
    ...Object.values(ENV),
    ACCESS,
    REFRESH,
    "body_do_not_leak",
  ]) {
    assert.ok(!shown.includes(value), `${value} leaked`);
  }
}

const tokenBody = {
  access_token: ACCESS,
  expires_in: 86400,
  refresh_token: REFRESH,
  refresh_expires_in: 31536000,
  open_id: "open-1",
  scope: "user.info.basic,user.info.profile,user.info.stats,video.list",
  token_type: "Bearer",
};

function data(value: unknown) {
  return { data: value, error: { code: "ok", message: "", log_id: "l1" } };
}

const video = {
  id: "7301234567890123456",
  create_time: 1_760_000_000,
  view_count: 1200,
  like_count: 30,
  comment_count: 4,
  share_count: 2,
};

const mappedVideo = {
  id: "7301234567890123456",
  createdAt: new Date(1_760_000_000 * 1000),
  views: 1200,
  likes: 30,
  comments: 4,
  shares: 2,
};

const exchange = () =>
  exchangeCode({ code: "code-1", verifier: "ver-1", redirectUri: REDIRECT });

describe("scopes and PKCE", () => {
  it("asks for exactly the four scopes", () => {
    assert.deepEqual(
      [...TIKTOK_SCOPES],
      ["user.info.basic", "user.info.profile", "user.info.stats", "video.list"],
    );
  });

  it("makes TikTok's hex SHA-256 challenge", () => {
    assert.equal(
      codeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
      "13d31e961a1ad8ec2f16b10c4c982e0876a878ad6df144566ee1894acb70f9c3",
    );
  });
});

describe("authorizeUrl", () => {
  it("carries the client key, scopes, state and challenge", () => {
    const url = new URL(
      authorizeUrl({ state: "st-1", challenge: "ch-1", redirectUri: REDIRECT }),
    );
    assert.equal(
      `${url.origin}${url.pathname}`,
      "https://www.tiktok.com/v2/auth/authorize/",
    );
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      client_key: ENV.TIKTOK_CLIENT_KEY,
      scope: "user.info.basic,user.info.profile,user.info.stats,video.list",
      redirect_uri: REDIRECT,
      state: "st-1",
      response_type: "code",
      code_challenge: "ch-1",
      code_challenge_method: "S256",
    });
    assert.ok(!url.href.includes(ENV.TIKTOK_CLIENT_SECRET));
  });

  it("refuses to build a link with no client key", () => {
    delete process.env.TIKTOK_CLIENT_KEY;
    assert.throws(
      () => authorizeUrl({ state: "s", challenge: "c", redirectUri: REDIRECT }),
      { name: "TikTokError", message: "TIKTOK_CLIENT_KEY is not set" },
    );
  });
});

describe("exchangeCode", () => {
  it("posts the code and verifier as a form and returns the tokens", async () => {
    stub(tokenBody);
    const before = Date.now();
    const tokens = await exchange();
    const after = Date.now();

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://open.tiktokapis.com/v2/oauth/token/");
    assert.equal(calls[0].init.method, "POST");
    assert.equal(
      headers(calls[0])["Content-Type"],
      "application/x-www-form-urlencoded",
    );
    assert.deepEqual(form(calls[0]), {
      client_key: ENV.TIKTOK_CLIENT_KEY,
      client_secret: ENV.TIKTOK_CLIENT_SECRET,
      code: "code-1",
      grant_type: "authorization_code",
      redirect_uri: REDIRECT,
      code_verifier: "ver-1",
    });

    assert.equal(tokens.accessToken, ACCESS);
    assert.equal(tokens.refreshToken, REFRESH);
    assert.equal(tokens.openId, "open-1");
    assert.deepEqual(tokens.grantedScopes, [...TIKTOK_SCOPES]);
    const access = tokens.accessExpiresAt.getTime();
    assert.ok(access >= before + 86400_000 && access <= after + 86400_000);
    const refresh = tokens.refreshExpiresAt.getTime();
    assert.ok(
      refresh >= before + 31536000_000 && refresh <= after + 31536000_000,
    );
  });

  it("gives up after 15 seconds", async () => {
    const timeout = mock.method(AbortSignal, "timeout");
    stub(tokenBody);
    await exchange();
    assert.equal(timeout.mock.calls[0].arguments[0], 15_000);
    assert.ok(calls[0].init.signal);
  });

  it("reads an error body as refused, even on HTTP 200", async () => {
    for (const status of [200, 400]) {
      stub(
        {
          error: "invalid_grant",
          error_description: `body_do_not_leak ${ACCESS}`,
          log_id: "l1",
        },
        status,
      );
      const error = await rejection(exchange());
      assert.equal(error.code, "refused");
      assert.equal(error.status, status);
      assertClean(error);
    }
  });

  it("does not call our own misconfiguration a refusal", async () => {
    // "refused" makes a caller drop the creator's connection.
    for (const oauthError of ["invalid_client", "invalid_request"]) {
      stub({ error: oauthError, error_description: "body_do_not_leak" }, 400);
      const error = await rejection(refreshTokens(REFRESH));
      assert.equal(error.code, "unknown", oauthError);
      assertClean(error);
    }
  });

  it("refuses an answer with a token or lifetime missing", async () => {
    for (const broken of [
      { access_token: "" },
      { refresh_token: undefined },
      { open_id: undefined },
      { expires_in: undefined },
      { refresh_expires_in: "31536000" },
      { scope: undefined },
    ]) {
      stub({ ...tokenBody, ...broken });
      const error = await rejection(exchange());
      assert.equal(error.code, "unknown", JSON.stringify(broken));
      assertClean(error);
    }
  });

  it("sends nothing when TikTok isn't configured", async () => {
    stub(tokenBody);
    for (const name of Object.keys(ENV)) {
      process.env[name] = "";
      const error = await rejection(exchange());
      assert.equal(error.code, "unavailable");
      assert.equal(error.message, `${name} is not set`);
      process.env[name] = ENV[name as keyof typeof ENV];
    }
    assert.equal(calls.length, 0);
  });
});

describe("refreshTokens", () => {
  it("posts the refresh token and returns the new one", async () => {
    stub({ ...tokenBody, refresh_token: "rft.new" });
    const tokens = await refreshTokens(REFRESH);
    assert.equal(tokens.refreshToken, "rft.new");
    assert.equal(calls[0].url, "https://open.tiktokapis.com/v2/oauth/token/");
    assert.deepEqual(form(calls[0]), {
      client_key: ENV.TIKTOK_CLIENT_KEY,
      client_secret: ENV.TIKTOK_CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: REFRESH,
    });
  });

  it("is refused when TikTok no longer accepts the token", async () => {
    stub({ error: "invalid_grant", error_description: "body_do_not_leak" });
    const error = await rejection(refreshTokens(REFRESH));
    assert.equal(error.code, "refused");
    assertClean(error);
  });

  it("separates rate limits and outages from refusals", async () => {
    const cases = [
      [429, "body_do_not_leak", "rate_limited"],
      [500, "<html>body_do_not_leak</html>", "unavailable"],
      [200, { error: "temporarily_unavailable" }, "unavailable"],
      [200, { error: "server_error" }, "unavailable"],
      [200, { error: "rate_limit_exceeded" }, "rate_limited"],
      [400, "body_do_not_leak", "unknown"],
      [200, "body_do_not_leak", "unknown"],
    ] as const;
    for (const [status, body, code] of cases) {
      calls = [];
      stub(body, status);
      const error = await rejection(refreshTokens(REFRESH));
      assert.equal(error.code, code, `${status} ${JSON.stringify(body)}`);
      assert.equal(error.status, status);
      assert.equal(calls.length, 1, "no retries");
      assertClean(error);
    }
  });

  it("reads a network failure or timeout as unavailable", async () => {
    globalThis.fetch = (async () => {
      throw new TypeError(`fetch failed body_do_not_leak ${REFRESH}`);
    }) as typeof fetch;
    const error = await rejection(refreshTokens(REFRESH));
    assert.equal(error.code, "unavailable");
    assert.equal(error.status, 0);
    assertClean(error);
  });

  it("reads a body that stops half way as unavailable", async () => {
    globalThis.fetch = (async () =>
      new Response(
        new ReadableStream({
          pull() {
            throw new TypeError("body_do_not_leak");
          },
        }),
      )) as typeof fetch;
    const error = await rejection(refreshTokens(REFRESH));
    assert.equal(error.code, "unavailable");
    assert.equal(error.status, 0);
    assertClean(error);
  });
});

describe("revokeAccess", () => {
  it("posts the token and accepts an empty answer", async () => {
    stub("");
    await revokeAccess(ACCESS);
    assert.equal(calls[0].url, "https://open.tiktokapis.com/v2/oauth/revoke/");
    assert.equal(calls[0].init.method, "POST");
    assert.equal(
      headers(calls[0])["Content-Type"],
      "application/x-www-form-urlencoded",
    );
    assert.deepEqual(form(calls[0]), {
      client_key: ENV.TIKTOK_CLIENT_KEY,
      client_secret: ENV.TIKTOK_CLIENT_SECRET,
      token: ACCESS,
    });
  });

  it("throws on an error answer", async () => {
    stub({ error: "invalid_grant", error_description: "body_do_not_leak" });
    const error = await rejection(revokeAccess(ACCESS));
    assert.equal(error.code, "refused");
    assertClean(error);

    stub("", 500);
    assert.equal((await rejection(revokeAccess(ACCESS))).code, "unavailable");
  });
});

describe("fetchAccount", () => {
  const user = {
    open_id: "open-1",
    username: "Ada.Lagos_1",
    follower_count: 5400,
  };

  it("treats a non-ASCII or malformed username as no username", async () => {
    // U+212A (Kelvin sign) lower-cases to ASCII k.
    for (const username of ["\u212Aelly", "a", "ada cooks", "x".repeat(25)]) {
      stub(data({ user: { ...user, username } }));
      assert.equal(
        (await fetchAccount(ACCESS, [...TIKTOK_SCOPES])).handle,
        null,
      );
    }
  });

  it("asks for the handle and followers and lower-cases the handle", async () => {
    stub(data({ user }));
    const account = await fetchAccount(ACCESS, [...TIKTOK_SCOPES]);
    assert.deepEqual(account, {
      openId: "open-1",
      handle: "ada.lagos_1",
      followerCount: 5400,
    });
    assert.equal(
      calls[0].url,
      "https://open.tiktokapis.com/v2/user/info/?fields=open_id,username,follower_count",
    );
    assert.equal(calls[0].init.method, "GET");
    assert.equal(headers(calls[0]).Authorization, `Bearer ${ACCESS}`);
    assert.equal(calls[0].init.body, undefined);
    assert.ok(calls[0].init.signal);
  });

  it("gives no follower count when stats were not granted", async () => {
    stub(data({ user }));
    const account = await fetchAccount(ACCESS, [
      "user.info.basic",
      "user.info.profile",
    ]);
    assert.equal(account.followerCount, null);
    assert.equal(account.handle, "ada.lagos_1");
    assert.equal(
      new URL(calls[0].url).searchParams.get("fields"),
      "open_id,username",
    );
  });

  it("gives no handle when the profile was not granted", async () => {
    stub(data({ user }));
    const account = await fetchAccount(ACCESS, [
      "user.info.basic",
      "user.info.stats",
    ]);
    assert.equal(account.handle, null);
    assert.equal(account.followerCount, 5400);
    assert.equal(
      new URL(calls[0].url).searchParams.get("fields"),
      "open_id,follower_count",
    );
  });

  it("keeps a count of zero and drops one that isn't a whole number", async () => {
    stub(data({ user: { ...user, follower_count: 0 } }));
    assert.equal(
      (await fetchAccount(ACCESS, [...TIKTOK_SCOPES])).followerCount,
      0,
    );
    stub(data({ user: { open_id: "open-1", follower_count: -1 } }));
    const account = await fetchAccount(ACCESS, [...TIKTOK_SCOPES]);
    assert.equal(account.followerCount, null);
    assert.equal(account.handle, null);
  });

  it("reads TikTok's error codes", async () => {
    const cases = [
      [401, "access_token_invalid", "refused"],
      [401, "scope_not_authorized", "refused"],
      [200, "invalid_params", "refused"],
      [429, "rate_limit_exceeded", "rate_limited"],
      [200, "rate_limit_exceeded", "rate_limited"],
      [500, "internal_error", "unavailable"],
      [200, "internal_error", "unavailable"],
    ] as const;
    for (const [status, tiktokCode, code] of cases) {
      stub(
        {
          data: {},
          error: { code: tiktokCode, message: `body_do_not_leak ${ACCESS}` },
        },
        status,
      );
      const error = await rejection(fetchAccount(ACCESS, [...TIKTOK_SCOPES]));
      assert.equal(error.code, code, `${status} ${tiktokCode}`);
      assert.equal(error.status, status);
      assertClean(error);
    }
  });

  it("refuses an unreadable or empty answer", async () => {
    for (const body of ["body_do_not_leak", {}, data({}), data({ user: {} })]) {
      stub(body);
      const error = await rejection(fetchAccount(ACCESS, [...TIKTOK_SCOPES]));
      assert.equal(error.code, "unknown", JSON.stringify(body));
      assertClean(error);
    }
  });
});

describe("listVideos", () => {
  it("asks for 20 videos and maps them", async () => {
    stub(data({ videos: [video], cursor: 1_759_000_000_000, has_more: true }));
    const page = await listVideos(ACCESS, null);
    assert.deepEqual(page, {
      videos: [mappedVideo],
      nextCursor: 1_759_000_000_000,
    });
    assert.equal(
      calls[0].url,
      `https://open.tiktokapis.com/v2/video/list/?fields=${VIDEO_FIELDS}`,
    );
    assert.equal(calls[0].init.method, "POST");
    assert.equal(headers(calls[0]).Authorization, `Bearer ${ACCESS}`);
    assert.equal(headers(calls[0])["Content-Type"], "application/json");
    assert.deepEqual(json(calls[0]), { max_count: 20 });
  });

  it("sends the cursor and stops when there are no more", async () => {
    stub(data({ videos: [], cursor: 1_758_000_000_000, has_more: false }));
    const page = await listVideos(ACCESS, 1_759_000_000_000);
    assert.deepEqual(page, { videos: [], nextCursor: null });
    assert.deepEqual(json(calls[0]), {
      max_count: 20,
      cursor: 1_759_000_000_000,
    });
  });

  it("never makes up a figure for a video", async () => {
    for (const broken of [
      { id: "" },
      { id: 7301234567890 },
      { create_time: undefined },
      { view_count: undefined },
      { like_count: "30" },
      { comment_count: -1 },
      { share_count: 1.5 },
    ]) {
      stub(data({ videos: [{ ...video, ...broken }], has_more: false }));
      const error = await rejection(listVideos(ACCESS, null));
      assert.equal(error.code, "unknown", JSON.stringify(broken));
    }
    stub(data({ has_more: false }));
    assert.equal((await rejection(listVideos(ACCESS, null))).code, "unknown");
  });
});

describe("queryVideos", () => {
  const ids = Array.from({ length: 20 }, (_, index) => String(1000 + index));

  it("asks for the given ids and maps what comes back", async () => {
    stub(data({ videos: [video] }));
    assert.deepEqual(await queryVideos(ACCESS, ids), [mappedVideo]);
    assert.equal(
      calls[0].url,
      `https://open.tiktokapis.com/v2/video/query/?fields=${VIDEO_FIELDS}`,
    );
    assert.equal(calls[0].init.method, "POST");
    assert.equal(headers(calls[0]).Authorization, `Bearer ${ACCESS}`);
    assert.equal(headers(calls[0])["Content-Type"], "application/json");
    assert.deepEqual(json(calls[0]), { filters: { video_ids: ids } });
  });

  it("takes at most 20 ids and asks nothing for none", async () => {
    stub(data({ videos: [] }));
    await assert.rejects(queryVideos(ACCESS, [...ids, "9"]), {
      name: "Error",
      message: "queryVideos takes at most 20 ids",
    });
    assert.deepEqual(await queryVideos(ACCESS, []), []);
    assert.equal(calls.length, 0);
  });

  it("is refused when TikTok rejects the ids", async () => {
    stub(
      { error: { code: "invalid_params", message: "body_do_not_leak" } },
      400,
    );
    const error = await rejection(queryVideos(ACCESS, ["1"]));
    assert.equal(error.code, "refused");
    assertClean(error);
  });
});
