// What the two Instagram sign-in routes decide (src/app/api/connect/instagram),
// kept here so it can be tested. The same shape as connect-youtube.ts.
//
// Invariants:
//   - Nothing is sent to Instagram unless the returned `state` matches the one
//     in this browser's cookie.
//   - Only a creator connects: `userId` always comes from the session.
//   - Only a Business or Creator account connects: Instagram gives a personal
//     account no insights to read, so nothing is stored for one. This is
//     checked before the handle is compared.
//   - The account's username must be the creator's Instagram handle, so
//     nobody connects an account that isn't theirs.
//   - The redirect address is built from the fixed SITE_URL, never from the
//     request.
//   - Logs carry the step and a short code, never a token, a code, a state, a
//     secret, an error message or anything from the query.
//
// Instagram uses no PKCE, so the verifier in the cookie (shared with the other
// platforms' state) is never sent anywhere. Instagram and the database come in
// through `deps`, so node tests pass fakes.

import {
  callbackMatches,
  connectConfigured,
  type ConnectFailure,
  newConnectState,
  parseConnectState,
  serialiseConnectState,
} from "./social-connect.ts";
import {
  authorizeUrl,
  exchangeCode,
  fetchAccount,
  INSTAGRAM_SCOPES,
  InstagramError,
} from "./instagram.ts";
import { SITE_URL } from "./site.ts";

/** Registered with Meta, which wants it exactly. */
const REDIRECT_URI = `${SITE_URL}/api/connect/instagram/callback`;

/** How the profile and an account are compared: lower case, no "@". */
const sameHandle = (a: string, b: string) =>
  a.replace(/^@/, "").toLowerCase() === b.replace(/^@/, "").toLowerCase();

// Meta's docs say Business or Media_Creator; the spelling isn't confirmed, so
// case is ignored and "Creator" is read as the same thing. Anything else
// (a personal account, a type we've never seen) is refused.
const SUPPORTED_TYPES = ["business", "media_creator", "creator"];
const supportedType = (accountType: string) =>
  SUPPORTED_TYPES.includes(accountType.toLowerCase());

export type StartConnectDeps = {
  /** Redirects (by throwing) anyone who isn't a signed-in creator. */
  requireCreator: () => Promise<{ id: string }>;
  /** The creator's Instagram handle on their profile; null if they have none. */
  profileHandle: (userId: string) => Promise<string | null>;
};

// Imported lazily: both load the Supabase clients, which node tests cannot.
async function realStartDeps(): Promise<StartConnectDeps> {
  const auth = await import("./auth.ts");
  const social = await import("./db/social.ts");
  return {
    requireCreator: () => auth.requireRole("influencer"),
    profileHandle: (userId) => social.profileHandle(userId, "instagram"),
  };
}

/** The app's Meta keys. The message is fixed; the value is never in it. */
function appKey(name: "INSTAGRAM_CLIENT_ID" | "INSTAGRAM_CLIENT_SECRET") {
  const value = process.env[name] ?? "";
  if (value === "") throw new Error("An Instagram app key is not set");
  return value;
}

export async function startConnectInstagram(
  deps?: StartConnectDeps,
): Promise<
  | { ok: true; location: string; cookie: string }
  | { ok: false; reason: ConnectFailure }
> {
  const d = deps ?? (await realStartDeps());
  const user = await d.requireCreator();
  if (!connectConfigured(process.env, "instagram"))
    throw new Error("Instagram connecting is not set up");
  // Without a handle there is no account to match, so there is no point in
  // sending them to Instagram.
  if ((await d.profileHandle(user.id)) === null) {
    return { ok: false, reason: "failed" };
  }
  const connect = newConnectState();
  return {
    ok: true,
    location: authorizeUrl({
      clientId: appKey("INSTAGRAM_CLIENT_ID"),
      redirectUri: REDIRECT_URI,
      state: connect.state,
    }),
    cookie: serialiseConnectState(connect),
  };
}

export type FinishConnectDeps = {
  exchangeCode: typeof exchangeCode;
  fetchAccount: typeof fetchAccount;
  profileHandle: (userId: string) => Promise<string | null>;
  saveSocialConnection: (connection: {
    userId: string;
    platform: "instagram";
    externalId: string;
    handle: string;
    scopes: string[];
    accessToken: string;
    refreshToken: string;
    accessExpiresAt: Date;
    refreshExpiresAt: Date;
    /** What verifies the handle; null when Instagram gives no count. */
    followerCount: number | null;
  }) => Promise<{ ok: true } | { ok: false; reason: string }>;
};

async function realFinishDeps(): Promise<FinishConnectDeps> {
  const social = await import("./db/social.ts");
  return {
    exchangeCode,
    fetchAccount,
    profileHandle: (userId) => social.profileHandle(userId, "instagram"),
    saveSocialConnection: social.saveSocialConnection,
  };
}

function log(step: string, code: string) {
  console.error(`instagram connect failed: ${step} ${code}`);
}

// What db/refusal.ts throws for a failed save. Only the database's code is
// taken from it.
const SAVE_FAILED = /^save social connection failed \(([A-Z0-9]+)\)$/;

function errorCode(error: unknown): string {
  if (error instanceof InstagramError) return error.code;
  if (!(error instanceof Error)) return "NonError";
  return SAVE_FAILED.exec(error.message)?.[1] ?? error.name;
}

const failed = (reason: ConnectFailure) => ({ ok: false as const, reason });

export async function finishConnectInstagram(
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
    const clientId = appKey("INSTAGRAM_CLIENT_ID");
    const clientSecret = appKey("INSTAGRAM_CLIENT_SECRET");

    step = "exchange";
    const tokens = await d.exchangeCode({
      clientId,
      clientSecret,
      redirectUri: REDIRECT_URI,
      code: input.code,
    });

    // Meta may not report the permissions at all, which is not a refusal:
    // both were asked for and the reads fail safe if one is missing. When it
    // does report them, both are needed. Nothing is revoked.
    const granted =
      tokens.grantedScopes.length === 0
        ? [...INSTAGRAM_SCOPES]
        : tokens.grantedScopes;
    if (!INSTAGRAM_SCOPES.every((scope) => granted.includes(scope))) {
      return failed("missing_scope");
    }

    step = "account";
    const account = await d.fetchAccount(tokens.accessToken);
    // Before the handle is compared, and before anything is stored.
    if (!supportedType(account.accountType)) {
      return failed("account_type_unsupported");
    }

    step = "profile";
    const wanted = await d.profileHandle(input.userId);
    if (
      wanted === null ||
      account.username === null ||
      !sameHandle(account.username, wanted)
    ) {
      return failed("account_mismatch");
    }

    step = "save";
    const saved = await d.saveSocialConnection({
      userId: input.userId,
      platform: "instagram",
      externalId: account.id,
      handle: account.username,
      scopes: granted,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      accessExpiresAt: tokens.accessExpiresAt,
      refreshExpiresAt: tokens.refreshExpiresAt,
      followerCount: account.followers,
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
