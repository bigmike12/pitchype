import { expireIdleConnections } from "@/lib/db/social";
import { sendDueEmailsSafely } from "@/lib/send-emails";
import { runSocialReads } from "@/lib/social-posts";

import { authorised } from "../authorised";

// First ends the connections that have sat unused until their tokens could no
// longer be refreshed (`expireIdleConnections`), so they stop being read and
// their tokens are gone. Then, daily post figures: for each running hire of a creator with a connected
// TikTok, YouTube or Instagram account, reads the figures of the posts they
// submitted on that platform. Safe to call twice (a reading is appended and the
// latest counts) and does nothing where a platform isn't set up (see
// src/lib/social-posts.ts). The answer counts hires per platform and says
// whether YouTube's daily quota or Instagram's rate limit ran out
// (`youtubeQuotaStopped`, `instagramQuotaStopped`, which are not failures: each
// stops that platform for the run and nothing else). The status is 500 when
// any hire failed or couldn't be read, so the scheduler's log shows it. Vercel
// Cron calls it (vercel.json) with `Authorization: Bearer $CRON_SECRET`; any
// other scheduler can do the same.

export async function GET(request: Request) {
  if (!authorised(request)) {
    return Response.json({ error: "unauthorised" }, { status: 401 });
  }
  const expired = await expireIdleConnections();
  const result = await runSocialReads(new Date());
  await sendDueEmailsSafely();
  return Response.json(
    { ...result, expired },
    { status: result.failed > 0 ? 500 : 200 },
  );
}
