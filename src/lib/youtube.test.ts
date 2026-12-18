import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { inspect } from "node:util";

import {
  YOUTUBE_SCOPE,
  YoutubeError,
  authorizeUrl,
  codeChallenge,
  exchangeCode,
  fetchChannels,
  fetchVideos,
  listUploads,
  parseDuration,
  refreshTokens,
  revokeAccess,
  youtubeIsLongVideo,
} from "./youtube.ts";

const ENV = {
  YOUTUBE_CLIENT_ID: "client_id_test_1.apps.googleusercontent.com",
  YOUTUBE_CLIENT_SECRET: "client_secret_do_not_leak",
};
const ACCESS = "ya29.access_do_not_leak";
const REFRESH = "1//refresh_do_not_leak";
const REDIRECT = "https://pitchype.test/api/connect/youtube/callback";
const DAY_MS = 86_400_000;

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

/** One answer per call, in order; the last one repeats. */
function stubEach(bodies: unknown[]) {
  globalThis.fetch = (async (
    url: string | URL | Request,
    init?: RequestInit,
  ) => {
    calls.push({ url: String(url), init: init ?? {} });
    const body = bodies[Math.min(calls.length - 1, bodies.length - 1)];
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
}

function headers(call: Call): Record<string, string> {
  return call.init.headers as Record<string, string>;
}

function form(call: Call): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(String(call.init.body)));
}

function query(call: Call): URLSearchParams {
  return new URL(call.url).searchParams;
}

async function rejection(promise: Promise<unknown>): Promise<YoutubeError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof YoutubeError, "expected a YoutubeError");
    return error;
  }
  assert.fail("expected the call to throw");
}

/** Nothing secret, and nothing Google said, may be anywhere on the error. */
function assertClean(error: YoutubeError) {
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
  expires_in: 3599,
  refresh_token: REFRESH,
  scope: YOUTUBE_SCOPE,
  token_type: "Bearer",
};

function apiError(status: number, reason?: string) {
  return {
    error: {
      code: status,
      message: "body_do_not_leak " + ACCESS,
      errors:
        reason === undefined
          ? []
          : [{ reason, message: "body_do_not_leak", domain: "youtube.quota" }],
    },
  };
}

const exchange = () =>
  exchangeCode({ code: "code-1", verifier: "ver-1", redirectUri: REDIRECT });

describe("scope and PKCE", () => {
  it("asks for the read-only scope", () => {
    assert.equal(
      YOUTUBE_SCOPE,
      "https://www.googleapis.com/auth/youtube.readonly",
    );
  });

  it("makes the base64url SHA-256 challenge (RFC 7636 appendix B)", () => {
    assert.equal(
      codeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });
});

describe("authorizeUrl", () => {
  it("carries the client id, scope, state, challenge and offline consent", () => {
    const url = new URL(
      authorizeUrl({
        state: "st-1",
        verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
        redirectUri: REDIRECT,
      }),
    );
    assert.equal(
      `${url.origin}${url.pathname}`,
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      client_id: ENV.YOUTUBE_CLIENT_ID,
      redirect_uri: REDIRECT,
      response_type: "code",
      scope: YOUTUBE_SCOPE,
      state: "st-1",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
      access_type: "offline",
      prompt: "consent",
    });
    assert.ok(!url.href.includes(ENV.YOUTUBE_CLIENT_SECRET));
    assert.ok(!url.href.includes("dBjftJeZ4CVP"), "the verifier stays home");
  });

  it("refuses to build a link with no client id", () => {
    delete process.env.YOUTUBE_CLIENT_ID;
    assert.throws(
      () => authorizeUrl({ state: "s", verifier: "v", redirectUri: REDIRECT }),
      { name: "YoutubeError", message: "YOUTUBE_CLIENT_ID is not set" },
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
    assert.equal(calls[0].url, "https://oauth2.googleapis.com/token");
    assert.equal(calls[0].init.method, "POST");
    assert.equal(
      headers(calls[0])["Content-Type"],
      "application/x-www-form-urlencoded",
    );
    assert.deepEqual(form(calls[0]), {
      client_id: ENV.YOUTUBE_CLIENT_ID,
      client_secret: ENV.YOUTUBE_CLIENT_SECRET,
      code: "code-1",
      grant_type: "authorization_code",
      redirect_uri: REDIRECT,
      code_verifier: "ver-1",
    });

    assert.equal(tokens.accessToken, ACCESS);
    assert.equal(tokens.refreshToken, REFRESH);
    assert.deepEqual(tokens.grantedScopes, [YOUTUBE_SCOPE]);
    const access = tokens.accessExpiresAt.getTime();
    assert.ok(access >= before + 3599_000 && access <= after + 3599_000);
    const refresh = tokens.refreshExpiresAt.getTime();
    assert.ok(
      refresh >= before + 180 * DAY_MS && refresh <= after + 180 * DAY_MS,
      "no refresh lifetime from Google means 180 days from the call",
    );
  });

  it("splits the granted scopes on spaces", async () => {
    stub({ ...tokenBody, scope: `${YOUTUBE_SCOPE}  openid` });
    const tokens = await exchange();
    assert.deepEqual(tokens.grantedScopes, [YOUTUBE_SCOPE, "openid"]);
  });

  it("uses refresh_token_expires_in when Google sends it", async () => {
    stub({ ...tokenBody, refresh_token_expires_in: 604800 });
    const before = Date.now();
    const tokens = await exchange();
    const after = Date.now();
    const refresh = tokens.refreshExpiresAt.getTime();
    assert.ok(refresh >= before + 604800_000 && refresh <= after + 604800_000);
  });

  it("gives up after 15 seconds", async () => {
    const timeout = mock.method(AbortSignal, "timeout");
    stub(tokenBody);
    await exchange();
    assert.equal(timeout.mock.calls[0].arguments[0], 15_000);
    assert.ok(calls[0].init.signal);
  });

  it("reads 400 invalid_grant as refused", async () => {
    stub(
      {
        error: "invalid_grant",
        error_description: `body_do_not_leak ${ACCESS}`,
      },
      400,
    );
    const error = await rejection(exchange());
    assert.equal(error.code, "refused");
    assert.equal(error.status, 400);
    assertClean(error);
  });

  it("does not call our own misconfiguration a refusal", async () => {
    // "refused" makes a caller drop the creator's connection.
    for (const [status, oauthError] of [
      [400, "invalid_request"],
      [400, "redirect_uri_mismatch"],
      [401, "invalid_client"],
    ] as const) {
      stub(
        { error: oauthError, error_description: "body_do_not_leak" },
        status,
      );
      const error = await rejection(refreshTokens(REFRESH));
      assert.equal(error.code, "unknown", `${status} ${oauthError}`);
      assertClean(error);
    }
  });

  it("refuses an answer with a token or lifetime missing", async () => {
    for (const broken of [
      { access_token: "" },
      { refresh_token: undefined },
      { expires_in: undefined },
      { expires_in: "3599" },
      { scope: undefined },
    ]) {
      stub({ ...tokenBody, ...broken });
      const error = await rejection(exchange());
      assert.equal(error.code, "unknown", JSON.stringify(broken));
      assertClean(error);
    }
  });

  it("sends nothing when YouTube isn't configured", async () => {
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
  it("posts the refresh token and returns the tokens", async () => {
    stub({ ...tokenBody, refresh_token: "1//new" });
    const tokens = await refreshTokens(REFRESH);
    assert.equal(tokens.refreshToken, "1//new");
    assert.equal(calls[0].url, "https://oauth2.googleapis.com/token");
    assert.deepEqual(form(calls[0]), {
      client_id: ENV.YOUTUBE_CLIENT_ID,
      client_secret: ENV.YOUTUBE_CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: REFRESH,
    });
  });

  it("keeps the old refresh token when Google sends no new one", async () => {
    stub({ ...tokenBody, refresh_token: undefined });
    const before = Date.now();
    const tokens = await refreshTokens(REFRESH);
    const after = Date.now();
    assert.equal(tokens.refreshToken, REFRESH);
    assert.equal(tokens.accessToken, ACCESS);
    const refresh = tokens.refreshExpiresAt.getTime();
    assert.ok(
      refresh >= before + 180 * DAY_MS && refresh <= after + 180 * DAY_MS,
    );
  });

  it("uses refresh_token_expires_in on a refresh too", async () => {
    stub({ ...tokenBody, refresh_token_expires_in: 3600 });
    const before = Date.now();
    const tokens = await refreshTokens(REFRESH);
    const after = Date.now();
    const refresh = tokens.refreshExpiresAt.getTime();
    assert.ok(refresh >= before + 3600_000 && refresh <= after + 3600_000);
  });

  it("is refused when Google no longer accepts the grant", async () => {
    stub(
      { error: "invalid_grant", error_description: "body_do_not_leak" },
      400,
    );
    const error = await rejection(refreshTokens(REFRESH));
    assert.equal(error.code, "refused");
    assertClean(error);
  });

  it("separates rate limits and outages from refusals", async () => {
    const cases = [
      [429, "body_do_not_leak", "rate_limited"],
      [500, "<html>body_do_not_leak</html>", "unavailable"],
      [503, { error: "temporarily_unavailable" }, "unavailable"],
      [400, "body_do_not_leak", "unknown"],
      [400, { error: "invalid_request" }, "unknown"],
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
    assert.equal(calls[0].url, "https://oauth2.googleapis.com/revoke");
    assert.equal(calls[0].init.method, "POST");
    assert.equal(
      headers(calls[0])["Content-Type"],
      "application/x-www-form-urlencoded",
    );
    assert.deepEqual(form(calls[0]), { token: ACCESS });
  });

  it("throws on an error answer", async () => {
    stub(
      { error: "invalid_token", error_description: "body_do_not_leak" },
      400,
    );
    const error = await rejection(revokeAccess(ACCESS));
    assert.equal(error.code, "unknown");
    assertClean(error);

    stub("", 500);
    assert.equal((await rejection(revokeAccess(ACCESS))).code, "unavailable");
  });
});

describe("the Data API's errors", () => {
  const cases = [
    [401, undefined, "refused"],
    [403, "quotaExceeded", "quota"],
    [403, "dailyLimitExceeded", "quota"],
    [403, "rateLimitExceeded", "rate_limited"],
    [403, "userRateLimitExceeded", "rate_limited"],
    [403, "forbidden", "unknown"],
    [403, undefined, "unknown"],
    [429, "rateLimitExceeded", "rate_limited"],
    [500, undefined, "unavailable"],
    [503, undefined, "unavailable"],
    [400, "badRequest", "unknown"],
    [404, "playlistNotFound", "unknown"],
  ] as const;

  it("reads status and reason the same way for every call", async () => {
    const calls = [
      () => fetchChannels(ACCESS),
      () => listUploads(ACCESS, "UUabc"),
      () => fetchVideos(ACCESS, ["v1"]),
    ];
    for (const call of calls) {
      for (const [status, reason, code] of cases) {
        stub(apiError(status, reason), status);
        const error = await rejection(call());
        assert.equal(error.code, code, `${status} ${reason}`);
        assert.equal(error.status, status);
        assertClean(error);
      }
    }
  });

  it("reads an unparseable error body by its status alone", async () => {
    stub("<html>body_do_not_leak</html>", 403);
    const error = await rejection(fetchChannels(ACCESS));
    assert.equal(error.code, "unknown");
    assertClean(error);
  });

  it("reads a network failure as unavailable", async () => {
    globalThis.fetch = (async () => {
      throw new TypeError(`fetch failed body_do_not_leak ${ACCESS}`);
    }) as typeof fetch;
    const error = await rejection(fetchChannels(ACCESS));
    assert.equal(error.code, "unavailable");
    assert.equal(error.status, 0);
    assertClean(error);
  });
});

describe("fetchChannels", () => {
  const channel = {
    id: "UCabc123",
    snippet: { customUrl: "@Ada.Lagos" },
    statistics: { subscriberCount: "5400", hiddenSubscriberCount: false },
    contentDetails: { relatedPlaylists: { uploads: "UUabc123" } },
  };

  it("asks for the owner's channels and maps them", async () => {
    stub({ items: [channel] });
    const channels = await fetchChannels(ACCESS);
    assert.deepEqual(channels, [
      {
        id: "UCabc123",
        handle: "ada.lagos",
        subscriberCount: 5400,
        uploadsPlaylistId: "UUabc123",
      },
    ]);
    assert.equal(calls[0].init.method, "GET");
    assert.equal(headers(calls[0]).Authorization, `Bearer ${ACCESS}`);
    assert.equal(calls[0].init.body, undefined);
    assert.ok(calls[0].init.signal);
    const url = new URL(calls[0].url);
    assert.equal(
      `${url.origin}${url.pathname}`,
      "https://www.googleapis.com/youtube/v3/channels",
    );
    assert.equal(
      query(calls[0]).get("part"),
      "id,snippet,statistics,contentDetails",
    );
    assert.equal(query(calls[0]).get("mine"), "true");
  });

  it("has no handle unless customUrl is an ASCII @handle", async () => {
    // U+212A (Kelvin sign) lower-cases to ASCII k, so "@Kelly" would match the
    // profile handle "kelly" without being it.
    stub({
      items: [
        { ...channel, snippet: { customUrl: "@\u212Aelly" } },
        { ...channel, id: "UC2", snippet: { customUrl: "adacooks" } },
        { ...channel, id: "UC3", snippet: { customUrl: "@ab" } },
        { ...channel, id: "UC4", snippet: {} },
      ],
    });
    const channels = await fetchChannels(ACCESS);
    assert.deepEqual(
      channels.map((c) => c.handle),
      [null, null, null, null],
    );
  });

  it("gives a null count when the subscriber count is hidden", async () => {
    stub({
      items: [
        {
          ...channel,
          statistics: { subscriberCount: "0", hiddenSubscriberCount: true },
        },
      ],
    });
    assert.equal((await fetchChannels(ACCESS))[0].subscriberCount, null);
  });

  it("keeps a visible count of zero and drops a missing one", async () => {
    stub({
      items: [
        { ...channel, statistics: { subscriberCount: "0" } },
        { ...channel, id: "UCtwo", statistics: {} },
      ],
    });
    const channels = await fetchChannels(ACCESS);
    assert.equal(channels[0].subscriberCount, 0);
    assert.equal(channels[1].subscriberCount, null);
  });

  it("has no handle or uploads playlist when Google shows none", async () => {
    stub({ items: [{ id: "UCabc123", snippet: {}, statistics: {} }] });
    assert.deepEqual(await fetchChannels(ACCESS), [
      {
        id: "UCabc123",
        handle: null,
        subscriberCount: null,
        uploadsPlaylistId: null,
      },
    ]);
  });

  it("returns every channel of a brand account, and none for no channel", async () => {
    stub({ items: [channel, { ...channel, id: "UCtwo" }] });
    assert.equal((await fetchChannels(ACCESS)).length, 2);
    stub({ kind: "youtube#channelListResponse" });
    assert.deepEqual(await fetchChannels(ACCESS), []);
  });

  it("refuses a channel without an id", async () => {
    stub({ items: [{ ...channel, id: "" }] });
    const error = await rejection(fetchChannels(ACCESS));
    assert.equal(error.code, "unknown");
  });
});

describe("listUploads", () => {
  const item = (videoId: string, publishedAt: string) => ({
    contentDetails: { videoId, videoPublishedAt: publishedAt },
  });

  it("asks for up to 50 uploads and maps them in Google's order", async () => {
    stub({
      items: [
        item("v2", "2026-12-01T10:00:00Z"),
        item("v1", "2026-11-01T10:00:00Z"),
      ],
    });
    const uploads = await listUploads(ACCESS, "UUabc123");
    assert.deepEqual(uploads, [
      { videoId: "v2", publishedAt: new Date("2026-12-01T10:00:00Z") },
      { videoId: "v1", publishedAt: new Date("2026-11-01T10:00:00Z") },
    ]);
    const url = new URL(calls[0].url);
    assert.equal(
      `${url.origin}${url.pathname}`,
      "https://www.googleapis.com/youtube/v3/playlistItems",
    );
    assert.equal(query(calls[0]).get("part"), "contentDetails");
    assert.equal(query(calls[0]).get("playlistId"), "UUabc123");
    assert.equal(query(calls[0]).get("maxResults"), "50");
    assert.equal(headers(calls[0]).Authorization, `Bearer ${ACCESS}`);
  });

  it("asks for fewer when told, and never for more than 50", async () => {
    stub({ items: [] });
    await listUploads(ACCESS, "UUabc123", 10);
    await listUploads(ACCESS, "UUabc123", 500);
    assert.equal(query(calls[0]).get("maxResults"), "10");
    assert.equal(query(calls[1]).get("maxResults"), "50");
  });

  it("leaves out an item that has no publish date", async () => {
    stub({
      items: [
        { contentDetails: { videoId: "private" } },
        item("v1", "2026-11-01T10:00:00Z"),
      ],
    });
    assert.deepEqual(
      (await listUploads(ACCESS, "UUabc123")).map((upload) => upload.videoId),
      ["v1"],
    );
  });

  it("refuses an answer with no list", async () => {
    stub({});
    assert.equal(
      (await rejection(listUploads(ACCESS, "UUabc123"))).code,
      "unknown",
    );
  });
});

describe("fetchVideos", () => {
  const video = {
    id: "vid1",
    snippet: { channelId: "UCabc123", publishedAt: "2026-12-01T10:00:00Z" },
    statistics: { viewCount: "1200", likeCount: "30", commentCount: "4" },
    contentDetails: { duration: "PT3M" },
    status: { privacyStatus: "public" },
    fileDetails: { videoStreams: [{ widthPixels: 1920, heightPixels: 1080 }] },
  };

  it("asks for the figures and maps a video", async () => {
    stub({ items: [video] });
    assert.deepEqual(await fetchVideos(ACCESS, ["vid1"]), [
      {
        id: "vid1",
        channelId: "UCabc123",
        publishedAt: new Date("2026-12-01T10:00:00Z"),
        views: 1200,
        likes: 30,
        comments: 4,
        durationSeconds: 180,
        widthPixels: null,
        heightPixels: null,
        privacy: "public",
      },
    ]);
    const url = new URL(calls[0].url);
    assert.equal(
      `${url.origin}${url.pathname}`,
      "https://www.googleapis.com/youtube/v3/videos",
    );
    // Not the owner's own uploads: no owner-only part, so no dimensions even
    // if the answer carried some.
    assert.equal(
      query(calls[0]).get("part"),
      "snippet,statistics,contentDetails,status",
    );
    assert.equal(query(calls[0]).get("id"), "vid1");
    assert.equal(headers(calls[0]).Authorization, `Bearer ${ACCESS}`);
  });

  it("gives null for a hidden like count and turned-off comments, never zero", async () => {
    stub({
      items: [
        { ...video, statistics: { viewCount: "1200" } },
        {
          ...video,
          id: "vid2",
          statistics: { viewCount: "0", likeCount: "0" },
        },
      ],
    });
    const videos = await fetchVideos(ACCESS, ["vid1", "vid2"]);
    assert.equal(videos[0].likes, null);
    assert.equal(videos[0].comments, null);
    assert.equal(videos[1].views, 0);
    assert.equal(videos[1].likes, 0);
    assert.equal(videos[1].comments, null);
  });

  it("maps the privacy status, and null when Google sends none", async () => {
    stub({
      items: [
        { ...video, status: { privacyStatus: "private" } },
        { ...video, id: "vid2", status: undefined },
      ],
    });
    const videos = await fetchVideos(ACCESS, ["vid1", "vid2"]);
    assert.equal(videos[0].privacy, "private");
    assert.equal(videos[1].privacy, null);
  });

  it("gives null views when Google sends no view count", async () => {
    stub({ items: [{ ...video, statistics: {} }] });
    assert.equal((await fetchVideos(ACCESS, ["vid1"]))[0].views, null);
  });

  it("asks for file details and reads the dimensions when told to", async () => {
    stub({ items: [video] });
    const [mapped] = await fetchVideos(ACCESS, ["vid1"], {
      includeFileDetails: true,
    });
    assert.equal(
      query(calls[0]).get("part"),
      "snippet,statistics,contentDetails,status,fileDetails",
    );
    assert.equal(mapped.widthPixels, 1920);
    assert.equal(mapped.heightPixels, 1080);
  });

  it("has no dimensions when Google sends no file details", async () => {
    stub({ items: [{ ...video, fileDetails: undefined }] });
    const [mapped] = await fetchVideos(ACCESS, ["vid1"], {
      includeFileDetails: true,
    });
    assert.equal(mapped.widthPixels, null);
    assert.equal(mapped.heightPixels, null);
  });

  it("splits 120 ids into three calls of at most 50", async () => {
    const ids = Array.from({ length: 120 }, (_, index) => `v${index}`);
    stubEach([
      { items: ids.slice(0, 50).map((id) => ({ ...video, id })) },
      { items: ids.slice(50, 100).map((id) => ({ ...video, id })) },
      { items: ids.slice(100).map((id) => ({ ...video, id })) },
    ]);
    const videos = await fetchVideos(ACCESS, ids);
    assert.equal(calls.length, 3);
    assert.deepEqual(
      calls.map((call) => query(call).get("id")?.split(",").length),
      [50, 50, 20],
    );
    assert.deepEqual(
      videos.map((mapped) => mapped.id),
      ids,
    );
  });

  it("asks nothing for no ids, and a video Google doesn't return is absent", async () => {
    stub({ items: [] });
    assert.deepEqual(await fetchVideos(ACCESS, []), []);
    assert.equal(calls.length, 0);
    assert.deepEqual(await fetchVideos(ACCESS, ["gone"]), []);
    assert.equal(calls.length, 1);
  });

  it("never makes up a video", async () => {
    for (const broken of [
      { id: "" },
      { snippet: { publishedAt: "2026-12-01T10:00:00Z" } },
      { snippet: { channelId: "UCabc123", publishedAt: "not a date" } },
      { statistics: { viewCount: "-1" } },
      { contentDetails: {} },
      { contentDetails: { duration: "3 minutes" } },
    ]) {
      stub({ items: [{ ...video, ...broken }] });
      const error = await rejection(fetchVideos(ACCESS, ["vid1"]));
      assert.equal(error.code, "unknown", JSON.stringify(broken));
      assertClean(error);
    }
  });
});

describe("parseDuration", () => {
  it("reads ISO 8601 durations as seconds", () => {
    assert.equal(parseDuration("PT3M"), 180);
    assert.equal(parseDuration("PT1H0M5S"), 3605);
    assert.equal(parseDuration("PT45S"), 45);
    assert.equal(parseDuration("PT1M1S"), 61);
    assert.equal(parseDuration("P1DT1H"), 90000);
    assert.equal(parseDuration("P0D"), 0);
  });
});

describe("youtubeIsLongVideo", () => {
  const shape = (
    durationSeconds: number,
    widthPixels: number | null,
    heightPixels: number | null,
  ) => youtubeIsLongVideo({ durationSeconds, widthPixels, heightPixels });

  it("counts anything over 180 seconds, in any shape", () => {
    assert.equal(shape(181, 1080, 1920), true);
    assert.equal(shape(181, 1920, 1080), true);
    assert.equal(shape(181, 1080, 1080), true);
    assert.equal(shape(181, null, null), true);
  });

  it("counts 180 seconds only when it is landscape", () => {
    assert.equal(shape(180, 1080, 1920), false);
    assert.equal(shape(180, 1080, 1080), false);
    assert.equal(shape(180, 1920, 1080), true);
  });

  it("leaves out a short video of unknown shape, the safe side", () => {
    assert.equal(shape(90, null, null), false);
    assert.equal(shape(180, 1920, null), false);
    assert.equal(shape(180, null, 1080), false);
  });
});
