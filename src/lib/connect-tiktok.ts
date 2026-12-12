// What the two TikTok sign-in routes decide (src/app/api/connect/tiktok), kept
// here so it can be tested.
//
// Invariants:
//   - Nothing is sent to TikTok unless the returned `state` matches the one in
//     this browser's cookie.
//   - Only a creator connects: `userId` always comes from the session.
//   - Logs carry the step and a short code, never a token, a code, a state, an
//     error message or anything from the query.
//
// TikTok and the database come in through `deps`, so node tests pass fakes.

import {
  callbackMatches,
  connectConfigured,
  newConnectState,
  parseConnectState,
  serialiseConnectState,
} from "./social-connect.ts";
import { SITE_URL } from "./site.ts";
import {
  authorizeUrl,
  codeChallenge,
  exchangeCode,
  fetchAccount,
  TikTokError,
} from "./tiktok.ts";

/** Registered with TikTok, which wants it exactly: https, no query. */
const REDIRECT_URI = `${SITE_URL}/api/connect/tiktok/callback`;

export type ConnectFailure =
  | "state"
  | "declined"
  | "missing_scope"
  | "account_mismatch"
  | "handle_taken"
  | "elsewhere"
  | "failed";

/** The value of `?tiktok=` on the profile after a sign-in. */
export type ConnectOutcome = "connected" | ConnectFailure;

export function connectResultUrl(outcome: ConnectOutcome): string {
  return `${SITE_URL}/profile?tiktok=${outcome}#platforms`;
}

/**
 * For the state cookie; a `maxAge` of 0 clears it. "lax" so that it comes back
 * with the navigation from TikTok.
 */
export function connectCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    // Only the two sign-in routes read it.
    path: "/api/connect/tiktok",
    maxAge,
  };
}

export type StartConnectDeps = {
  /** Redirects (by throwing) anyone who isn't a signed-in creator. */
  requireCreator: () => Promise<unknown>;
};

// Imported lazily: both load the Supabase clients, which node tests cannot.
async function realStartDeps(): Promise<StartConnectDeps> {
  const auth = await import("./auth.ts");
  return { requireCreator: () => auth.requireRole("influencer") };
}

export async function startConnectTiktok(
  deps?: StartConnectDeps,
): Promise<{ location: string; cookie: string }> {
  const d = deps ?? (await realStartDeps());
  await d.requireCreator();
  if (!connectConfigured()) throw new Error("TikTok connecting is not set up");
  const connect = newConnectState();
  return {
    location: authorizeUrl({
      state: connect.state,
      challenge: codeChallenge(connect.verifier),
      redirectUri: REDIRECT_URI,
    }),
    cookie: serialiseConnectState(connect),
  };
}

export type FinishConnectDeps = {
  exchangeCode: typeof exchangeCode;
  fetchAccount: typeof fetchAccount;
  saveSocialConnection: (connection: {
    userId: string;
    platform: "tiktok";
    externalId: string;
    handle: string;
    scopes: string[];
    accessToken: string;
    refreshToken: string;
    accessExpiresAt: Date;
    refreshExpiresAt: Date;
    /** What verifies the handle; null when TikTok didn't share it. */
    followerCount: number | null;
  }) => Promise<{ ok: true } | { ok: false; reason: string }>;
};

async function realFinishDeps(): Promise<FinishConnectDeps> {
  const social = await import("./db/social.ts");
  return {
    exchangeCode,
    fetchAccount,
    saveSocialConnection: social.saveSocialConnection,
  };
}

function log(step: string, code: string) {
  console.error(`tiktok connect failed: ${step} ${code}`);
}

// What db/refusal.ts throws for a failed save. Only the database's code is
// taken from it.
const SAVE_FAILED = /^save social connection failed \(([A-Z0-9]+)\)$/;

function errorCode(error: unknown): string {
  if (error instanceof TikTokError) return error.code;
  if (!(error instanceof Error)) return "NonError";
  return SAVE_FAILED.exec(error.message)?.[1] ?? error.name;
}

const failed = (reason: ConnectFailure) => ({ ok: false as const, reason });

export async function finishConnectTiktok(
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

    // Without this scope there is no handle to match, so nothing to keep.
    // Nothing is revoked, here or below: the same TikTok account may be
    // connected already, and revoking would end that connection too.
    if (!tokens.grantedScopes.includes("user.info.profile")) {
      return failed("missing_scope");
    }

    step = "account";
    const account = await d.fetchAccount(
      tokens.accessToken,
      tokens.grantedScopes,
    );
    if (account.handle === null) {
      log("account", "no_handle");
      return failed("failed");
    }

    step = "save";
    const saved = await d.saveSocialConnection({
      userId: input.userId,
      platform: "tiktok",
      externalId: account.openId,
      handle: account.handle,
      scopes: tokens.grantedScopes,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      accessExpiresAt: tokens.accessExpiresAt,
      refreshExpiresAt: tokens.refreshExpiresAt,
      followerCount: account.followerCount,
    });
    if (saved.ok) return { ok: true };
    if (saved.reason === "handle_mismatch") return failed("account_mismatch");
    if (saved.reason === "handle_verified_elsewhere") {
      return failed("handle_taken");
    }
    if (saved.reason === "account_connected_elsewhere") {
      return failed("elsewhere");
    }
    log("save", saved.reason);
    return failed("failed");
  } catch (error) {
    log(step, errorCode(error));
    return failed("failed");
  }
}
