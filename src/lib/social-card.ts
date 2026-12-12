// What the "Connected TikTok" card on the creator's profile shows, and the
// words for every way a sign-in or a read can end. Server-side: it reads
// social-connect.ts, which needs node:crypto, so the client card takes the
// result as props and imports only types from here.

import { formatDate } from "./creator-profile.ts";
import { refusalText } from "./refusals.ts";
import { connectionStatusText, type ConnectOutcome } from "./social-connect.ts";
import type { AudienceReadFailure } from "./social-reads.ts";
import type { OwnSocialConnection, SocialPlatform } from "./social-rows.ts";
import { TIKTOK_SCOPES } from "./tiktok.ts";

export type SocialCardView =
  | { kind: "add_handle" }
  | { kind: "connect" }
  | {
      kind: "connected";
      status: string;
      /** The profile's TikTok handle; null when it was removed. */
      handle: string | null;
      lastRead: string;
      /** What can be done besides disconnecting. */
      next: "update" | "reconnect" | "verify" | "none";
    };

export function socialCardView({
  connection,
  platformHandle,
  verified,
  configured,
}: {
  connection: OwnSocialConnection | null;
  /** From the profile, never the connection, whose copy can go stale. */
  platformHandle: string | null;
  /** Whether that handle is verified, which reading needs (connecting verifies). */
  verified: boolean;
  /** Whether this environment can connect at all (connectConfigured()). */
  configured: boolean;
}): SocialCardView | null {
  // Null means no card: there is nothing to show and nothing that would work.
  if (!connection) {
    if (!configured) return null;
    // Connecting is what verifies the handle, so a handle is all it needs.
    return { kind: platformHandle ? "connect" : "add_handle" };
  }
  const allGranted = TIKTOK_SCOPES.every((scope) =>
    connection.scopes.includes(scope),
  );
  return {
    kind: "connected",
    status: connectionStatusText(connection.status, connection.scopes),
    handle: platformHandle,
    lastRead: connection.lastReadAt
      ? `Last read on ${formatDate(connection.lastReadAt)}`
      : "Not read yet",
    next: !configured
      ? "none"
      : !verified
        ? "verify"
        : connection.status === "connected" && allGranted
          ? "update"
          : "reconnect",
  };
}

export type SocialNotice = { status: "success" | "error"; message: string };

const CONNECT_FAILURES: Record<Exclude<ConnectOutcome, "connected">, string> = {
  state: "That sign-in didn’t finish. Press Connect TikTok to start again.",
  declined: "You didn’t allow access, so TikTok isn’t connected.",
  missing_scope:
    "TikTok needs permission to share your profile name. Connect again and allow it.",
  account_mismatch:
    "That TikTok account doesn’t match the handle on your profile. Check both match, then try again.",
  handle_taken: refusalText("handle_verified_elsewhere"),
  elsewhere: refusalText("account_connected_elsewhere"),
  failed: "We couldn’t connect TikTok. Please try again.",
};

/**
 * The words for `?tiktok=` on the profile. Anyone can type that address, so
 * an unknown value shows nothing, and "connected" needs a connection.
 */
export function connectNotice(
  value: string | string[] | undefined,
  connected: boolean,
): SocialNotice | null {
  if (value === "connected") {
    return connected
      ? { status: "success", message: "TikTok connected." }
      : null;
  }
  if (typeof value !== "string" || !Object.hasOwn(CONNECT_FAILURES, value)) {
    return null;
  }
  return {
    status: "error",
    message: CONNECT_FAILURES[value as keyof typeof CONNECT_FAILURES],
  };
}

const PLATFORM_NAME: Record<SocialPlatform, string> = {
  tiktok: "TikTok",
  youtube: "YouTube",
};

function readFailures(
  platform: SocialPlatform,
): Record<AudienceReadFailure, string> {
  const name = PLATFORM_NAME[platform];
  const isYoutube = platform === "youtube";
  const audience = isYoutube ? "subscriber" : "follower";
  return {
    read_too_soon: "You can update figures once a day.",
    needs_reconnect: `Reconnect ${name} to keep figures up to date.`,
    not_connected: `Connect your ${name} account first.`,
    unavailable: "Something went wrong. Try again.",
    missing_scope: `${name} didn’t share your ${audience} and view figures. Reconnect and allow everything it asks for.`,
    handle_changed: `Your ${name} handle doesn’t match the one on your profile. Check both match, then try again.`,
    // Connecting verifies a YouTube handle only when the channel shows its
    // subscriber count, so a creator who hides it needs to know why.
    not_verified: isYoutube
      ? "Verify your YouTube handle first. If your channel hides its subscriber count, we can’t verify it by connecting."
      : "Verify this account first.",
    too_few_to_clear: `${name} shows too few recent ${isYoutube ? "long videos" : "videos"} to recheck your views. Request a recheck and we’ll look.`,
    quota: `${name} can’t be read right now. Try again tomorrow.`,
    no_follower_count: `${name} didn’t share your ${audience} count, so we can’t read figures yet.`,
  };
}

export function readFailureText(
  reason: AudienceReadFailure,
  platform: SocialPlatform = "tiktok",
): string {
  return readFailures(platform)[reason];
}
