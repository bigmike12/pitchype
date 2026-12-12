// Sends a signed-in creator to Google's sign-in for YouTube, keeping the
// `state` and PKCE verifier in a short-lived cookie for the way back
// (../callback). Decisions are in src/lib/connect-youtube.ts.

import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";

import { startConnectYoutube } from "@/lib/connect-youtube";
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
    start = await startConnectYoutube();
  } catch (error) {
    // Not an error: the redirect for someone who isn't a signed-in creator.
    unstable_rethrow(error);
    // Most likely Google's keys aren't set in this environment.
    console.error(
      "youtube connect failed: start",
      error instanceof Error ? error.name : "NonError",
    );
    return NextResponse.redirect(connectResultUrl("youtube", "failed"));
  }

  if (!start.ok) {
    return NextResponse.redirect(connectResultUrl("youtube", start.reason));
  }

  cookieStore.set(
    CONNECT_COOKIES.youtube,
    start.cookie,
    connectCookieOptions("youtube", CONNECT_TTL_SECONDS),
  );
  return NextResponse.redirect(start.location);
}
