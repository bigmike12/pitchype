// A usable TikTok access token for a connected creator, shared by every read
// (design: docs/superpowers/specs/2026-12-11-social-connect-design.md §5.2).
//
// TikTok rotates refresh tokens and the old one stops working at once, so two
// processes refreshing together is normal: one wins and the other is refused.
// A refusal therefore marks the connection only when the stored refresh token
// is still the one that was refused. Being rate limited, an outage or an answer
// we don't understand marks nothing.
//
// Logs carry a step and a code, never a token or anything TikTok sent. The
// database and TikTok come in through `deps`, so node tests pass fakes.

import { SocialCryptoError } from "./social-crypto.ts";
import type { StoredConnection } from "./social-rows.ts";
import { TikTokError, refreshTokens, type TokenSet } from "./tiktok.ts";

const REFRESH_MARGIN_MS = 5 * 60_000;

export type TokenFailure = "not_connected" | "needs_reconnect" | "unavailable";

export type UsableConnection =
  | { ok: true; connection: StoredConnection }
  | { ok: false; reason: TokenFailure };

export type ConnectedToken =
  | { ok: true; accessToken: string; connection: StoredConnection }
  | { ok: false; reason: TokenFailure };

export type TokenDeps = {
  readStoredConnection: (
    userId: string,
    platform: "tiktok",
  ) => Promise<StoredConnection | null>;
  refreshTokens: (refreshToken: string) => Promise<TokenSet>;
  saveRefreshedTokens: (
    userId: string,
    platform: "tiktok",
    accessToken: string,
    refreshToken: string,
    accessExpiresAt: Date,
    refreshExpiresAt: Date,
  ) => Promise<void>;
  markNeedsReconnect: (
    userId: string,
    platform: "tiktok",
    code: string,
    seenAccessExpiresAt: Date,
  ) => Promise<void>;
};

// Imported lazily because it loads the Supabase clients, which node tests cannot.
async function realDeps(): Promise<TokenDeps> {
  const social = await import("./db/social.ts");
  return {
    readStoredConnection: social.readStoredConnection,
    refreshTokens,
    saveRefreshedTokens: social.saveRefreshedTokens,
    markNeedsReconnect: social.markNeedsReconnect,
  };
}

/**
 * The stored connection, if it can be used. A token that can't be opened is
 * `unavailable`, not `needs_reconnect`: a wrong SOCIAL_TOKEN_KEY would
 * otherwise ask every creator to reconnect.
 */
export async function usableConnection(
  userId: string,
  deps: Pick<TokenDeps, "readStoredConnection">,
): Promise<UsableConnection> {
  let connection: StoredConnection | null;
  try {
    connection = await deps.readStoredConnection(userId, "tiktok");
  } catch (error) {
    if (!(error instanceof SocialCryptoError)) throw error;
    console.error("tiktok token failed: open", error.name);
    return { ok: false, reason: "unavailable" };
  }
  if (connection === null) return { ok: false, reason: "not_connected" };
  if (connection.status === "needs_reconnect") {
    return { ok: false, reason: "needs_reconnect" };
  }
  return { ok: true, connection };
}

const using = (connection: StoredConnection): ConnectedToken => ({
  ok: true,
  accessToken: connection.accessToken,
  connection,
});

/**
 * The stored access token, refreshed first when under 5 minutes remain. Pass
 * `rejectedToken` when TikTok refused a token that looked unexpired: it is
 * refreshed unless another process has replaced it already.
 */
export async function connectedAccessToken(
  userId: string,
  now: Date,
  deps?: TokenDeps,
  options: { rejectedToken?: string } = {},
): Promise<ConnectedToken> {
  const d = deps ?? (await realDeps());
  const stored = await usableConnection(userId, d);
  if (!stored.ok) return stored;
  const { connection } = stored;

  const remaining = connection.accessExpiresAt.getTime() - now.getTime();
  if (
    remaining >= REFRESH_MARGIN_MS &&
    connection.accessToken !== options.rejectedToken
  ) {
    return using(connection);
  }
  if (connection.refreshExpiresAt.getTime() <= now.getTime()) {
    await d.markNeedsReconnect(
      userId,
      "tiktok",
      "refresh_expired",
      connection.accessExpiresAt,
    );
    return { ok: false, reason: "needs_reconnect" };
  }

  let tokens: TokenSet;
  try {
    tokens = await d.refreshTokens(connection.refreshToken);
  } catch (error) {
    if (!(error instanceof TikTokError)) throw error;
    if (error.code !== "refused") {
      console.error("tiktok token failed: refresh", error.code);
      return { ok: false, reason: "unavailable" };
    }
    const current = await usableConnection(userId, d);
    if (!current.ok) return current;
    if (current.connection.refreshToken !== connection.refreshToken) {
      return using(current.connection);
    }
    // The expiry from before the refresh: if anything has replaced the tokens
    // since, the database leaves the connection alone.
    await d.markNeedsReconnect(
      userId,
      "tiktok",
      "refresh_refused",
      connection.accessExpiresAt,
    );
    return { ok: false, reason: "needs_reconnect" };
  }

  try {
    await d.saveRefreshedTokens(
      userId,
      "tiktok",
      tokens.accessToken,
      tokens.refreshToken,
      tokens.accessExpiresAt,
      tokens.refreshExpiresAt,
    );
  } catch (error) {
    // The creator may have disconnected while TikTok was answering.
    const current = await usableConnection(userId, d);
    if (!current.ok) return current;
    console.error(
      "tiktok token failed: save",
      error instanceof Error ? error.name : "NonError",
    );
    return { ok: false, reason: "unavailable" };
  }

  return using({
    ...connection,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    accessExpiresAt: tokens.accessExpiresAt,
    refreshExpiresAt: tokens.refreshExpiresAt,
  });
}
