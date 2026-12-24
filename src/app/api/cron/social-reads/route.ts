import {
  alertingOnThrow,
  raiseJobAlerts,
  wholeJobFailures,
} from "@/lib/job-alerts";
import { sendDueEmailsSafely } from "@/lib/send-emails";
import { runSocialReads } from "@/lib/social-posts";

import { authorised } from "../authorised";

// Daily post figures: for each running hire of a creator with a connected
// TikTok account, reads the views, likes, comments and shares of the posts
// they submitted. Safe to call twice (a reading is appended and the latest
// counts) and does nothing where TikTok isn't set up (see
// src/lib/social-posts.ts). The status is 500 when any hire failed or couldn't
// be read, so the scheduler's log shows it. Vercel Cron calls it (vercel.json) with
// `Authorization: Bearer $CRON_SECRET`; any other scheduler can do the same.

export async function GET(request: Request) {
  if (!authorised(request)) {
    return Response.json({ error: "unauthorised" }, { status: 401 });
  }
  const result = await alertingOnThrow("social-reads", () =>
    runSocialReads(new Date()),
  );
  await raiseJobAlerts("social-reads", wholeJobFailures.socialReads(result));
  await sendDueEmailsSafely();
  return Response.json(result, { status: result.failed > 0 ? 500 : 200 });
}
