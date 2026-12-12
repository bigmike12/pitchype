// Where Google sends a creator back after its sign-in. Always ends on the
// profile with a short `?youtube=` word; nothing from the query is used in the
// address. Decisions are in src/lib/connect-youtube.ts.

import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";

import { requireRole } from "@/lib/auth";
import { finishConnectYoutube } from "@/lib/connect-youtube";
import {
  CONNECT_COOKIES,
  connectCookieOptions,
  connectResultUrl,
} from "@/lib/social-connect";

export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  const cookie = cookieStore.get(CONNECT_COOKIES.youtube)?.value;
  // One use: cleared before anything can fail, or redirect someone who is no
  // longer signed in.
  cookieStore.set(
    CONNECT_COOKIES.youtube,
    "",
    connectCookieOptions("youtube", 0),
  );

  const user = await requireRole("influencer");
  const query = request.nextUrl.searchParams;
  const result = await finishConnectYoutube({
    userId: user.id,
    cookie,
    state: query.get("state"),
    code: query.get("code"),
    error: query.get("error"),
  });

  return NextResponse.redirect(
    connectResultUrl("youtube", result.ok ? "connected" : result.reason),
  );
}
