// The Instagram boundary (CLAUDE.md §2a): the only file that talks to Meta for
// Instagram (API with Instagram Login). Plain functions over fetch, like
// youtube.ts, with a 15 second timeout and no retries.
//
// Checked against Meta's docs on 2026-12-13 (developers.facebook.com/docs/
// instagram-platform: business-login, get-started, reference/refresh_access_token,
// reference/instagram-media, reference/instagram-media/insights):
//   Authorize (a page the browser is sent to; no PKCE)
//     https://www.instagram.com/oauth/authorize
//     client_id, redirect_uri, response_type=code, scope (comma-separated),
//     state. The code is single-use, valid 1 hour; the redirect may leave a
//     trailing "#_" on it, which is stripped.
//   Short-lived token (form-encoded POST)
//     https://api.instagram.com/oauth/access_token
//     client_id, client_secret, grant_type=authorization_code, redirect_uri,
//     code. Answer is documented as {data: [{access_token, user_id,
//     permissions}]}; a flat object is accepted too. Valid about 1 hour.
//   Long-lived token (GET, server-side only)
//     https://graph.instagram.com/access_token
//     grant_type=ig_exchange_token, client_secret, access_token.
//     Answer {access_token, token_type, expires_in} (about 60 days).
//   Refresh (GET) https://graph.instagram.com/refresh_access_token
//     grant_type=ig_refresh_token, access_token. The token must be long-lived,
//     at least 24 hours old and not expired. Answer as above, 60 days from now.
//     The new token replaces the old one: it is both access and refresh token.
//   Data (host graph.instagram.com, Bearer token)
//     /me?fields=user_id,username,account_type,followers_count
//       (account_type: Business or Media_Creator per the docs; compared
//       case-insensitively by callers, returned as sent here)
//     /me/media?fields=id,permalink,media_type,timestamp (a Reel is a
//       /reel/ permalink; media_product_type is not requested, see below)
//     /<media id>/insights?metric=views,likes,comments,shares
//       Answer {data: [{name, period: "lifetime", values: [{value}]}]}.
//       Unavailable metrics are absent or the data set is empty, never 0.
//       Reels metrics: views ("in development"), reach, likes, comments,
//       shares, saved, reposts, total_interactions. `impressions` is
//       deprecated and is never requested.
//   Errors are Graph errors {error: {message, type, code}}. Fixed text here.
//
// Not confirmed (built to fail safe):
//   - Error codes. Graph's usual 190 (invalid or expired token) is read as
//     refused; 4, 17, 32 and 613 as rate limits; HTTP 429 as a rate limit;
//     5xx as unavailable; 10 and 200 to 299 as a permission error; anything
//     else as unknown. Meta's Instagram pages
//     list none of these.
//   - Whether the refresh call has a documented error for a token under 24
//     hours old; it reads as unknown.
//   - The /me/media edge's field list and paging; the docs page covers only
//     the media node. `media_product_type` is documented as Facebook Login
//     only, so it is not requested (an unsupported field rejects the whole
//     call with (#100)); `shortcode` is not requested either. A Reel is
//     recognised by its /reel/ permalink (or the field, if ever returned).
//   - Whether `user_id` is always returned by /me; the connection's external
//     id is `user_id ?? id`, so if it is omitted the same account would be
//     stored under another id.
//   - The `account_type` spelling (BUSINESS, MEDIA_CREATOR, or mixed case).
//   - Any revoke endpoint: none found, so revokeAccess is a no-op and the
//     disconnect action deletes the stored token.
//   - Whether `views` works for every Reel; a failed insights call for one
//     media (non-auth, non-rate-limit error) maps to null for that media.
//
// An error never carries a token, a secret or anything Meta sent back: every
// message is fixed text. Tokens go in the Authorization header, never a URL,
// except where Meta requires the query (token exchange and refresh). No
// `import "server-only"`: node tests cannot resolve it.

import type { ProviderTokens } from "./social-rows.ts";

const AUTHORIZE_URL = "https://www.instagram.com/oauth/authorize";
const SHORT_TOKEN_URL = "https://api.instagram.com/oauth/access_token";
const GRAPH_URL = "https://graph.instagram.com";
const TIMEOUT_MS = 15_000;

export const INSTAGRAM_SCOPES = [
  "instagram_business_basic",
  "instagram_business_manage_insights",
] as const;

/**
 * The permission insights (views, likes, ...) need. The connect route refuses a
 * connection without both scopes, but a creator can withdraw one at Instagram
 * afterwards.
 */
export const INSTAGRAM_INSIGHTS_SCOPE = INSTAGRAM_SCOPES[1];

/**
 * `refused`: a revoked, expired or invalid token only. `quota` is kept for
 * symmetry with YoutubeErrorCode and not produced. `unsupported_account` is for
 * the connect module to raise for a personal account.
 */
export type InstagramErrorCode =
  | "refused"
  | "quota"
  | "rate_limited"
  | "unavailable"
  | "permission"
  | "unsupported_account"
  | "unknown";

export class InstagramError extends Error {
  code: InstagramErrorCode;
  status: number;

  constructor(message: string, code: InstagramErrorCode, status: number) {
    super(message);
    this.name = "InstagramError";
    this.code = code;
    this.status = status;
  }
}

const MESSAGES: Record<InstagramErrorCode, string> = {
  refused: "Instagram refused the request",
  quota: "The Instagram quota is used up",
  rate_limited: "Instagram is limiting requests",
  unavailable: "Instagram is unavailable",
  permission: "Instagram did not allow this request",
  unsupported_account: "This Instagram account type is not supported",
  unknown: "Instagram gave an unexpected response",
};

function fail(code: InstagramErrorCode, status = 0): never {
  throw new InstagramError(MESSAGES[code], code, status);
}

export function authorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const query = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: INSTAGRAM_SCOPES.join(","),
    state: input.state,
  });
  return `${AUTHORIZE_URL}?${query.toString()}`;
}

function asObject(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

type Answer = { status: number; body: Record<string, unknown> | null };

async function send(url: string, init: RequestInit): Promise<Answer> {
  // The underlying errors are dropped: they can quote the request.
  let status: number;
  let text: string;
  try {
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    text = await response.text();
  } catch {
    return fail("unavailable");
  }
  let body: Record<string, unknown> | null = null;
  try {
    body = asObject(JSON.parse(text));
  } catch {
    body = null;
  }
  return { status, body };
}

const RATE_CODES = [4, 17, 32, 613];

// Graph's permission errors: 10, and 200 to 299. Not confirmed for Instagram,
// but it is how a token without `instagram_business_manage_insights` should be
// refused. The reader asks the creator to reconnect.
const isPermissionCode = (code: unknown) =>
  typeof code === "number" && (code === 10 || (code >= 200 && code <= 299));

function errorCode(answer: Answer): InstagramErrorCode {
  const { status, body } = answer;
  const graphCode = asObject(body?.error)?.code;
  if (status === 429 || RATE_CODES.includes(graphCode as number)) {
    return "rate_limited";
  }
  if (status >= 500) return "unavailable";
  if (graphCode === 190) return "refused";
  if (isPermissionCode(graphCode)) return "permission";
  return "unknown";
}

function ok(answer: Answer): Record<string, unknown> {
  if (answer.status < 200 || answer.status >= 300) {
    fail(errorCode(answer), answer.status);
  }
  return answer.body ?? fail("unknown", answer.status);
}

function text(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

// social-tokens.ts tells a token under 24 hours old by its expiry, which holds
// only if no token is stored as living longer than this.
const MAX_LIFETIME_MS = 60 * 24 * 3_600_000;

function longLived(body: Record<string, unknown>, sentAt: number): {
  token: string;
  expiresAt: Date;
} {
  const token = text(body.access_token);
  const seconds = body.expires_in;
  if (token === null || !Number.isSafeInteger(seconds) || (seconds as number) <= 0) {
    return fail("unknown");
  }
  const lifetime = Math.min((seconds as number) * 1000, MAX_LIFETIME_MS);
  return { token, expiresAt: new Date(sentAt + lifetime) };
}

export async function exchangeCode(input: {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  code: string;
}): Promise<ProviderTokens> {
  const sentAt = Date.now();
  const first = ok(
    await send(SHORT_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: input.clientId,
        client_secret: input.clientSecret,
        grant_type: "authorization_code",
        redirect_uri: input.redirectUri,
        code: input.code.replace(/#_$/, ""),
      }).toString(),
    }),
  );
  const entry = Array.isArray(first.data) ? asObject(first.data[0]) : first;
  const shortToken = text(entry?.access_token);
  if (shortToken === null) fail("unknown");

  const permissions = entry?.permissions;
  const grantedScopes = (
    Array.isArray(permissions)
      ? permissions
      : typeof permissions === "string"
        ? permissions.split(/[,\s]+/)
        : []
  ).filter((s): s is string => typeof s === "string" && s !== "");

  const query = new URLSearchParams({
    grant_type: "ig_exchange_token",
    client_secret: input.clientSecret,
    access_token: shortToken,
  });
  const second = ok(
    await send(`${GRAPH_URL}/access_token?${query.toString()}`, { method: "GET" }),
  );
  const { token, expiresAt } = longLived(second, sentAt);
  return {
    accessToken: token,
    refreshToken: token,
    accessExpiresAt: expiresAt,
    refreshExpiresAt: expiresAt,
    grantedScopes,
  };
}

/** Needs a long-lived token at least 24 hours old and not expired. */
export async function refreshLongLived(token: string): Promise<ProviderTokens> {
  const sentAt = Date.now();
  const query = new URLSearchParams({
    grant_type: "ig_refresh_token",
    access_token: token,
  });
  const body = ok(
    await send(`${GRAPH_URL}/refresh_access_token?${query.toString()}`, {
      method: "GET",
    }),
  );
  const fresh = longLived(body, sentAt);
  return {
    accessToken: fresh.token,
    refreshToken: fresh.token,
    accessExpiresAt: fresh.expiresAt,
    refreshExpiresAt: fresh.expiresAt,
    // A refresh doesn't restate scopes; the caller keeps the stored ones.
    grantedScopes: [],
  };
}

/** Instagram has no revoke endpoint we could confirm; the caller deletes the stored token. */
export async function revokeAccess(token: string): Promise<void> {
  void token;
}

function get(
  accessToken: string,
  path: string,
  params: Record<string, string>,
): Promise<Answer> {
  return send(`${GRAPH_URL}${path}?${new URLSearchParams(params).toString()}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export type InstagramAccount = {
  id: string;
  username: string | null;
  accountType: string;
  followers: number | null;
};

// ASCII only, so look-alikes (U+212A Kelvin sign lower-cases to "k") never match.
const USERNAME = /^[A-Za-z0-9._]{1,30}$/;

export async function fetchAccount(accessToken: string): Promise<InstagramAccount> {
  const body = ok(
    await get(accessToken, "/me", {
      fields: "user_id,username,account_type,followers_count",
    }),
  );
  const row = Array.isArray(body.data) ? asObject(body.data[0]) : body;
  const id = text(row?.user_id) ?? text(row?.id);
  const accountType = text(row?.account_type);
  if (id === null || accountType === null) fail("unknown");
  const username = row?.username;
  const followers = row?.followers_count;
  return {
    id,
    username:
      typeof username === "string" && USERNAME.test(username) ? username : null,
    accountType,
    followers:
      Number.isSafeInteger(followers) && (followers as number) >= 0
        ? (followers as number)
        : null,
  };
}

export type InstagramMedia = {
  id: string;
  permalink: string;
  shortcode: string | null;
  isReel: boolean;
  publishedAt: Date;
};

export function instagramShortcode(permalink: string): string | null {
  const match = /instagram\.com\/(?:reel|p|tv)\/([A-Za-z0-9_-]+)/.exec(permalink);
  return match?.[1] ?? null;
}

/**
 * Newest first. `complete` says the list is every post the account has: Graph
 * returned fewer than `limit` items, none was skipped as malformed and none
 * has a permalink we can't read a shortcode from (that item stays in `media`,
 * but a link matched against the list could be wrongly missed). It is judged
 * on what Graph returned, not on what is left after skipping, so a full page
 * with one bad item is still not complete.
 */
export async function listMedia(
  accessToken: string,
  options: { limit: number },
): Promise<{ media: InstagramMedia[]; complete: boolean }> {
  const body = ok(
    await get(accessToken, "/me/media", {
      fields: "id,permalink,media_type,timestamp",
      limit: String(options.limit),
    }),
  );
  if (!Array.isArray(body.data)) fail("unknown");
  const media: InstagramMedia[] = [];
  for (const item of body.data) {
    const row = asObject(item);
    const id = text(row?.id);
    const permalink = text(row?.permalink);
    const timestamp = text(row?.timestamp);
    // A malformed item is skipped, not a reason to lose the whole list.
    if (id === null || permalink === null || timestamp === null) continue;
    const publishedAt = new Date(timestamp);
    if (Number.isNaN(publishedAt.getTime())) continue;
    media.push({
      id,
      permalink,
      shortcode: instagramShortcode(permalink),
      isReel:
        row?.media_product_type === "REELS" ||
        /^https?:\/\/(www\.)?instagram\.com\/reel\//.test(permalink),
      publishedAt,
    });
  }
  return {
    media: media.sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime()),
    complete:
      body.data.length < options.limit &&
      media.length === body.data.length &&
      media.every((m) => m.shortcode !== null),
  };
}

export type InstagramInsights = {
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
};

/**
 * One call per media. A media whose insights can't be had maps to null,
 * including one Meta won't show insights for ("Not enough viewers", code 10).
 * Only when every media is refused is that a permission error: the connection
 * itself can't read insights.
 */
export async function fetchInsights(
  accessToken: string,
  mediaIds: string[],
): Promise<Map<string, InstagramInsights | null>> {
  const result = new Map<string, InstagramInsights | null>();
  let denied = 0;
  for (const id of mediaIds) {
    const answer = await get(accessToken, `/${encodeURIComponent(id)}/insights`, {
      metric: "views,likes,comments,shares",
    });
    if (answer.status < 200 || answer.status >= 300) {
      // Token, rate and outage problems stop the run; anything else is just
      // "no insights for this one".
      const code = errorCode(answer);
      if (code === "permission") denied += 1;
      else if (code !== "unknown") fail(code, answer.status);
      result.set(id, null);
      continue;
    }
    const data = answer.body?.data;
    if (!Array.isArray(data)) {
      result.set(id, null);
      continue;
    }
    const figures: InstagramInsights = {
      views: null,
      likes: null,
      comments: null,
      shares: null,
    };
    let any = false;
    for (const entry of data) {
      const row = asObject(entry);
      const name = row?.name;
      const first = Array.isArray(row?.values) ? asObject(row.values[0]) : null;
      const value = first?.value;
      if (
        (name === "views" || name === "likes" || name === "comments" || name === "shares") &&
        Number.isSafeInteger(value) &&
        (value as number) >= 0
      ) {
        figures[name] = value as number;
        any = true;
      }
    }
    result.set(id, any ? figures : null);
  }
  if (mediaIds.length > 0 && denied === mediaIds.length) fail("permission");
  return result;
}
