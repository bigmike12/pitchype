import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { inspect } from "node:util";

import {
  INSTAGRAM_SCOPES,
  InstagramError,
  authorizeUrl,
  exchangeCode,
  fetchAccount,
  fetchInsights,
  instagramShortcode,
  listMedia,
  refreshLongLived,
  revokeAccess,
} from "./instagram.ts";

const SECRET = "secret_do_not_leak";
const SHORT = "short_token_do_not_leak";
const LONG = "long_token_do_not_leak";
const REDIRECT = "https://pitchype.test/api/connect/instagram/callback";

type Call = { url: string; init: RequestInit };
let calls: Call[] = [];
const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

function stubEach(answers: { body?: unknown; status?: number; throws?: boolean }[]) {
  calls = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const a = answers[Math.min(calls.length - 1, answers.length - 1)];
    if (a.throws) throw new Error(`boom ${SECRET} ${SHORT}`);
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200 });
  }) as typeof fetch;
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    assert.ok(e instanceof InstagramError);
    for (const s of [SECRET, SHORT, LONG]) {
      assert.ok(!e.message.includes(s));
      assert.ok(!inspect(e).includes(s));
    }
    return e.code;
  }
  return "none";
}

describe("authorizeUrl", () => {
  it("carries client, redirect, state and both scopes, no PKCE", () => {
    const u = new URL(authorizeUrl({ clientId: "cid", redirectUri: REDIRECT, state: "st" }));
    assert.equal(u.origin + u.pathname, "https://www.instagram.com/oauth/authorize");
    assert.equal(u.searchParams.get("client_id"), "cid");
    assert.equal(u.searchParams.get("redirect_uri"), REDIRECT);
    assert.equal(u.searchParams.get("state"), "st");
    assert.equal(u.searchParams.get("response_type"), "code");
    assert.equal(u.searchParams.get("scope"), INSTAGRAM_SCOPES.join(","));
    assert.equal(u.searchParams.get("code_challenge"), null);
  });
});

describe("tokens", () => {
  it("exchanges short then long and returns one set", async () => {
    stubEach([
      { body: { data: [{ access_token: SHORT, user_id: "1", permissions: "instagram_business_basic,instagram_business_manage_insights" }] } },
      { body: { access_token: LONG, token_type: "bearer", expires_in: 5183944 } },
    ]);
    const before = Date.now();
    const t = await exchangeCode({ clientId: "cid", clientSecret: SECRET, redirectUri: REDIRECT, code: "c#_" });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, "https://api.instagram.com/oauth/access_token");
    assert.equal(calls[0].init.method, "POST");
    assert.equal(new URLSearchParams(String(calls[0].init.body)).get("code"), "c");
    const second = new URL(calls[1].url);
    assert.equal(second.origin + second.pathname, "https://graph.instagram.com/access_token");
    assert.equal(second.searchParams.get("grant_type"), "ig_exchange_token");
    assert.equal(second.searchParams.get("access_token"), SHORT);
    assert.equal((calls[1].init.headers as Record<string, string> | undefined)?.Authorization, undefined);
    assert.equal(t.accessToken, LONG);
    assert.equal(t.refreshToken, LONG);
    assert.equal(t.accessExpiresAt.getTime(), t.refreshExpiresAt.getTime());
    assert.ok(t.accessExpiresAt.getTime() >= before + 5183944 * 1000);
    assert.deepEqual(t.grantedScopes, [...INSTAGRAM_SCOPES]);
  });

  it("stores at most 60 days, whatever expires_in says", async () => {
    const SIXTY_DAYS_MS = 60 * 24 * 3_600_000;
    stubEach([
      { body: { data: [{ access_token: SHORT, user_id: "1", permissions: "instagram_business_basic" }] } },
      { body: { access_token: LONG, expires_in: 90 * 24 * 3600 } },
    ]);
    const before = Date.now();
    const t = await exchangeCode({ clientId: "cid", clientSecret: SECRET, redirectUri: REDIRECT, code: "c" });
    const after = Date.now();
    assert.ok(t.accessExpiresAt.getTime() >= before + SIXTY_DAYS_MS);
    assert.ok(t.accessExpiresAt.getTime() <= after + SIXTY_DAYS_MS);
    assert.equal(t.refreshExpiresAt.getTime(), t.accessExpiresAt.getTime());

    stubEach([{ body: { access_token: "new_tok", expires_in: 90 * 24 * 3600 } }]);
    const r = await refreshLongLived(LONG);
    assert.ok(r.accessExpiresAt.getTime() <= Date.now() + SIXTY_DAYS_MS);
  });

  it("keeps an expiry under 60 days as sent", async () => {
    stubEach([{ body: { access_token: "new_tok", expires_in: 30 * 24 * 3600 } }]);
    const before = Date.now();
    const r = await refreshLongLived(LONG);
    const after = Date.now();
    assert.ok(r.accessExpiresAt.getTime() >= before + 30 * 24 * 3_600_000);
    assert.ok(r.accessExpiresAt.getTime() <= after + 30 * 24 * 3_600_000);
  });

  it("accepts a flat short-lived answer", async () => {
    stubEach([
      { body: { access_token: SHORT, user_id: 1, permissions: ["instagram_business_basic"] } },
      { body: { access_token: LONG, expires_in: 100 } },
    ]);
    const t = await exchangeCode({ clientId: "cid", clientSecret: SECRET, redirectUri: REDIRECT, code: "c" });
    assert.deepEqual(t.grantedScopes, ["instagram_business_basic"]);
  });

  it("refreshes with the token and returns the new expiry", async () => {
    stubEach([{ body: { access_token: "new_tok", token_type: "bearer", expires_in: 5000 } }]);
    const t = await refreshLongLived(LONG);
    const u = new URL(calls[0].url);
    assert.equal(u.origin + u.pathname, "https://graph.instagram.com/refresh_access_token");
    assert.equal(u.searchParams.get("grant_type"), "ig_refresh_token");
    assert.equal(u.searchParams.get("access_token"), LONG);
    assert.equal(t.refreshToken, "new_tok");
    assert.equal(t.accessExpiresAt.getTime(), t.refreshExpiresAt.getTime());
  });

  it("maps errors to codes without leaking", async () => {
    stubEach([{ status: 400, body: { error: { message: `bad ${LONG}`, type: "OAuthException", code: 190 } } }]);
    assert.equal(await code(refreshLongLived(LONG)), "refused");
    stubEach([{ status: 500 }]);
    assert.equal(await code(refreshLongLived(LONG)), "unavailable");
    stubEach([{ throws: true }]);
    assert.equal(await code(refreshLongLived(LONG)), "unavailable");
    stubEach([{ status: 400, body: { error: { code: 4, message: "x" } } }]);
    assert.equal(await code(refreshLongLived(LONG)), "rate_limited");
    stubEach([{ status: 429 }]);
    assert.equal(await code(refreshLongLived(LONG)), "rate_limited");
    stubEach([{ status: 400, body: { error: { code: 1, message: "x" } } }]);
    assert.equal(await code(refreshLongLived(LONG)), "unknown");
    stubEach([{ status: 400, body: { error_message: SECRET } }]);
    assert.equal(
      await code(exchangeCode({ clientId: "c", clientSecret: SECRET, redirectUri: REDIRECT, code: "x" })),
      "unknown",
    );
  });

  it("revokeAccess does nothing and makes no call", async () => {
    stubEach([{}]);
    await revokeAccess(LONG);
    assert.equal(calls.length, 0);
  });
});

describe("fetchAccount", () => {
  const ok = (username: string, extra = {}) => ({
    body: { user_id: "99", username, account_type: "BUSINESS", followers_count: 120, ...extra },
  });
  it("keeps a good username and reads fields", async () => {
    stubEach([ok("ada.lagos")]);
    const a = await fetchAccount(LONG);
    assert.deepEqual(a, { id: "99", username: "ada.lagos", accountType: "BUSINESS", followers: 120 });
    const u = new URL(calls[0].url);
    assert.equal(u.hostname, "graph.instagram.com");
    assert.equal((calls[0].init.headers as Record<string, string>).Authorization, `Bearer ${LONG}`);
    assert.ok(!u.search.includes(LONG));
  });
  it("nulls bad usernames", async () => {
    for (const name of ["Kelly", "ada cooks", "a".repeat(31)]) {
      stubEach([ok(name)]);
      assert.equal((await fetchAccount(LONG)).username, null);
    }
  });
  it("returns other account types as is and missing followers as null", async () => {
    stubEach([{ body: { user_id: "1", username: "x", account_type: "PERSONAL" } }]);
    const a = await fetchAccount(LONG);
    assert.equal(a.accountType, "PERSONAL");
    assert.equal(a.followers, null);
  });
});

describe("listMedia", () => {
  it("marks reels by permalink, extracts shortcodes, sorts newest first", async () => {
    stubEach([
      {
        body: {
          data: [
            { id: "1", permalink: "https://www.instagram.com/p/AAA/", media_product_type: "FEED", timestamp: "2026-12-01T10:00:00+0000" },
            { id: "2", permalink: "https://www.instagram.com/reel/BBB/", media_product_type: "REELS", timestamp: "2026-12-05T10:00:00+0000" },
            { id: "3", permalink: "https://www.instagram.com/reel/CCC/", timestamp: "2026-12-03T10:00:00+0000" },
            { id: "4", permalink: "https://www.instagram.com/p/DDD/", timestamp: "2026-12-02T10:00:00+0000" },
            { id: "5", timestamp: "2026-12-02T10:00:00+0000" },
            { id: "6", permalink: "https://www.instagram.com/p/EEE/", timestamp: "nope" },
          ],
        },
      },
    ]);
    const { media: m, complete } = await listMedia(LONG, { limit: 10 });
    // Items 5 and 6 are malformed and skipped, so the list is not complete even
    // though Graph returned fewer than the limit.
    assert.equal(complete, false);
    assert.deepEqual(m.map((x) => x.id), ["2", "3", "4", "1"]);
    assert.deepEqual(m.map((x) => x.isReel), [true, true, false, false]);
    assert.equal(m[0].shortcode, "BBB");
    assert.equal(m[0].publishedAt.toISOString(), "2026-12-05T10:00:00.000Z");
    const u = new URL(calls[0].url);
    assert.equal(u.searchParams.get("limit"), "10");
    assert.ok(!u.searchParams.get("fields")!.includes("shortcode"));
    assert.ok(!u.searchParams.get("fields")!.includes("media_product_type"));
  });
});

describe("listMedia completeness", () => {
  const item = (n: number) => ({
    id: String(n),
    permalink: `https://www.instagram.com/p/C${n}/`,
    timestamp: "2026-12-01T10:00:00+0000",
  });
  const page = (count: number) => Array.from({ length: count }, (_, i) => item(i));

  it("is complete when Graph returned fewer than the limit and none was skipped", async () => {
    stubEach([{ body: { data: page(3) } }]);
    const { media, complete } = await listMedia(LONG, { limit: 5 });
    assert.deepEqual([media.length, complete], [3, true]);
  });

  it("is not complete when Graph returned a full page", async () => {
    stubEach([{ body: { data: page(5) } }]);
    assert.equal((await listMedia(LONG, { limit: 5 })).complete, false);
  });

  it("is not complete when a full page had one malformed item, though fewer remain", async () => {
    stubEach([{ body: { data: [...page(4), { id: "x" }] } }]);
    const { media, complete } = await listMedia(LONG, { limit: 5 });
    assert.deepEqual([media.length, complete], [4, false]);
  });

  it("is not complete when a short page had a malformed item (safe side)", async () => {
    stubEach([{ body: { data: [...page(2), { id: "x" }] } }]);
    const { media, complete } = await listMedia(LONG, { limit: 5 });
    assert.deepEqual([media.length, complete], [2, false]);
  });

  it("is not complete when a short page had a permalink with no readable shortcode", async () => {
    // A profile-scoped permalink: the item is kept, but a link matched against
    // this list could be wrongly missed, so the list is not complete.
    const unreadable = {
      id: "u",
      permalink: "https://www.instagram.com/someone/reel/CODE/",
      timestamp: "2026-12-01T10:00:00+0000",
    };
    stubEach([{ body: { data: [...page(2), unreadable] } }]);
    const { media, complete } = await listMedia(LONG, { limit: 5 });
    assert.deepEqual([media.length, complete], [3, false]);
    assert.equal(media.find((m) => m.id === "u")?.shortcode, null);
  });
});

describe("fetchInsights", () => {
  it("maps values, absent views to null, empty to null", async () => {
    stubEach([
      { body: { data: [{ name: "views", values: [{ value: 500 }] }, { name: "likes", values: [{ value: 7 }] }, { name: "comments", values: [{ value: 0 }] }, { name: "shares", values: [{ value: 2 }] }] } },
      { body: { data: [{ name: "likes", values: [{ value: 3 }] }] } },
      { body: { data: [] } },
      { status: 400, body: { error: { code: 100, message: "no" } } },
    ]);
    const r = await fetchInsights(LONG, ["a", "b", "c", "d"]);
    assert.deepEqual(r.get("a"), { views: 500, likes: 7, comments: 0, shares: 2 });
    assert.deepEqual(r.get("b"), { views: null, likes: 3, comments: null, shares: null });
    assert.equal(r.get("c"), null);
    assert.equal(r.get("d"), null);
    assert.ok(!calls[0].url.includes("impressions"));
  });
  it("maps a body without a data array to null", async () => {
    stubEach([{ body: { nope: true } }]);
    assert.equal((await fetchInsights(LONG, ["a"])).get("a"), null);
  });
  it("throws on an outage or rate limit", async () => {
    stubEach([{ status: 503 }]);
    assert.equal(await code(fetchInsights(LONG, ["a"])), "unavailable");
    stubEach([{ status: 400, body: { error: { code: 17, message: "x" } } }]);
    assert.equal(await code(fetchInsights(LONG, ["a"])), "rate_limited");
  });
  it("still fails on a refused token", async () => {
    stubEach([{ status: 400, body: { error: { code: 190, message: "x" } } }]);
    assert.equal(await code(fetchInsights(LONG, ["a"])), "refused");
  });
  it("maps a permission error on one media to null and goes on", async () => {
    // Meta can say "Not enough viewers" (#10) for a single low-view Reel.
    stubEach([
      { status: 403, body: { error: { code: 10, message: "x" } } },
      { body: { data: [{ name: "views", values: [{ value: 9 }] }] } },
      { status: 400, body: { error: { code: 230, message: "x" } } },
    ]);
    const r = await fetchInsights(LONG, ["a", "b", "c"]);
    assert.equal(r.get("a"), null);
    assert.deepEqual(r.get("b"), { views: 9, likes: null, comments: null, shares: null });
    assert.equal(r.get("c"), null);
  });
  it("fails with permission only when every media was refused", async () => {
    for (const graphCode of [10, 200, 230, 299]) {
      stubEach([
        { status: 403, body: { error: { code: graphCode, message: "x" } } },
        { status: 403, body: { error: { code: graphCode, message: "x" } } },
      ]);
      assert.equal(await code(fetchInsights(LONG, ["a", "b"])), "permission");
    }
    // Neighbouring codes are not permission errors.
    stubEach([{ status: 400, body: { error: { code: 300, message: "x" } } }]);
    assert.equal((await fetchInsights(LONG, ["a"])).get("a"), null);
  });
  it("asks for nothing and fails nothing when no media is given", async () => {
    assert.equal((await fetchInsights(LONG, [])).size, 0);
  });
  it("still stops at a token error after a permission error", async () => {
    stubEach([
      { status: 403, body: { error: { code: 10, message: "x" } } },
      { status: 400, body: { error: { code: 190, message: "x" } } },
    ]);
    assert.equal(await code(fetchInsights(LONG, ["a", "b"])), "refused");
  });
});

describe("instagramShortcode", () => {
  it("reads reel, p and tv", () => {
    assert.equal(instagramShortcode("https://www.instagram.com/reel/Abc_-1/"), "Abc_-1");
    assert.equal(instagramShortcode("https://instagram.com/p/XyZ/?igsh=1"), "XyZ");
    assert.equal(instagramShortcode("https://www.instagram.com/tv/T1"), "T1");
    assert.equal(instagramShortcode("https://www.instagram.com/ada.lagos/"), null);
  });
});
