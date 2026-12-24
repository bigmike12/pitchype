// The admins' morning summary (design:
// docs/superpowers/specs/2026-12-24-admin-morning-summary-design.md): one
// email a day to every admin, only when something is waiting on them, with
// counts, ages and links, never a name or an amount. It goes straight through
// resend.ts, not through `notifications`. No framework imports, so node tests
// cover it; the database and the email come in through `deps`.

import { lagosDateStamp } from "./ledger-filter.ts";
import { ResendError, sendEmail, type EmailMessage } from "./resend.ts";
import { SITE_URL } from "./site.ts";

export type AdminQueue =
  | "campaigns"
  | "verification"
  | "reports"
  | "disputes"
  | "appeals"
  | "payouts"
  | "alerts";

export type QueueWaiting = {
  queue: AdminQueue;
  waiting: number;
  /** When the longest-waiting one started waiting; null when there is none. */
  oldest: Date | null;
};

const QUEUES: Record<AdminQueue, { label: string; path: string }> = {
  campaigns: {
    label: "Campaigns waiting for review",
    path: "/admin/campaigns",
  },
  verification: {
    label: "Verification requests waiting",
    path: "/admin/verification",
  },
  reports: { label: "Open reports", path: "/admin/reports" },
  disputes: { label: "Open disputes", path: "/admin/disputes" },
  appeals: { label: "Account appeals waiting", path: "/admin/standing" },
  payouts: { label: "Payouts to approve", path: "/admin/money/payouts" },
  alerts: { label: "Unresolved alerts", path: "/admin/alerts" },
};

function ageWords(oldest: Date, now: Date): string {
  const hours = Math.floor((now.getTime() - oldest.getTime()) / 3_600_000);
  if (hours < 1) return "under an hour";
  if (hours < 24) return hours === 1 ? "1 hour" : `${hours} hours`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day" : `${days} days`;
}

/** The email, or null when nothing is waiting. */
export function adminSummaryEmail(
  rows: readonly QueueWaiting[],
  options: { siteUrl: string; now: Date },
): { subject: string; html: string; text: string } | null {
  const waiting = rows.filter((row) => row.waiting > 0);
  if (waiting.length === 0) return null;

  const base = options.siteUrl.replace(/\/+$/, "");
  const total = waiting.reduce((sum, row) => sum + row.waiting, 0);
  const subject = `Pitchype admin: ${total} ${total === 1 ? "thing" : "things"} waiting`;
  const lines = waiting.map((row) => {
    const { label, path } = QUEUES[row.queue];
    const age = row.oldest
      ? ` (oldest ${ageWords(row.oldest, options.now)})`
      : "";
    return { words: `${label}: ${row.waiting}${age}`, link: `${base}${path}` };
  });

  // Every word here is our own and every number is a count: nothing to escape.
  const text = [
    subject,
    "",
    ...lines.flatMap((line) => [line.words, line.link, ""]),
  ].join("\n");
  const items = lines
    .map((line) => `<li><a href="${line.link}">${line.words}</a></li>`)
    .join("\n");
  const html = `<!doctype html>
<html lang="en">
<body style="font-family: sans-serif; font-size: 16px; line-height: 26px;">
<p>${subject}</p>
<ul>
${items}
</ul>
</body>
</html>
`;
  return { subject, html, text };
}

export type AdminSummaryDeps = {
  waiting: () => Promise<QueueWaiting[]>;
  admins: () => Promise<{ id: string; email: string }[]>;
  send: (message: EmailMessage) => Promise<void>;
  siteUrl: string;
};

export type AdminSummaryResult = {
  /** Things waiting, across every queue. */
  waiting: number;
  sent: number;
  failed: number;
};

// Imported lazily because it loads the Supabase clients, which node tests cannot.
async function realDeps(): Promise<AdminSummaryDeps> {
  const db = await import("./db/admin-summary.ts");
  return {
    waiting: db.getAdminWaiting,
    admins: db.listAdminRecipients,
    send: sendEmail,
    siteUrl: SITE_URL,
  };
}

/**
 * Sends today's summary to every admin. Throws when the counts or the admins
 * can't be read; one failed send is counted and the others still go.
 */
export async function runAdminSummary(
  now: Date,
  deps?: AdminSummaryDeps,
): Promise<AdminSummaryResult> {
  const d = deps ?? (await realDeps());
  const rows = await d.waiting();
  const result: AdminSummaryResult = {
    waiting: rows.reduce((sum, row) => sum + row.waiting, 0),
    sent: 0,
    failed: 0,
  };
  const email = adminSummaryEmail(rows, { siteUrl: d.siteUrl, now });
  if (!email) return result;

  const day = lagosDateStamp(now);
  for (const admin of await d.admins()) {
    try {
      await d.send({
        to: admin.email,
        ...email,
        idempotencyKey: `admin-summary:${day}:${admin.id}`,
      });
      result.sent += 1;
    } catch (error) {
      // Resend refuses a key it has already seen with different words: a
      // second run the same day, after today's email went.
      if (error instanceof ResendError && error.status === 409) {
        result.sent += 1;
        continue;
      }
      result.failed += 1;
      console.error(
        "admin summary send failed",
        error instanceof Error ? error.name : "NonError",
        error instanceof ResendError ? error.status : "",
      );
    }
  }
  return result;
}
