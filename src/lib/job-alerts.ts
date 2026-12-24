// Raising an admin alert when a scheduled job fails (design:
// docs/superpowers/specs/2026-12-24-admin-morning-summary-design.md). The cron
// routes call this beside their log lines: one open alert per job and step, so
// a step that fails every night is one row. Raising is best effort and never
// changes a job's answer. No framework imports, so node tests cover it.

import { jobFailedDetail } from "./admin-alerts.ts";
import type { RaiseAlert } from "./payments.ts";

export type CronJob =
  | "expire-engagements"
  | "review-deadlines"
  | "settle-clicks"
  | "money-checks"
  | "identity-checks"
  | "social-reads"
  | "admin-summary";

// Imported lazily because it loads the Supabase clients, which node tests cannot.
const raiseInDatabase: RaiseAlert = async (kind, reference, detail) => {
  const alerts = await import("./db/admin-alerts.ts");
  await alerts.raiseAdminAlert(kind, reference, detail);
};

/** For a job with one result: the job as a whole when something failed, else nothing. */
export const wholeJobFailures = {
  settleClicks: (result: { ok: boolean }) => (result.ok ? [] : [null]),
  identityChecks: (result: { errored: number }) =>
    result.errored > 0 ? [null] : [],
  socialReads: (result: { failed: number }) =>
    result.failed > 0 ? [null] : [],
  adminSummary: (result: { failed: number }) =>
    result.failed > 0 ? [null] : [],
};

/** One alert for each failed step; a null step is the job as a whole. Never throws. */
export async function raiseJobAlerts(
  job: CronJob,
  steps: readonly (string | null)[],
  raise: RaiseAlert = raiseInDatabase,
): Promise<void> {
  for (const step of steps) {
    try {
      await raise(
        "job_failed",
        step === null ? job : `${job}/${step}`,
        jobFailedDetail(job, step),
      );
    } catch (error) {
      console.error(
        "job alert failed",
        job,
        error instanceof Error ? error.name : "NonError",
      );
    }
  }
}

/** Runs a job; if it throws, raises an alert for it and throws the same error on. */
export async function alertingOnThrow<T>(
  job: CronJob,
  run: () => Promise<T>,
  raise: RaiseAlert = raiseInDatabase,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    await raiseJobAlerts(job, [null], raise);
    throw error;
  }
}
