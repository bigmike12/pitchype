// Sends a signed-in creator to Instagram's sign-in, keeping the `state` in a
// short-lived cookie for the way back (../callback; Instagram uses no PKCE).
// Decisions are in src/lib/connect-instagram.ts.

import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";

import { startConnectInstagram } from "@/lib/connect-instagram";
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
    start = await startConnectInstagram();
  } catch (error) {
    // Not an error: the redirect for someone who isn't a signed-in creator.
    unstable_rethrow(error);
    // Most likely Instagram's keys aren't set in this environment.
    console.error(
      "instagram connect failed: start",
      error instanceof Error ? error.name : "NonError",
    );
    return NextResponse.redirect(connectResultUrl("instagram", "failed"));
  }

  if (!start.ok) {
    return NextResponse.redirect(connectResultUrl("instagram", start.reason));
  }

  cookieStore.set(
    CONNECT_COOKIES.instagram,
    start.cookie,
    connectCookieOptions("instagram", CONNECT_TTL_SECONDS),
  );
  return NextResponse.redirect(start.location);
}
