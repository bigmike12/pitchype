// Where TikTok sends a creator back after its sign-in. Always ends on the
// profile with a short `?tiktok=` word; nothing from the query is used in the
// address. Decisions are in src/lib/connect-tiktok.ts.
//
// A new connection is read once, after the redirect has gone: a failure there
// changes nothing about the connection, and "Update figures" can try again.
// The once-a-day limit applies, so reconnecting isn't a way round it.

import { cookies } from "next/headers";
import { after, NextResponse, type NextRequest } from "next/server";

import { requireRole } from "@/lib/auth";
import { finishConnectTiktok } from "@/lib/connect-tiktok";
import { sendDueEmailsSafely } from "@/lib/send-emails";
import { readAudienceQuietly } from "@/lib/social-actions";
import {
  CONNECT_COOKIES,
  connectCookieOptions,
  connectResultUrl,
} from "@/lib/social-connect";

export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  const cookie = cookieStore.get(CONNECT_COOKIES.tiktok)?.value;
  // One use: cleared before anything can fail, or redirect someone who is no
  // longer signed in.
  cookieStore.set(
    CONNECT_COOKIES.tiktok,
    "",
    connectCookieOptions("tiktok", 0),
  );

  const user = await requireRole("influencer");
  const query = request.nextUrl.searchParams;
  const result = await finishConnectTiktok({
    userId: user.id,
    cookie,
    state: query.get("state"),
    code: query.get("code"),
    error: query.get("error"),
  });

  if (result.ok) {
    after(async () => {
      // A written check can flag or clear, which the creator is emailed about.
      if (await readAudienceQuietly(user.id, "tiktok", {}))
        await sendDueEmailsSafely();
    });
  }

  return NextResponse.redirect(
    connectResultUrl("tiktok", result.ok ? "connected" : result.reason),
  );
}
