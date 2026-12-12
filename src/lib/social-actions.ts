// What happens to a TikTok connection outside the sign-in: disconnecting, and
// the read that follows a connect or a recheck request.
//
// Invariants:
//   - Disconnect always deletes the stored tokens. Telling TikTok is best
//     effort: nothing about the tokens or TikTok can stop the delete.
//   - `userId` always comes from the session.
//   - Logs carry a step and a code, never a token or an error's words.
//
// TikTok and the database come in through `deps`, so node tests pass fakes.

import { readTiktokAudience } from "./social-reads.ts";
import {
  connectedAccessToken,
  providerRefresh,
  type TokenDeps,
} from "./social-tokens.ts";
import { TikTokError, revokeAccess } from "./tiktok.ts";

export type DisconnectDeps = Omit<TokenDeps, "markNeedsReconnect"> & {
  revokeAccess: typeof revokeAccess;
  disconnectSocialConnection: (
    userId: string,
    platform: "tiktok",
  ) => Promise<void>;
};

// Imported lazily because it loads the Supabase clients, which node tests cannot.
async function realDeps(): Promise<DisconnectDeps> {
  const social = await import("./db/social.ts");
  return {
    readStoredConnection: social.readStoredConnection,
    refresh: providerRefresh,
    saveRefreshedTokens: social.saveRefreshedTokens,
    revokeAccess,
    disconnectSocialConnection: social.disconnectSocialConnection,
  };
}

function errorCode(error: unknown): string {
  if (error instanceof TikTokError) return error.code;
  return error instanceof Error ? error.name : "NonError";
}

export async function disconnectTiktok(
  userId: string,
  now: Date,
  deps?: DisconnectDeps,
): Promise<void> {
  const d = deps ?? (await realDeps());
  try {
    const token = await connectedAccessToken(userId, "tiktok", now, {
      ...d,
      // The row is about to go: marking it would only tell the creator about
      // their own disconnect.
      markNeedsReconnect: async () => {},
    });
    if (token.ok) await d.revokeAccess(token.accessToken);
  } catch (error) {
    console.error("tiktok disconnect failed: revoke", errorCode(error));
  }
  await d.disconnectSocialConnection(userId, "tiktok");
}

/**
 * A read nobody is waiting on the words of: it never throws. True when a check
 * was written. No connection, or one already read today, is not an error.
 */
export async function readTiktokQuietly(
  userId: string,
  options: { ignoreDailyLimit?: boolean },
  read: typeof readTiktokAudience = readTiktokAudience,
): Promise<boolean> {
  try {
    const result = await read(userId, new Date(), options);
    if (result.ok) return true;
    if (
      result.reason !== "not_connected" &&
      result.reason !== "read_too_soon"
    ) {
      console.error("tiktok read failed: quiet", result.reason);
    }
  } catch (error) {
    console.error("tiktok read failed: quiet", errorCode(error));
  }
  return false;
}
