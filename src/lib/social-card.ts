// What the "Connected TikTok", "Connected YouTube" and "Connected Instagram" cards on the creator's
// profile show, and the words for every way a sign-in or a read can end. Server-side: it reads
// social-connect.ts, which needs node:crypto, so the client card takes the
// result as props and imports only types from here.

import { formatDate, PLATFORM_RULES } from "./creator-profile.ts";
import { refusalText } from "./refusals.ts";
import { connectionStatusText, type ConnectOutcome } from "./social-connect.ts";
import type { AudienceReadFailure } from "./social-reads.ts";
import type { OwnSocialConnection, SocialPlatform } from "./social-rows.ts";
import { INSTAGRAM_SCOPES } from "./instagram.ts";
import { TIKTOK_SCOPES } from "./tiktok.ts";
import { YOUTUBE_SCOPE } from "./youtube.ts";

export type SocialCardView =
  | { kind: "add_handle" }
  | { kind: "connect" }
  | {
      kind: "connected";
      status: string;
      /** The profile's handle on this platform; null when it was removed. */
      handle: string | null;
      lastRead: string;
      /** What can be done besides disconnecting. */
      next: "update" | "reconnect" | "verify" | "none";
      /**
       * Whether the card offers the choice to let businesses see these figures:
       * never for YouTube, whose rules keep its data from anyone but the
       * creator (docs/app-review-audit.md §9.1).
       */
      canShare: boolean;
      /** The creator's current choice. */
      sharing: boolean;
    };

export function socialCardView({
  platform,
  connection,
  platformHandle,
  verified,
  configured,
}: {
  platform: SocialPlatform;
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
    if (platformHandle) return { kind: "connect" };
    // Instagram is offered only to a creator who has it on their profile, so
    // the cards of a creator who uses only TikTok or YouTube don't grow.
    return platform === "instagram" ? null : { kind: "add_handle" };
  }
  const required: readonly string[] =
    platform === "youtube"
      ? [YOUTUBE_SCOPE]
      : platform === "instagram"
        ? INSTAGRAM_SCOPES
        : TIKTOK_SCOPES;
  const allGranted = required.every((scope) =>
    connection.scopes.includes(scope),
  );
  // A YouTube channel can hide its subscriber count, and then connecting
  // can't verify the handle. Say so, and say what else works.
  const status =
    platform === "youtube" &&
    !verified &&
    platformHandle !== null &&
    connection.status === "connected"
      ? "Connected, but YouTube didn’t share your follower count, so your handle isn’t verified yet. Ask for a bio-code check instead."
      : connectionStatusText(connection.status, connection.scopes, platform);
  return {
    kind: "connected",
    status,
    handle: platformHandle,
    lastRead: connection.lastReadAt
      ? `Last read on ${formatDate(connection.lastReadAt)}`
      : "Not read yet",
    canShare: platform !== "youtube",
    sharing: connection.sharing,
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

function connectFailures(
  platform: SocialPlatform,
): Record<Exclude<ConnectOutcome, "connected">, string> {
  const name = PLATFORM_RULES[platform].label;
  const missingScope: Record<SocialPlatform, string> = {
    tiktok:
      "TikTok needs permission to share your profile name. Connect again and allow it.",
    youtube:
      "YouTube needs permission to read your channel. Connect again and allow it.",
    instagram:
      "Instagram needs permission to read your account and its insights. Connect again and allow it.",
  };
  const accountKind: Record<SocialPlatform, string> = {
    tiktok: "TikTok account",
    youtube: "YouTube channel",
    instagram: "Instagram account",
  };
  return {
    state: `That sign-in didn’t finish. Press Connect ${name} to start again.`,
    declined: `You didn’t allow access, so ${name} isn’t connected.`,
    missing_scope: missingScope[platform],
    account_mismatch: `That ${accountKind[platform]} doesn’t match the handle on your profile. Check both match, then try again.`,
    // Only Instagram sends this; the other words are for completeness.
    account_type_unsupported:
      platform === "instagram"
        ? "Instagram needs a professional account. Switch in Instagram settings, then try again."
        : `${name} can’t read that kind of account. Try another account.`,
    handle_taken: refusalText("handle_verified_elsewhere"),
    elsewhere: refusalText("account_connected_elsewhere"),
    corrected: refusalText("connection_corrected"),
    failed: `We couldn’t connect ${name}. Please try again.`,
  };
}

/**
 * The words for `?tiktok=` or `?youtube=` on the profile. Anyone can type
 * that address, so an unknown value shows nothing, and "connected" needs a
 * connection.
 */
export function connectNotice(
  platform: SocialPlatform,
  value: string | string[] | undefined,
  connected: boolean,
): SocialNotice | null {
  if (value === "connected") {
    return connected
      ? {
          status: "success",
          message: `${PLATFORM_RULES[platform].label} connected.`,
        }
      : null;
  }
  const failures = connectFailures(platform);
  if (typeof value !== "string" || !Object.hasOwn(failures, value)) {
    return null;
  }
  return {
    status: "error",
    message: failures[value as keyof typeof failures],
  };
}

function readFailures(
  platform: SocialPlatform,
): Record<AudienceReadFailure, string> {
  const name = PLATFORM_RULES[platform].label;
  const isYoutube = platform === "youtube";
  const audience = isYoutube ? "subscriber" : "follower";
  const noun =
    platform === "youtube"
      ? "long videos"
      : platform === "instagram"
        ? "Reels"
        : "videos";
  return {
    read_too_soon: "You can update figures once a day.",
    needs_reconnect: `Reconnect ${name} to keep figures up to date.`,
    not_connected: `Connect your ${name} account first.`,
    unavailable: "Something went wrong. Try again.",
    missing_scope: `${name} didn’t share your ${audience} and view figures. Reconnect and allow everything it asks for.`,
    handle_changed: `Your ${name} handle doesn’t match the one on your profile. Check both match, then try again.`,
    // Connecting verifies a YouTube handle only when the channel shows its
    // subscriber count, so a creator who hides it needs to know why. An
    // Instagram account that was renamed after connecting no longer matches
    // what was verified; that is not the profile's handle having changed.
    not_verified: isYoutube
      ? "Verify your YouTube handle first. If your channel hides its subscriber count, we can’t verify it by connecting."
      : platform === "instagram"
        ? "The Instagram account you connected has a different username now. Reconnect Instagram, or update the handle on your profile to match."
        : "Verify this account first.",
    too_few_to_clear: `${name} shows too few recent ${noun} to recheck your views. Request a recheck and we’ll look.`,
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
