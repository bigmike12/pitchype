// The pure rules of connecting a TikTok account: the OAuth `state` and PKCE
// verifier kept in a short-lived cookie, the check on the way back, and the
// words for a connection's status. No `next/*` imports, so it runs under
// `node --test`.

import { randomBytes, timingSafeEqual } from "node:crypto";

export const CONNECT_COOKIE = "pit_tiktok_connect";
export const CONNECT_TTL_SECONDS = 600;

const RANDOM_BYTES = 32;

const ALL_SCOPES = [
  "user.info.basic",
  "user.info.profile",
  "user.info.stats",
  "video.list",
];

type ConnectState = { state: string; verifier: string };

export function newConnectState(): ConnectState {
  return {
    state: randomBytes(RANDOM_BYTES).toString("base64url"),
    verifier: randomBytes(RANDOM_BYTES).toString("base64url"),
  };
}

export function serialiseConnectState({ state, verifier }: ConnectState): string {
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
): string {
  if (status === "needs_reconnect") {
    return "Reconnect TikTok to keep figures up to date";
  }
  if (!ALL_SCOPES.every((scope) => scopes.includes(scope))) {
    return "Connected, but TikTok didn't share follower and view figures";
  }
  return "Connected";
}
