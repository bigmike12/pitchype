import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, test } from "node:test";

import {
  adminSummaryEmail,
  runAdminSummary,
  type AdminSummaryDeps,
  type QueueWaiting,
} from "./admin-summary.ts";
import { ResendError, type EmailMessage } from "./resend.ts";

const NOW = new Date("2026-12-24T04:30:00Z");
const SITE = "https://pitchype.test";
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

const ROWS: QueueWaiting[] = [
  { queue: "campaigns", waiting: 2, oldest: hoursAgo(73) },
  { queue: "disputes", waiting: 1, oldest: hoursAgo(5) },
  { queue: "payouts", waiting: 0, oldest: null },
];

const realConsoleError = console.error;
let logged: string[] = [];

beforeEach(() => {
  logged = [];
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };
});

afterEach(() => {
  console.error = realConsoleError;
});

test("the email lists what is waiting, with count, age and link", () => {
  const email = adminSummaryEmail(ROWS, { siteUrl: `${SITE}/`, now: NOW })!;
  assert.equal(email.subject, "Pitchype admin: 3 things waiting");
  assert.ok(
    email.text.includes(
      `Campaigns waiting for review: 2 (oldest 3 days)\n${SITE}/admin/campaigns`,
    ),
  );
  assert.ok(email.text.includes("Open disputes: 1 (oldest 5 hours)"));
  assert.ok(email.html.includes(`href="${SITE}/admin/disputes"`));
  assert.ok(!email.text.includes("Payouts"));
});

test("one thing is one thing", () => {
  const email = adminSummaryEmail([ROWS[1]], { siteUrl: SITE, now: NOW })!;
  assert.equal(email.subject, "Pitchype admin: 1 thing waiting");
});

test("nothing waiting makes no email", () => {
  const empty = ROWS.map((row) => ({ ...row, waiting: 0, oldest: null }));
  assert.equal(adminSummaryEmail(empty, { siteUrl: SITE, now: NOW }), null);
});

test("each queue links to its page", () => {
  const rows = (
    [
      "campaigns",
      "verification",
      "reports",
      "disputes",
      "appeals",
      "payouts",
      "alerts",
    ] as const
  ).map((queue) => ({ queue, waiting: 1, oldest: hoursAgo(30) }));
  const email = adminSummaryEmail(rows, { siteUrl: SITE, now: NOW })!;
  for (const path of [
    "/admin/campaigns",
    "/admin/verification",
    "/admin/reports",
    "/admin/disputes",
    "/admin/standing",
    "/admin/money/payouts",
    "/admin/alerts",
  ]) {
    assert.ok(email.text.includes(`${SITE}${path}\n`), path);
    assert.ok(email.html.includes(`href="${SITE}${path}"`), path);
  }
});

test("ages read in hours then days", () => {
  for (const [hours, words] of [
    [0.5, "under an hour"],
    [1, "1 hour"],
    [23.9, "23 hours"],
    [24, "1 day"],
    [49, "2 days"],
  ] as const) {
    const email = adminSummaryEmail(
      [{ queue: "reports", waiting: 1, oldest: hoursAgo(hours) }],
      { siteUrl: SITE, now: NOW },
    )!;
    assert.ok(email.text.includes(`(oldest ${words})`), `${hours}h: ${words}`);
  }
});

type Script = {
  rows?: QueueWaiting[] | Error;
  sends?: (Error | null)[];
};

function fakes(script: Script = {}) {
  const sent: EmailMessage[] = [];
  let attempts = 0;
  const deps: AdminSummaryDeps = {
    waiting: async () => {
      if (script.rows instanceof Error) throw script.rows;
      return script.rows ?? ROWS;
    },
    admins: async () => [
      { id: "a1", email: "efe@example.com" },
      { id: "a2", email: "tola@example.com" },
    ],
    send: async (message) => {
      sent.push(message);
      const error = script.sends?.[attempts++];
      if (error) throw error;
    },
    siteUrl: SITE,
  };
  return { deps, sent };
}

test("each admin gets one email, keyed by the Lagos day", async () => {
  const { deps, sent } = fakes();
  const result = await runAdminSummary(NOW, deps);
  assert.deepEqual(
    sent.map((m) => [m.to, m.idempotencyKey]),
    [
      ["efe@example.com", "admin-summary:2026-12-24:a1"],
      ["tola@example.com", "admin-summary:2026-12-24:a2"],
    ],
  );
  assert.deepEqual(result, { waiting: 3, sent: 2, failed: 0 });
});

test("the day is Lagos's", async () => {
  const { deps, sent } = fakes();
  await runAdminSummary(new Date("2026-12-24T23:30:00Z"), deps);
  assert.equal(sent[0].idempotencyKey, "admin-summary:2026-12-25:a1");
});

test("nothing waiting sends nothing", async () => {
  const { deps, sent } = fakes({ rows: [] });
  assert.deepEqual(await runAdminSummary(NOW, deps), {
    waiting: 0,
    sent: 0,
    failed: 0,
  });
  assert.equal(sent.length, 0);
});

test("a repeat Resend refuses counts as sent", async () => {
  const refused = new ResendError("key reused", 409);
  const { deps } = fakes({ sends: [refused, refused] });
  assert.deepEqual(await runAdminSummary(NOW, deps), {
    waiting: 3,
    sent: 2,
    failed: 0,
  });
});

test("one failed send doesn't stop the others, and logs no address", async () => {
  const { deps } = fakes({
    sends: [new ResendError("efe@example.com bounced", 500), null],
  });
  assert.deepEqual(await runAdminSummary(NOW, deps), {
    waiting: 3,
    sent: 1,
    failed: 1,
  });
  assert.ok(logged.some((line) => line.includes("admin summary send failed")));
  assert.ok(!logged.join("\n").includes("example.com"));
});

test("counts that can't be read fail the run", async () => {
  const boom = new Error("database down");
  const { deps, sent } = fakes({ rows: boom });
  await assert.rejects(runAdminSummary(NOW, deps), boom);
  assert.equal(sent.length, 0);
});

// Vercel's Hobby plan fires a cron at any time within its scheduled hour, so
// only a later hour puts the summary after the jobs whose failures it reports.
test("the summary is scheduled in a later hour than every other daily job", () => {
  const { crons } = JSON.parse(
    readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"),
  ) as { crons: { path: string; schedule: string }[] };
  const hour = (cron: { schedule: string }) =>
    Number(cron.schedule.split(" ")[1]);
  const summary = crons.find((c) => c.path === "/api/cron/admin-summary")!;
  for (const other of crons.filter((c) => c !== summary)) {
    assert.ok(hour(summary) > hour(other), other.path);
  }
});
