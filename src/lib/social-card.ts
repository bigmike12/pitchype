// What the "Connected TikTok" card on the creator's profile shows, and the
// words for every way a sign-in or a read can end. Server-side: it reads
// social-connect.ts, which needs node:crypto, so the client card takes the
// result as props and imports only types from here.

import type { ConnectOutcome } from "./connect-tiktok.ts";
import { formatDate } from "./creator-profile.ts";
import { refusalText } from "./refusals.ts";
import { connectionStatusText } from "./social-connect.ts";
import type { AudienceReadFailure } from "./social-reads.ts";
import type { OwnSocialConnection } from "./social-rows.ts";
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

const READ_FAILURES: Record<AudienceReadFailure, string> = {
  read_too_soon: "You can update figures once a day.",
  needs_reconnect: "Reconnect TikTok to keep figures up to date.",
  not_connected: refusalText("no_connection"),
  unavailable: "Something went wrong. Try again.",
  missing_scope:
    "TikTok didn’t share your follower and view figures. Reconnect and allow everything it asks for.",
  handle_changed: refusalText("handle_changed"),
  not_verified: refusalText("not_verified"),
  too_few_to_clear: refusalText("too_few_to_clear"),
};

export function readFailureText(reason: AudienceReadFailure): string {
  return READ_FAILURES[reason];
}
