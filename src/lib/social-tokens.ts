// A usable access token for a connected creator on any platform, shared by
// every read (design: docs/superpowers/specs/2026-12-11-social-connect-design.md
// §5.2).
//
// A platform may rotate refresh tokens so the old one stops working at once
// (TikTok does), so two processes refreshing together is normal: one wins and
// the other is refused. A refusal therefore marks the connection only when the
// stored refresh token is still the one that was refused. Being rate limited,
// an outage or an answer we don't understand marks nothing.
//
// Logs carry the platform, a step and a code, never a token or anything the
// platform sent. The database and the platforms come in through `deps`, so node
// tests pass fakes.

import { SocialCryptoError } from "./social-crypto.ts";
import type {
  ProviderTokens,
  SocialPlatform,
  StoredConnection,
} from "./social-rows.ts";
import { refreshLongLived as refreshInstagram } from "./instagram.ts";
import { refreshTokens as refreshTiktok } from "./tiktok.ts";
import { refreshTokens as refreshYoutube } from "./youtube.ts";

const DAY_MS = 24 * 60 * 60_000;

/**
 * How long before a token expires it is refreshed. Instagram has no refresh
 * token: its 60-day token is refreshed with itself, and an expired one can't
 * be, so it is renewed a week ahead.
 */
export const REFRESH_LEAD_MS: Record<SocialPlatform, number> = {
  tiktok: 5 * 60_000,
  youtube: 5 * 60_000,
  instagram: 7 * DAY_MS,
};

// Meta refuses to refresh an Instagram token under 24 hours old, and the error
// it gives is unconfirmed. We don't store when a token was issued, but its
// lifetime is 60 days, so more than 59 days left means it is under a day old.
// (60-day assumption: instagram.ts clamps every stored expiry to 60 days.)
const INSTAGRAM_YOUNG_REMAINING_MS = 59 * DAY_MS;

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
    platform: SocialPlatform,
  ) => Promise<StoredConnection | null>;
  refresh: Record<
    SocialPlatform,
    (refreshToken: string) => Promise<ProviderTokens>
  >;
  saveRefreshedTokens: (
    userId: string,
    platform: SocialPlatform,
    accessToken: string,
    refreshToken: string,
    accessExpiresAt: Date,
    refreshExpiresAt: Date,
  ) => Promise<void>;
  markNeedsReconnect: (
    userId: string,
    platform: SocialPlatform,
    code: string,
    seenAccessExpiresAt: Date,
  ) => Promise<void>;
};

/** Each platform's refresh call, for the real deps of every reader. */
export const providerRefresh: TokenDeps["refresh"] = {
  tiktok: refreshTiktok,
  youtube: refreshYoutube,
  // The token is its own refresh token.
  instagram: refreshInstagram,
};

// Imported lazily because it loads the Supabase clients, which node tests cannot.
async function realDeps(): Promise<TokenDeps> {
  const social = await import("./db/social.ts");
  return {
    readStoredConnection: social.readStoredConnection,
    refresh: providerRefresh,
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
  platform: SocialPlatform,
  deps: Pick<TokenDeps, "readStoredConnection">,
): Promise<UsableConnection> {
  let connection: StoredConnection | null;
  try {
    connection = await deps.readStoredConnection(userId, platform);
  } catch (error) {
    if (!(error instanceof SocialCryptoError)) throw error;
    console.error(`${platform} token failed: open`, error.name);
    return { ok: false, reason: "unavailable" };
  }
  if (connection === null) return { ok: false, reason: "not_connected" };
  if (connection.status === "needs_reconnect") {
    return { ok: false, reason: "needs_reconnect" };
  }
  return { ok: true, connection };
}

// What both platforms' error classes look like, without importing either: the
// refresh answered with an error we can classify by its `code`.
function errorCode(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  const { code, status } = error as { code?: unknown; status?: unknown };
  if (typeof code !== "string" || typeof status !== "number") return null;
  return code;
}

const using = (connection: StoredConnection): ConnectedToken => ({
  ok: true,
  accessToken: connection.accessToken,
  connection,
});

/**
 * The stored access token, refreshed first when under its platform's lead time
 * (`REFRESH_LEAD_MS`) remains. Pass `rejectedToken` when the platform refused a
 * token that looked unexpired: it is refreshed unless another process has
 * replaced it already.
 */
export async function connectedAccessToken(
  userId: string,
  platform: SocialPlatform,
  now: Date,
  deps?: TokenDeps,
  options: { rejectedToken?: string } = {},
): Promise<ConnectedToken> {
  const d = deps ?? (await realDeps());
  const stored = await usableConnection(userId, platform, d);
  if (!stored.ok) return stored;
  const { connection } = stored;

  const remaining = connection.accessExpiresAt.getTime() - now.getTime();
  if (
    remaining >= REFRESH_LEAD_MS[platform] &&
    connection.accessToken !== options.rejectedToken
  ) {
    return using(connection);
  }
  if (connection.refreshExpiresAt.getTime() <= now.getTime()) {
    await d.markNeedsReconnect(
      userId,
      platform,
      "refresh_expired",
      connection.accessExpiresAt,
    );
    return { ok: false, reason: "needs_reconnect" };
  }
  if (platform === "instagram" && remaining > INSTAGRAM_YOUNG_REMAINING_MS) {
    // Only reachable when Instagram rejected a token that looks unexpired.
    console.error(`${platform} token failed: refresh`, "too_new");
    return { ok: false, reason: "unavailable" };
  }

  let tokens: ProviderTokens;
  try {
    tokens = await d.refresh[platform](connection.refreshToken);
  } catch (error) {
    const code = errorCode(error);
    if (code === null) throw error;
    if (code !== "refused") {
      console.error(`${platform} token failed: refresh`, code);
      // Instagram's lead window is a week, so the stored token has not expired
      // yet: an outage shouldn't stop a read that would work. Not for a token
      // Instagram just refused.
      if (
        platform === "instagram" &&
        remaining > 0 &&
        connection.accessToken !== options.rejectedToken
      ) {
        return using(connection);
      }
      return { ok: false, reason: "unavailable" };
    }
    const current = await usableConnection(userId, platform, d);
    if (!current.ok) return current;
    if (current.connection.refreshToken !== connection.refreshToken) {
      return using(current.connection);
    }
    // The expiry from before the refresh: if anything has replaced the tokens
    // since, the database leaves the connection alone.
    await d.markNeedsReconnect(
      userId,
      platform,
      "refresh_refused",
      connection.accessExpiresAt,
    );
    return { ok: false, reason: "needs_reconnect" };
  }

  try {
    await d.saveRefreshedTokens(
      userId,
      platform,
      tokens.accessToken,
      tokens.refreshToken,
      tokens.accessExpiresAt,
      tokens.refreshExpiresAt,
    );
  } catch (error) {
    // The creator may have disconnected while TikTok was answering.
    const current = await usableConnection(userId, platform, d);
    if (!current.ok) return current;
    console.error(
      `${platform} token failed: save`,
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
