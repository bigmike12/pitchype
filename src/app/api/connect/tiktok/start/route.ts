// Sends a signed-in creator to TikTok's sign-in, keeping the `state` and PKCE
// verifier in a short-lived cookie for the way back (../callback). Decisions
// are in src/lib/connect-tiktok.ts.

import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";

import { startConnectTiktok } from "@/lib/connect-tiktok";
import {
  CONNECT_COOKIES,
  CONNECT_TTL_SECONDS,
  connectCookieOptions,
  connectResultUrl,
} from "@/lib/social-connect";

export async function GET() {
  // Read first, so a build never tries to prerender this (Cache Components).
  const cookieStore = await cookies();

  let start;
  try {
    start = await startConnectTiktok();
  } catch (error) {
    // Not an error: the redirect for someone who isn't a signed-in creator.
    unstable_rethrow(error);
    // Most likely TikTok's keys aren't set in this environment.
    console.error(
      "tiktok connect failed: start",
      error instanceof Error ? error.name : "NonError",
    );
    return NextResponse.redirect(connectResultUrl("tiktok", "failed"));
  }

  cookieStore.set(
    CONNECT_COOKIES.tiktok,
    start.cookie,
    connectCookieOptions("tiktok", CONNECT_TTL_SECONDS),
  );
  return NextResponse.redirect(start.location);
}
