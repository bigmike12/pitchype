import { alertingOnThrow, raiseJobAlerts } from "@/lib/job-alerts";
import {
  cronStatus,
  reviewDeadlinesFailedSteps,
  runReviewDeadlines,
} from "@/lib/review-deadlines";
import { sendDueEmailsSafely } from "@/lib/send-emails";

import { authorised } from "../authorised";

// Daily review deadlines: auto-releases work the business didn't review within
// 7 days, sends the 3-day and 1-day reminders, the checkpoint notices and the
// hire rating reveal notices, the approval (and reminder) of post drafts the
// business didn't answer in 3 days, and clears proof uploads and campaign files
// never attached. Safe to call twice or late (see
// src/lib/review-deadlines.ts). The status is 500 when any step failed so the
// scheduler's log shows it. Vercel Cron calls it (vercel.json) with
// `Authorization: Bearer $CRON_SECRET`; any other scheduler can do the same.

export async function GET(request: Request) {
  if (!authorised(request)) {
    return Response.json({ error: "unauthorised" }, { status: 401 });
  }
  const result = await alertingOnThrow("review-deadlines", () =>
    runReviewDeadlines(),
  );
  await raiseJobAlerts("review-deadlines", reviewDeadlinesFailedSteps(result));
  await sendDueEmailsSafely();
  return Response.json(result, { status: cronStatus(result) });
}
