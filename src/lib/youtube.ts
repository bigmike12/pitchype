// The YouTube boundary (CLAUDE.md §2a): the only file that talks to Google for
// YouTube. Plain functions over fetch, like tiktok.ts, with a 15 second timeout
// and no retries: callers decide when to try again.
//
// Checked against Google's docs on 2026-12-12 (see the connect design, §8.1):
//   Authorize (a page the browser is sent to)
//     https://accounts.google.com/o/oauth2/v2/auth
//     client_id, redirect_uri, response_type=code, scope, state,
//     code_challenge (base64url SHA-256, not hex), code_challenge_method=S256,
//     access_type=offline, prompt=consent (so a refresh token is issued)
//   Token and refresh (form-encoded POST)
//     https://oauth2.googleapis.com/token
//     access_token, expires_in, scope (space-separated), refresh_token (only
//     on the first grant: a refresh answer usually has none, so the old one
//     stays), refresh_token_expires_in (only for time-based access).
//     Errors are flat: {error, error_description}; a grant that is revoked or
//     expired is 400 invalid_grant.
//   Revoke (form-encoded POST; token) https://oauth2.googleapis.com/revoke
//   Data API v3 (GET, Bearer token, scope youtube.readonly)
//     https://www.googleapis.com/youtube/v3/{channels,playlistItems,videos}
//     Each call costs 1 quota unit. videos.list's fileDetails part is
//     owner-only: it gives the encoded width and height. The owner also gets
//     their own private videos back, so `status.privacyStatus` is read.
//     Errors are nested: {error: {code, message, errors: [{reason}]}}. A 403
//     with quotaExceeded or dailyLimitExceeded is the daily quota; a 403 with
//     rateLimitExceeded or userRateLimitExceeded, or a 429, is a rate limit.
//
// An error never carries a token, a secret or anything Google sent back:
// every message is fixed text. No `import "server-only"`: node tests cannot
// resolve it. Neither variable has a NEXT_PUBLIC_ prefix, so Next never bundles
// them.

import { createHash } from "node:crypto";

import type { ProviderTokens } from "./social-rows.ts";

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const API_URL = "https://www.googleapis.com/youtube/v3";
const TIMEOUT_MS = 15_000;
const PAGE_SIZE = 50;
const REFRESH_DEFAULT_DAYS = 180;

export const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";

/**
 * `refused`: Google said no to this token, grant or request. `quota`: the
 * day's quota is spent, so stop until tomorrow; nothing is wrong with the
 * connection. `rate_limited` and `unavailable`: try later. `unknown`: an answer
 * we don't understand, or our app is set up wrongly.
 */
export type YoutubeErrorCode =
  "refused" | "rate_limited" | "quota" | "unavailable" | "unknown";

/** `status` is the HTTP status, or 0 when no answer came back. */
export class YoutubeError extends Error {
  code: YoutubeErrorCode;
  status: number;

  constructor(message: string, code: YoutubeErrorCode, status: number) {
    super(message);
    this.name = "YoutubeError";
    this.code = code;
    this.status = status;
  }
}

const MESSAGES: Record<YoutubeErrorCode, string> = {
  refused: "Google refused the request",
  rate_limited: "Google is limiting requests",
  quota: "The YouTube quota is used up",
  unavailable: "Google is unavailable",
  unknown: "Google gave an unexpected response",
};

function fail(code: YoutubeErrorCode, status = 0): never {
  throw new YoutubeError(MESSAGES[code], code, status);
}

function env(name: "YOUTUBE_CLIENT_ID" | "YOUTUBE_CLIENT_SECRET"): string {
  const value = process.env[name] ?? "";
  if (value === "") {
    throw new YoutubeError(`${name} is not set`, "unavailable", 0);
  }
  return value;
}

export function codeChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function authorizeUrl(input: {
  state: string;
  verifier: string;
  redirectUri: string;
}): string {
  const query = new URLSearchParams({
    client_id: env("YOUTUBE_CLIENT_ID"),
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: YOUTUBE_SCOPE,
    state: input.state,
    code_challenge: codeChallenge(input.verifier),
    code_challenge_method: "S256",
    access_type: "offline",
    prompt: "consent",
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

// Only 400 invalid_grant means the grant is no good. Anything else (a wrong
// client secret, say) must not read as "refused", or every connected creator
// would be asked to reconnect.
function oauthCode(error: unknown, status: number): YoutubeErrorCode {
  if (status === 429) return "rate_limited";
  if (status >= 500) return "unavailable";
  if (status === 400 && error === "invalid_grant") return "refused";
  return "unknown";
}

/** A token or revoke call. Returns the body, or null when it was empty. */
async function oauthRequest(
  url: string,
  fields: Record<string, string>,
): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const { status, text } = await send(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });
  const body = parseObject(text);
  if (status < 200 || status >= 300)
    fail(oauthCode(body?.error, status), status);
  if (body === null && text.trim() !== "") fail("unknown", status);
  return { status, body };
}

async function requestTokens(
  fields: Record<string, string>,
  oldRefreshToken?: string,
): Promise<ProviderTokens> {
  // Counted from before the call, so an expiry is never later than Google's.
  const sentAt = Date.now();
  const { status, body } = await oauthRequest(TOKEN_URL, {
    client_id: env("YOUTUBE_CLIENT_ID"),
    client_secret: env("YOUTUBE_CLIENT_SECRET"),
    ...fields,
  });

  const text = (name: string): string => {
    const value = body?.[name];
    return typeof value === "string" && value !== ""
      ? value
      : fail("unknown", status);
  };
  const seconds = (name: string): number | null => {
    const value = body?.[name];
    return Number.isSafeInteger(value) && (value as number) > 0
      ? (value as number)
      : null;
  };

  const accessSeconds = seconds("expires_in");
  if (accessSeconds === null) fail("unknown", status);
  // Google sends a refresh token on the first grant only; a refresh keeps
  // the one we have. It sends a lifetime only for time-based access.
  const newRefresh = body?.refresh_token;
  const refreshToken =
    typeof newRefresh === "string" && newRefresh !== ""
      ? newRefresh
      : (oldRefreshToken ?? fail("unknown", status));
  const refreshSeconds =
    seconds("refresh_token_expires_in") ?? REFRESH_DEFAULT_DAYS * 86_400;

  return {
    accessToken: text("access_token"),
    refreshToken,
    accessExpiresAt: new Date(sentAt + accessSeconds * 1000),
    refreshExpiresAt: new Date(sentAt + refreshSeconds * 1000),
    grantedScopes: text("scope")
      .split(" ")
      .filter((scope) => scope !== ""),
  };
}

export function exchangeCode(input: {
  code: string;
  verifier: string;
  redirectUri: string;
}): Promise<ProviderTokens> {
  return requestTokens({
    code: input.code,
    grant_type: "authorization_code",
    redirect_uri: input.redirectUri,
    code_verifier: input.verifier,
  });
}

export function refreshTokens(refreshToken: string): Promise<ProviderTokens> {
  return requestTokens(
    { grant_type: "refresh_token", refresh_token: refreshToken },
    refreshToken,
  );
}

export async function revokeAccess(token: string): Promise<void> {
  await oauthRequest(REVOKE_URL, { token });
}

const QUOTA_REASONS = ["quotaExceeded", "dailyLimitExceeded"];
const RATE_REASONS = ["rateLimitExceeded", "userRateLimitExceeded"];

function dataCode(status: number, reason: unknown): YoutubeErrorCode {
  if (status === 429) return "rate_limited";
  if (status >= 500) return "unavailable";
  if (status === 401) return "refused";
  if (status === 403 && typeof reason === "string") {
    if (QUOTA_REASONS.includes(reason)) return "quota";
    if (RATE_REASONS.includes(reason)) return "rate_limited";
  }
  return "unknown";
}

/** A Data API GET with the creator's token. Returns the parsed body. */
async function dataRequest(
  accessToken: string,
  resource: "channels" | "playlistItems" | "videos",
  params: Record<string, string>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { status, text } = await send(
    `${API_URL}/${resource}?${new URLSearchParams(params).toString()}`,
    { method: "GET", headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const body = parseObject(text);
  if (status < 200 || status >= 300) {
    const errors = asObject(body?.error)?.errors;
    const first = Array.isArray(errors) ? asObject(errors[0]) : null;
    fail(dataCode(status, first?.reason), status);
  }
  if (body === null) fail("unknown", status);
  return { status, body };
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

// Google sends counts as decimal strings. Absent is null; present but not a
// whole number is an error, never a made-up figure.
function readCount(value: unknown, status: number): number | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    return fail("unknown", status);
  }
  const count = Number(value);
  return isCount(count) ? count : fail("unknown", status);
}

function readItems(
  body: Record<string, unknown>,
  status: number,
  allowMissing = false,
): Record<string, unknown>[] {
  if (body.items === undefined && allowMissing) return [];
  if (!Array.isArray(body.items)) fail("unknown", status);
  return body.items.map((item) => asObject(item) ?? fail("unknown", status));
}

export type YoutubeChannel = {
  id: string;
  handle: string | null;
  subscriberCount: number | null;
  uploadsPlaylistId: string | null;
};

// A channel's custom URL as YouTube writes a handle: "@" and 3 to 30 ASCII
// characters. Anything else (a legacy custom URL with no "@", or letters that
// lower-case into ASCII, like U+212A) is no handle, so it can never match a
// profile's.
const CHANNEL_HANDLE = /^@[A-Za-z0-9._-]{3,30}$/;

/**
 * The channels of the connected Google account (a brand account can have
 * several). `handle` is the channel's @handle, lower-cased, without the @,
 * or null when its custom URL isn't one.
 */
export async function fetchChannels(
  accessToken: string,
): Promise<YoutubeChannel[]> {
  const { status, body } = await dataRequest(accessToken, "channels", {
    part: "id,snippet,statistics,contentDetails",
    mine: "true",
    maxResults: String(PAGE_SIZE),
  });
  // A Google account with no channel answers with no items at all.
  return readItems(body, status, true).map((channel) => {
    const id = channel.id;
    if (typeof id !== "string" || id === "") fail("unknown", status);
    const customUrl = asObject(channel.snippet)?.customUrl;
    const statistics = asObject(channel.statistics);
    const uploads = asObject(
      asObject(channel.contentDetails)?.relatedPlaylists,
    )?.uploads;
    return {
      id,
      handle:
        typeof customUrl === "string" && CHANNEL_HANDLE.test(customUrl)
          ? customUrl.slice(1).toLowerCase()
          : null,
      subscriberCount:
        statistics?.hiddenSubscriberCount === true
          ? null
          : readCount(statistics?.subscriberCount, status),
      uploadsPlaylistId:
        typeof uploads === "string" && uploads !== "" ? uploads : null,
    };
  });
}

/** The channel's newest uploads, newest first (Google's order). */
export async function listUploads(
  accessToken: string,
  playlistId: string,
  max = PAGE_SIZE,
): Promise<{ videoId: string; publishedAt: Date }[]> {
  const { status, body } = await dataRequest(accessToken, "playlistItems", {
    part: "contentDetails",
    playlistId,
    maxResults: String(Math.min(max, PAGE_SIZE)),
  });
  const uploads: { videoId: string; publishedAt: Date }[] = [];
  for (const item of readItems(body, status)) {
    const details = asObject(item.contentDetails);
    const videoId = details?.videoId;
    const published = details?.videoPublishedAt;
    if (typeof videoId !== "string" || videoId === "") fail("unknown", status);
    // A private video has no publish date: it is not ours to count.
    if (typeof published !== "string") continue;
    const publishedAt = new Date(published);
    if (Number.isNaN(publishedAt.getTime())) fail("unknown", status);
    uploads.push({ videoId, publishedAt });
  }
  return uploads;
}

export type YoutubeVideo = {
  id: string;
  channelId: string;
  publishedAt: Date;
  views: number | null;
  likes: number | null;
  comments: number | null;
  durationSeconds: number;
  widthPixels: number | null;
  heightPixels: number | null;
  /** "public", "unlisted" or "private"; null when Google sent none. */
  privacy: string | null;
};

// ISO 8601 as YouTube writes it: P1DT2H3M4S, PT3M, PT45S, P0D.
const DURATION = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

function readDuration(iso: string): number | null {
  const match = DURATION.exec(iso);
  if (match === null || iso === "P" || iso.endsWith("T")) return null;
  const [days, hours, minutes, seconds] = match
    .slice(1)
    .map((part) => Number(part ?? 0));
  return ((days * 24 + hours) * 60 + minutes) * 60 + seconds;
}

/** Seconds in an ISO 8601 duration; 0 for text that isn't one. */
export function parseDuration(iso: string): number {
  return readDuration(iso) ?? 0;
}

/**
 * The audience check counts long videos, not Shorts, and the API has no Shorts
 * flag. Shorts run up to 180 seconds when square or vertical, so a video over
 * 180 seconds is long, and one of 180 seconds or less is long only when it is
 * known to be landscape. Unknown shape on a short video is left out: that can
 * only mean fewer counted videos, never a false flag (design §8.1).
 */
export function youtubeIsLongVideo(
  video: Pick<YoutubeVideo, "durationSeconds" | "widthPixels" | "heightPixels">,
): boolean {
  if (video.durationSeconds > 180) return true;
  return (
    video.widthPixels !== null &&
    video.heightPixels !== null &&
    video.widthPixels > video.heightPixels
  );
}

function readVideo(
  item: Record<string, unknown>,
  status: number,
  includeFileDetails: boolean,
): YoutubeVideo {
  const id = item.id;
  const snippet = asObject(item.snippet);
  const channelId = snippet?.channelId;
  const published = snippet?.publishedAt;
  const duration = asObject(item.contentDetails)?.duration;
  if (
    typeof id !== "string" ||
    id === "" ||
    typeof channelId !== "string" ||
    channelId === "" ||
    typeof published !== "string" ||
    typeof duration !== "string"
  ) {
    return fail("unknown", status);
  }
  const publishedAt = new Date(published);
  const durationSeconds = readDuration(duration);
  if (Number.isNaN(publishedAt.getTime()) || durationSeconds === null) {
    return fail("unknown", status);
  }

  const statistics = asObject(item.statistics);
  const privacy = asObject(item.status)?.privacyStatus;
  const streams = includeFileDetails
    ? asObject(item.fileDetails)?.videoStreams
    : undefined;
  const stream = Array.isArray(streams) ? asObject(streams[0]) : null;
  const pixels = (value: unknown): number | null =>
    isCount(value) && value > 0 ? value : null;
  return {
    id,
    channelId,
    publishedAt,
    views: readCount(statistics?.viewCount, status),
    likes: readCount(statistics?.likeCount, status),
    comments: readCount(statistics?.commentCount, status),
    durationSeconds,
    widthPixels: pixels(stream?.widthPixels),
    heightPixels: pixels(stream?.heightPixels),
    privacy: typeof privacy === "string" && privacy !== "" ? privacy : null,
  };
}

/**
 * Figures for these videos, 50 ids a call. A video Google doesn't return
 * (deleted, or private and not the caller's) is absent; the owner's own private
 * video is returned, with `privacy` "private" (`status` is always requested for
 * that), and callers treat it as gone. The width and height come from fileDetails,
 * which only the video's owner can read, and Google doesn't say what a call
 * does when an id isn't the caller's own. So fileDetails is requested only
 * with `includeFileDetails` (the creator's own uploads); without it the
 * dimensions are null and any other channel's video can be read safely.
 */
export async function fetchVideos(
  accessToken: string,
  ids: string[],
  options: { includeFileDetails?: boolean } = {},
): Promise<YoutubeVideo[]> {
  const includeFileDetails = options.includeFileDetails === true;
  const part = includeFileDetails
    ? "snippet,statistics,contentDetails,status,fileDetails"
    : "snippet,statistics,contentDetails,status";
  const videos: YoutubeVideo[] = [];
  for (let start = 0; start < ids.length; start += PAGE_SIZE) {
    const { status, body } = await dataRequest(accessToken, "videos", {
      part,
      id: ids.slice(start, start + PAGE_SIZE).join(","),
    });
    for (const item of readItems(body, status)) {
      videos.push(readVideo(item, status, includeFileDetails));
    }
  }
  return videos;
}
