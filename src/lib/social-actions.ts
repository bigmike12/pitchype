// What happens to a connection (TikTok, YouTube or Instagram) outside the sign-in:
// disconnecting, and the read that follows a connect or a recheck request.
//
// Invariants:
//   - Disconnect always deletes the stored tokens. Telling the platform is best
//     effort: nothing about the tokens or the platform can stop the delete.
//   - `userId` always comes from the session.
//   - Logs carry a step and a code, never a token or an error's words.
//
// The platforms and the database come in through `deps`, so node tests pass fakes.

import {
  readInstagramAudience,
  readTiktokAudience,
  readYoutubeAudience,
  type AudienceReadResult,
} from "./social-reads.ts";
import type { SocialPlatform } from "./social-rows.ts";
import {
  connectedAccessToken,
  providerRefresh,
  type TokenDeps,
} from "./social-tokens.ts";
import {
  InstagramError,
  revokeAccess as revokeInstagram,
} from "./instagram.ts";
import { TikTokError, revokeAccess as revokeTiktok } from "./tiktok.ts";
import { YoutubeError, revokeAccess as revokeYoutube } from "./youtube.ts";

export type DisconnectDeps = Omit<TokenDeps, "markNeedsReconnect"> & {
  revokeAccess: Record<SocialPlatform, (accessToken: string) => Promise<void>>;
  disconnectSocialConnection: (
    userId: string,
    platform: SocialPlatform,
  ) => Promise<void>;
};

// Imported lazily because it loads the Supabase clients, which node tests cannot.
async function realDeps(): Promise<DisconnectDeps> {
  const social = await import("./db/social.ts");
  return {
    readStoredConnection: social.readStoredConnection,
    refresh: providerRefresh,
    saveRefreshedTokens: social.saveRefreshedTokens,
    revokeAccess: {
      tiktok: revokeTiktok,
      youtube: revokeYoutube,
      instagram: revokeInstagram,
    },
    disconnectSocialConnection: social.disconnectSocialConnection,
  };
}

function errorCode(error: unknown): string {
  if (
    error instanceof TikTokError ||
    error instanceof YoutubeError ||
    error instanceof InstagramError
  ) {
    return error.code;
  }
  return error instanceof Error ? error.name : "NonError";
}

export async function disconnectSocial(
  userId: string,
  platform: SocialPlatform,
  now: Date,
  deps?: DisconnectDeps,
): Promise<void> {
  const d = deps ?? (await realDeps());
  try {
    const token = await connectedAccessToken(userId, platform, now, {
      ...d,
      // The row is about to go: marking it would only tell the creator about
      // their own disconnect.
      markNeedsReconnect: async () => {},
    });
    if (token.ok) await d.revokeAccess[platform](token.accessToken);
  } catch (error) {
    console.error(`${platform} disconnect failed: revoke`, errorCode(error));
  }
  await d.disconnectSocialConnection(userId, platform);
}

type Reader = (
  userId: string,
  now: Date,
  options: { ignoreDailyLimit?: boolean },
) => Promise<AudienceReadResult>;

/** One reader per platform; a new platform fails to compile until it has one. */
export const READERS: Record<SocialPlatform, Reader> = {
  tiktok: readTiktokAudience,
  youtube: readYoutubeAudience,
  instagram: readInstagramAudience,
};

/** The platform comes from a hidden field, so it is checked, never trusted. */
export function isSocialPlatform(value: string): value is SocialPlatform {
  return Object.hasOwn(READERS, value);
}

/**
 * A read nobody is waiting on the words of: it never throws. True when a check
 * was written. No connection, or one already read today, is not an error.
 */
export async function readAudienceQuietly(
  userId: string,
  platform: SocialPlatform,
  options: { ignoreDailyLimit?: boolean },
  read: Reader = READERS[platform],
): Promise<boolean> {
  try {
    const result = await read(userId, new Date(), options);
    if (result.ok) return true;
    if (
      result.reason !== "not_connected" &&
      result.reason !== "read_too_soon"
    ) {
      console.error(`${platform} read failed: quiet`, result.reason);
    }
  } catch (error) {
    console.error(`${platform} read failed: quiet`, errorCode(error));
  }
  return false;
}
