import { runAdminSummary } from "@/lib/admin-summary";
import {
  alertingOnThrow,
  raiseJobAlerts,
  wholeJobFailures,
} from "@/lib/job-alerts";

import { authorised } from "../authorised";

// Emails every admin what is waiting on them, after the other daily jobs have
// run (CLAUDE.md §6.6, "Admin alerts"). Nothing waiting sends nothing, and a
// second run the same day sends no second email. It answers counts only.
//
// Scheduled daily in vercel.json.
export async function GET(request: Request) {
  if (!authorised(request)) {
    return Response.json({ error: "unauthorised" }, { status: 401 });
  }
  const result = await alertingOnThrow("admin-summary", () =>
    runAdminSummary(new Date()),
  );
  await raiseJobAlerts("admin-summary", wholeJobFailures.adminSummary(result));
  return Response.json(result, { status: result.failed > 0 ? 500 : 200 });
}
