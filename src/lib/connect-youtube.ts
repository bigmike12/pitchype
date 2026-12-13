// What the two YouTube sign-in routes decide (src/app/api/connect/youtube),
// kept here so it can be tested. The same shape as connect-tiktok.ts.
//
// Invariants:
//   - Nothing is sent to Google unless the returned `state` matches the one in
//     this browser's cookie.
//   - Only a creator connects: `userId` always comes from the session.
//   - A Google account may hold several channels; only the one whose handle is
//     the creator's YouTube handle is kept, so nobody connects a channel
//     that isn't theirs.
//   - Logs carry the step and a short code, never a token, a code, a state, an
//     error message or anything from the query.
//
// Google and the database come in through `deps`, so node tests pass fakes.

import {
  callbackMatches,
  connectConfigured,
  type ConnectFailure,
  newConnectState,
  parseConnectState,
  serialiseConnectState,
} from "./social-connect.ts";
import { SITE_URL } from "./site.ts";
import {
  authorizeUrl,
  exchangeCode,
  fetchChannels,
  YOUTUBE_SCOPE,
  YoutubeError,
} from "./youtube.ts";

/** Registered with Google, which wants it exactly. */
const REDIRECT_URI = `${SITE_URL}/api/connect/youtube/callback`;

/** How the profile and a channel are compared: lower case, no "@". */
const sameHandle = (a: string, b: string) =>
  a.replace(/^@/, "").toLowerCase() === b.replace(/^@/, "").toLowerCase();

export type StartConnectDeps = {
  /** Redirects (by throwing) anyone who isn't a signed-in creator. */
  requireCreator: () => Promise<{ id: string }>;
  /** The creator's YouTube handle on their profile; null if they have none. */
  profileHandle: (userId: string) => Promise<string | null>;
};

// Imported lazily: both load the Supabase clients, which node tests cannot.
async function realStartDeps(): Promise<StartConnectDeps> {
  const auth = await import("./auth.ts");
  const social = await import("./db/social.ts");
  return {
    requireCreator: () => auth.requireRole("influencer"),
    profileHandle: (userId) => social.profileHandle(userId, "youtube"),
  };
}

export async function startConnectYoutube(
  deps?: StartConnectDeps,
): Promise<
  | { ok: true; location: string; cookie: string }
  | { ok: false; reason: ConnectFailure }
> {
  const d = deps ?? (await realStartDeps());
  const user = await d.requireCreator();
  if (!connectConfigured(process.env, "youtube"))
    throw new Error("YouTube connecting is not set up");
  // Without a handle there is no channel to match, so there is no point in
  // sending them to Google.
  if ((await d.profileHandle(user.id)) === null) {
    return { ok: false, reason: "failed" };
  }
  const connect = newConnectState();
  return {
    ok: true,
    location: authorizeUrl({
      state: connect.state,
      verifier: connect.verifier,
      redirectUri: REDIRECT_URI,
    }),
    cookie: serialiseConnectState(connect),
  };
}

export type FinishConnectDeps = {
  exchangeCode: typeof exchangeCode;
  fetchChannels: typeof fetchChannels;
  profileHandle: (userId: string) => Promise<string | null>;
  saveSocialConnection: (connection: {
    userId: string;
    platform: "youtube";
    externalId: string;
    handle: string;
    scopes: string[];
    accessToken: string;
    refreshToken: string;
    accessExpiresAt: Date;
    refreshExpiresAt: Date;
    /** What verifies the handle; null when the channel hides its count. */
    followerCount: number | null;
  }) => Promise<{ ok: true } | { ok: false; reason: string }>;
};

async function realFinishDeps(): Promise<FinishConnectDeps> {
  const social = await import("./db/social.ts");
  return {
    exchangeCode,
    fetchChannels,
    profileHandle: (userId) => social.profileHandle(userId, "youtube"),
    saveSocialConnection: social.saveSocialConnection,
  };
}

function log(step: string, code: string) {
  console.error(`youtube connect failed: ${step} ${code}`);
}

// What db/refusal.ts throws for a failed save. Only the database's code is
// taken from it.
const SAVE_FAILED = /^save social connection failed \(([A-Z0-9]+)\)$/;

function errorCode(error: unknown): string {
  if (error instanceof YoutubeError) return error.code;
  if (!(error instanceof Error)) return "NonError";
  return SAVE_FAILED.exec(error.message)?.[1] ?? error.name;
}

const failed = (reason: ConnectFailure) => ({ ok: false as const, reason });

export async function finishConnectYoutube(
  input: {
    userId: string;
    cookie: string | undefined;
    state: string | null;
    code: string | null;
    error: string | null;
  },
  deps?: FinishConnectDeps,
): Promise<{ ok: true } | { ok: false; reason: ConnectFailure }> {
  const stored = parseConnectState(input.cookie);
  if (!stored || !callbackMatches(stored, input.state)) return failed("state");
  if (input.error === "access_denied") return failed("declined");
  if (input.error !== null || !input.code) {
    log("callback", input.error !== null ? "error_returned" : "no_code");
    return failed("failed");
  }

  let step = "setup";
  try {
    const d = deps ?? (await realFinishDeps());

    step = "exchange";
    const tokens = await d.exchangeCode({
      code: input.code,
      verifier: stored.verifier,
      redirectUri: REDIRECT_URI,
    });

    // Without this scope there is nothing to read, so nothing to keep.
    // Nothing is revoked: the same Google account may be connected already,
    // and revoking would end that connection too.
    if (!tokens.grantedScopes.includes(YOUTUBE_SCOPE)) {
      return failed("missing_scope");
    }

    step = "channels";
    const channels = await d.fetchChannels(tokens.accessToken);
    step = "profile";
    const wanted = await d.profileHandle(input.userId);
    const channel =
      wanted === null
        ? undefined
        : channels.find(
            (c) => c.handle !== null && sameHandle(c.handle, wanted),
          );
    if (channel === undefined || channel.handle === null) {
      return failed("account_mismatch");
    }

    step = "save";
    const saved = await d.saveSocialConnection({
      userId: input.userId,
      platform: "youtube",
      externalId: channel.id,
      handle: channel.handle,
      scopes: tokens.grantedScopes,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      accessExpiresAt: tokens.accessExpiresAt,
      refreshExpiresAt: tokens.refreshExpiresAt,
      followerCount: channel.subscriberCount,
    });
    if (saved.ok) return { ok: true };
    if (saved.reason === "handle_mismatch") return failed("account_mismatch");
    if (saved.reason === "handle_verified_elsewhere") {
      return failed("handle_taken");
    }
    if (saved.reason === "account_connected_elsewhere") {
      return failed("elsewhere");
    }
    if (saved.reason === "connection_corrected") return failed("corrected");
    log("save", saved.reason);
    return failed("failed");
  } catch (error) {
    log(step, errorCode(error));
    return failed("failed");
  }
}
