// The pure rules of connecting an account: the OAuth `state` and PKCE
// verifier kept in a short-lived cookie, the check on the way back, and the
// words for a connection's status. No `next/*` imports, so it runs under
// `node --test`.

import { randomBytes, timingSafeEqual } from "node:crypto";

import { PLATFORM_RULES } from "./creator-profile.ts";
import type { SocialPlatform } from "./social-rows.ts";
import { SITE_URL } from "./site.ts";
import { INSTAGRAM_SCOPES } from "./instagram.ts";
import { TIKTOK_SCOPES } from "./tiktok.ts";
import { YOUTUBE_SCOPE } from "./youtube.ts";

/** One state cookie per platform, so two sign-ins can't overwrite each other. */
export const CONNECT_COOKIES: Record<SocialPlatform, string> = {
  tiktok: "pit_tiktok_connect",
  youtube: "pit_youtube_connect",
  instagram: "pit_instagram_connect",
};
export const CONNECT_TTL_SECONDS = 600;

const RANDOM_BYTES = 32;

// The app's own keys for each platform; SOCIAL_TOKEN_KEY, which seals the
// tokens, is shared.
const CONNECT_ENV: Record<SocialPlatform, string[]> = {
  tiktok: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "SOCIAL_TOKEN_KEY"],
  youtube: ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "SOCIAL_TOKEN_KEY"],
  instagram: [
    "INSTAGRAM_CLIENT_ID",
    "INSTAGRAM_CLIENT_SECRET",
    "SOCIAL_TOKEN_KEY",
  ],
};

/**
 * Whether this environment can connect an account on a platform: its app keys
 * and the key that seals the tokens. Without all three, connecting isn't
 * offered.
 */
export function connectConfigured(
  env: Record<string, string | undefined>,
  platform: SocialPlatform,
): boolean {
  return CONNECT_ENV[platform].every((name) => Boolean(env[name]));
}

export type ConnectFailure =
  | "state"
  | "declined"
  | "missing_scope"
  | "account_mismatch"
  | "account_type_unsupported"
  | "handle_taken"
  | "elsewhere"
  | "corrected"
  | "failed";

/** The value of `?tiktok=` or `?youtube=` on the profile after a sign-in. */
export type ConnectOutcome = "connected" | ConnectFailure;

export function connectResultUrl(
  platform: SocialPlatform,
  outcome: ConnectOutcome,
): string {
  return `${SITE_URL}/profile?${platform}=${outcome}#platforms`;
}

/**
 * For the state cookie; a `maxAgeSeconds` of 0 clears it. "lax" so that it
 * comes back with the navigation from the platform.
 */
export function connectCookieOptions(
  platform: SocialPlatform,
  maxAgeSeconds: number,
) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    // Only that platform's two sign-in routes read it.
    path: `/api/connect/${platform}`,
    maxAge: maxAgeSeconds,
  };
}

type ConnectState = { state: string; verifier: string };

export function newConnectState(): ConnectState {
  return {
    state: randomBytes(RANDOM_BYTES).toString("base64url"),
    verifier: randomBytes(RANDOM_BYTES).toString("base64url"),
  };
}

export function serialiseConnectState({
  state,
  verifier,
}: ConnectState): string {
  return JSON.stringify({ state, verifier });
}

/** The cookie comes from the browser, so anything unexpected is no state. */
export function parseConnectState(
  value: string | undefined,
): ConnectState | null {
  if (value === undefined) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const { state, verifier } = parsed as Record<string, unknown>;
  if (typeof state !== "string" || state === "") return null;
  if (typeof verifier !== "string" || verifier === "") return null;
  return { state, verifier };
}

export function callbackMatches(
  stored: { state: string } | null,
  returned: string | null,
): boolean {
  if (!stored?.state || !returned) return false;
  const expected = Buffer.from(stored.state);
  const actual = Buffer.from(returned);
  // timingSafeEqual throws on buffers of different lengths.
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

export function connectionStatusText(
  status: "connected" | "needs_reconnect",
  scopes: string[],
  platform: SocialPlatform = "tiktok",
): string {
  const name = PLATFORM_RULES[platform].label;
  if (status === "needs_reconnect") {
    return `Reconnect ${name} to keep figures up to date`;
  }
  const required: readonly string[] =
    platform === "youtube"
      ? [YOUTUBE_SCOPE]
      : platform === "instagram"
        ? INSTAGRAM_SCOPES
        : TIKTOK_SCOPES;
  if (!required.every((scope) => scopes.includes(scope))) {
    return `Connected, but ${name} didn't share ${platform === "youtube" ? "subscriber" : "follower"} and view figures`;
  }
  return "Connected";
}
