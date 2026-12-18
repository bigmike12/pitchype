// The TikTok boundary (CLAUDE.md §2a): the only file that talks to TikTok.
// Plain functions over fetch, like paystack.ts, with a 15 second timeout and
// no retries: callers decide when to try again.
//
// Checked against TikTok's docs on 2026-12-11:
//   Authorize (a page the browser is sent to)
//     https://www.tiktok.com/v2/auth/authorize/
//     client_key, scope (comma-separated), redirect_uri, state,
//     response_type=code, code_challenge, code_challenge_method=S256
//     The challenge is the HEX SHA-256 of the verifier, not base64url.
//   Token and refresh (form-encoded POST)
//     https://open.tiktokapis.com/v2/oauth/token/
//     access_token, expires_in, refresh_token, refresh_expires_in, open_id,
//     scope (comma-separated). The refresh token can change on every refresh.
//   Revoke (form-encoded POST; client_key, client_secret, token)
//     https://open.tiktokapis.com/v2/oauth/revoke/
//   OAuth errors are flat: {error, error_description, log_id}, possibly on 200.
//   User info (GET)
//     https://open.tiktokapis.com/v2/user/info/?fields=...
//     data.user: open_id (user.info.basic), username (user.info.profile),
//     follower_count (user.info.stats). Asking for a field whose scope was not
//     granted fails the whole request (scope_not_authorized, 401).
//   Videos (JSON POST, scope video.list)
//     https://open.tiktokapis.com/v2/video/list/?fields=...
//       {max_count, cursor?} -> data.videos, data.cursor, data.has_more
//       Public videos, newest first.
//     https://open.tiktokapis.com/v2/video/query/?fields=...
//       {filters: {video_ids}} (at most 20) -> data.videos, only the
//       authorised user's own.
//     id, create_time (epoch seconds), view_count, like_count, comment_count,
//     share_count
//   Data API errors are nested: {error: {code, message, log_id}}, code "ok" on
//   success.
//
// An error never carries a token, a key or anything TikTok sent back: every
// message is fixed text. No `import "server-only"`: node tests cannot resolve
// it. Neither variable has a NEXT_PUBLIC_ prefix, so Next never bundles them.

import { createHash } from "node:crypto";

const AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/";
const API_URL = "https://open.tiktokapis.com/v2";
const TIMEOUT_MS = 15_000;
const PAGE_SIZE = 20;
const VIDEO_FIELDS =
  "id,create_time,view_count,like_count,comment_count,share_count";

export const TIKTOK_SCOPES = [
  "user.info.basic",
  "user.info.profile",
  "user.info.stats",
  "video.list",
] as const;

/**
 * `refused`: TikTok said no to this token, code or request. `rate_limited` and
 * `unavailable`: try later, nothing is wrong with the connection. `unknown`: an
 * answer we don't understand, or our app is set up wrongly.
 */
export type TikTokErrorCode =
  "refused" | "rate_limited" | "unavailable" | "unknown";

/** `status` is the HTTP status, or 0 when no answer came back. */
export class TikTokError extends Error {
  code: TikTokErrorCode;
  status: number;

  constructor(message: string, code: TikTokErrorCode, status: number) {
    super(message);
    this.name = "TikTokError";
    this.code = code;
    this.status = status;
  }
}

const MESSAGES: Record<TikTokErrorCode, string> = {
  refused: "TikTok refused the request",
  rate_limited: "TikTok is limiting requests",
  unavailable: "TikTok is unavailable",
  unknown: "TikTok gave an unexpected response",
};

function fail(code: TikTokErrorCode, status = 0): never {
  throw new TikTokError(MESSAGES[code], code, status);
}

function env(name: "TIKTOK_CLIENT_KEY" | "TIKTOK_CLIENT_SECRET"): string {
  const value = process.env[name] ?? "";
  if (value === "") {
    throw new TikTokError(`${name} is not set`, "unavailable", 0);
  }
  return value;
}

export function codeChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("hex");
}

export function authorizeUrl(input: {
  state: string;
  challenge: string;
  redirectUri: string;
}): string {
  const query = new URLSearchParams({
    client_key: env("TIKTOK_CLIENT_KEY"),
    scope: TIKTOK_SCOPES.join(","),
    redirect_uri: input.redirectUri,
    state: input.state,
    response_type: "code",
    code_challenge: input.challenge,
    code_challenge_method: "S256",
  });
  return `${AUTHORIZE_URL}?${query.toString()}`;
}

async function send(
  url: string,
  init: RequestInit,
): Promise<{ status: number; text: string }> {
  // The underlying errors are dropped: they can quote the request.
  try {
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { status: response.status, text: await response.text() };
  } catch {
    return fail("unavailable");
  }
}

function asObject(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseObject(text: string): Record<string, unknown> | null {
  try {
    return asObject(JSON.parse(text));
  } catch {
    return null;
  }
}

// Only these two mean the code or token is no good. Anything else (a wrong
// client secret, say) must not read as "refused", or every connected creator
// would be asked to reconnect.
function oauthCode(error: unknown, status: number): TikTokErrorCode {
  if (status === 429 || error === "rate_limit_exceeded") return "rate_limited";
  if (
    status >= 500 ||
    error === "server_error" ||
    error === "temporarily_unavailable"
  ) {
    return "unavailable";
  }
  if (error === "invalid_grant" || error === "access_denied") return "refused";
  return "unknown";
}

/** A token or revoke call. Returns the body, or null when it was empty. */
async function oauthRequest(
  path: "/oauth/token/" | "/oauth/revoke/",
  fields: Record<string, string>,
): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const form = new URLSearchParams({
    client_key: env("TIKTOK_CLIENT_KEY"),
    client_secret: env("TIKTOK_CLIENT_SECRET"),
    ...fields,
  });
  const { status, text } = await send(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  const body = parseObject(text);
  const error = body?.error;
  if (error !== undefined || status < 200 || status >= 300) {
    fail(oauthCode(error, status), status);
  }
  if (body === null && text.trim() !== "") fail("unknown", status);
  return { status, body };
}

export type TokenSet = {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
  openId: string;
  grantedScopes: string[];
};

async function requestTokens(
  fields: Record<string, string>,
): Promise<TokenSet> {
  // Counted from before the call, so an expiry is never later than TikTok's.
  const sentAt = Date.now();
  const { status, body } = await oauthRequest("/oauth/token/", fields);

  const text = (name: string): string => {
    const value = body?.[name];
    return typeof value === "string" && value !== ""
      ? value
      : fail("unknown", status);
  };
  const expiry = (name: string): Date => {
    const seconds = body?.[name];
    return Number.isSafeInteger(seconds) && (seconds as number) > 0
      ? new Date(sentAt + (seconds as number) * 1000)
      : fail("unknown", status);
  };

  return {
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    accessExpiresAt: expiry("expires_in"),
    refreshExpiresAt: expiry("refresh_expires_in"),
    openId: text("open_id"),
    grantedScopes: text("scope")
      .split(",")
      .map((scope) => scope.trim())
      .filter((scope) => scope !== ""),
  };
}

export function exchangeCode(input: {
  code: string;
  verifier: string;
  redirectUri: string;
}): Promise<TokenSet> {
  return requestTokens({
    code: input.code,
    grant_type: "authorization_code",
    redirect_uri: input.redirectUri,
    code_verifier: input.verifier,
  });
}

export function refreshTokens(refreshToken: string): Promise<TokenSet> {
  return requestTokens({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
}

export async function revokeAccess(accessToken: string): Promise<void> {
  await oauthRequest("/oauth/revoke/", { token: accessToken });
}

function dataCode(error: unknown, status: number): TikTokErrorCode {
  if (status === 429 || error === "rate_limit_exceeded") return "rate_limited";
  if (status >= 500 || error === "internal_error") return "unavailable";
  if (status >= 400 || (typeof error === "string" && error !== "ok")) {
    return "refused";
  }
  return "unknown";
}

/** A data API call with the creator's token. Returns the `data` object. */
async function dataRequest(
  accessToken: string,
  path: string,
  body?: Record<string, unknown>,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const { status, text } = await send(`${API_URL}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const parsed = parseObject(text);
  const error = asObject(parsed?.error)?.code;
  if (error !== "ok" || status < 200 || status >= 300) {
    fail(dataCode(error, status), status);
  }
  const data = asObject(parsed?.data);
  if (data === null) fail("unknown", status);
  return { status, data };
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

/**
 * `handle` is null without user.info.profile, and `followerCount` is null
 * without user.info.stats.
 */
export async function fetchAccount(
  accessToken: string,
  grantedScopes: string[],
): Promise<{
  openId: string;
  handle: string | null;
  followerCount: number | null;
}> {
  const profile = grantedScopes.includes("user.info.profile");
  const stats = grantedScopes.includes("user.info.stats");
  const fields = ["open_id"];
  if (profile) fields.push("username");
  if (stats) fields.push("follower_count");

  const { status, data } = await dataRequest(
    accessToken,
    `/user/info/?fields=${fields.join(",")}`,
  );
  const user = asObject(data.user);
  const openId = user?.open_id;
  if (typeof openId !== "string" || openId === "") fail("unknown", status);
  // ASCII only, so letters that lower-case into ASCII (U+212A) can't pass as
  // a handle that isn't theirs.
  const username = user?.username;
  const followers = user?.follower_count;
  return {
    openId,
    handle:
      profile && typeof username === "string" && TIKTOK_USERNAME.test(username)
        ? username.toLowerCase()
        : null,
    followerCount: stats && isCount(followers) ? followers : null,
  };
}

const TIKTOK_USERNAME = /^[A-Za-z0-9._]{2,24}$/;

export type TikTokVideo = {
  id: string;
  createdAt: Date;
  views: number;
  likes: number;
  comments: number;
  shares: number;
};

// A video with a missing figure is an error, never a zero.
function readVideos(value: unknown, status: number): TikTokVideo[] {
  if (!Array.isArray(value)) fail("unknown", status);
  return value.map((entry) => {
    const video = asObject(entry);
    const id = video?.id;
    if (typeof id !== "string" || id === "") fail("unknown", status);
    const count = (name: string): number => {
      const figure = video?.[name];
      return isCount(figure) ? figure : fail("unknown", status);
    };
    return {
      id,
      createdAt: new Date(count("create_time") * 1000),
      views: count("view_count"),
      likes: count("like_count"),
      comments: count("comment_count"),
      shares: count("share_count"),
    };
  });
}

export async function listVideos(
  accessToken: string,
  cursor: number | null,
): Promise<{ videos: TikTokVideo[]; nextCursor: number | null }> {
  const { status, data } = await dataRequest(
    accessToken,
    `/video/list/?fields=${VIDEO_FIELDS}`,
    cursor === null
      ? { max_count: PAGE_SIZE }
      : { max_count: PAGE_SIZE, cursor },
  );
  return {
    videos: readVideos(data.videos, status),
    nextCursor:
      data.has_more === true && isCount(data.cursor) ? data.cursor : null,
  };
}

/** The creator's own videos among `ids`; at most 20 at a time. */
export async function queryVideos(
  accessToken: string,
  ids: string[],
): Promise<TikTokVideo[]> {
  if (ids.length > PAGE_SIZE) {
    throw new Error(`queryVideos takes at most ${PAGE_SIZE} ids`);
  }
  if (ids.length === 0) return [];
  const { status, data } = await dataRequest(
    accessToken,
    `/video/query/?fields=${VIDEO_FIELDS}`,
    { filters: { video_ids: ids } },
  );
  return readVideos(data.videos, status);
}
