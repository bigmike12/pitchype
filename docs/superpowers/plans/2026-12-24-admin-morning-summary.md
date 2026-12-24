# Admin Morning Summary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Failed daily job steps show on `/admin/alerts`, and every admin gets one email each morning when something is waiting.

**Architecture:** A new admin alert kind, `job_failed`, raised by the cron routes. A service-role-only SQL function counts the admin queues. A new cron route renders those counts into an email and sends it straight through `src/lib/resend.ts`.

**Tech Stack:** Next.js route handlers, Supabase Postgres (pgTAP), Resend, Node's test runner. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-24-admin-morning-summary-design.md`

## Global Constraints

- Work on branch `admin-alerts-waiting` in `.claude/worktrees/admin-alerts-spec`. Do not push.
- No change to money, statuses or what any job does. Raising an alert is best effort and never changes a job's answer.
- Alerts and the email carry no names, amounts, error messages or alert details: job and step names, counts and ages only.
- The summary goes through `src/lib/resend.ts`, not through `notifications`.
- Schedule: `30 4 * * *` (05:30 Lagos).
- Campaigns and verification requests count only after more than 24 hours; every other queue counts at once. Nothing to count means no email.
- `send-emails` raises no alert.
- Files that node tests import use relative `.ts` imports (no `@/`) and load database modules lazily.
- End every commit message with `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`.

## Review Focus

- The job runs twice in a day and the counts have changed: Resend refuses the reused key with 409. That counts as sent, not as a failure (Task 3).
- The database is down, so raising the alert fails while a job is already throwing: the job's own error must still come out (Task 2).
- One step's alert fails to save: the other failed steps still get theirs (Task 2).
- A campaign is `pending_review` with no `submitted_at`: it is counted from `created_at`, not skipped for ever (Task 1).
- A business or creator account must never receive the summary (Task 3, end-to-end check).

---

### Task 1: Alert kind and queue counts in the database

**Files:**
- Create: `supabase/migrations/20261224100000_admin_waiting_summary.sql`
- Create: `supabase/tests/admin_waiting_summary.test.sql`
- Modify: `src/types/database.ts` (by hand: the local database has drifted, so don't run `db:types`)

**Interfaces:**
- Produces: `raise_admin_alert(kind, reference, detail)` accepts `job_failed`.
- Produces: `public.admin_waiting_summary() returns table (queue text, waiting integer, oldest timestamptz)`, always seven rows in this order; `oldest` is null when `waiting` is 0.

| queue | rows counted | age from |
|---|---|---|
| `campaigns` | `campaigns.status = 'pending_review'` and older than 24 hours | `coalesce(submitted_at, created_at)` |
| `verification` | `verification_requests.status = 'pending'`, `submitted_at` set and older than 24 hours | `submitted_at` |
| `reports` | `profile_reports`, `campaign_reports`, `rating_reports` with `resolved_at is null`, added together | `created_at` |
| `disputes` | `disputes.status = 'open'` | `opened_at` |
| `appeals` | `moderation_appeals.status = 'open'` | `created_at` |
| `payouts` | `payouts.status = 'requested'` | `created_at` |
| `alerts` | `admin_alerts.resolved_at is null` | `created_at` |

- [ ] **Step 1: Write the failing test**

Follow the shape of `supabase/tests/admin_alerts.test.sql`. Take fixtures from the existing tests for hires, disputes, payouts, ratings and appeals. Seed: campaigns pending 30 h old, pending 2 h old, pending with null `submitted_at` created 48 h ago, and `open` 40 h old; verification pending 25 h, pending 1 h, and never submitted; one open profile, campaign and rating report plus one resolved campaign report; one open and one decided dispute; one open and one answered appeal; one `requested` and one `paid` payout; one open and one resolved alert.

```sql
set local role service_role;

select results_eq(
  $$ select queue, waiting from public.admin_waiting_summary() $$,
  $$ values ('campaigns', 2), ('verification', 1), ('reports', 3), ('disputes', 1),
            ('appeals', 1), ('payouts', 1), ('alerts', 1) $$,
  'each queue counts only what is waiting');
select is((select oldest from public.admin_waiting_summary() where queue = 'campaigns'),
  now() - interval '48 hours',
  'a campaign with no submitted_at is counted from when it was made');
select is(public.raise_admin_alert('job_failed', 'money-checks/hypes', 'A step failed.'),
  true, 'a failed job step raises an alert');
select is(public.raise_admin_alert('job_failed', 'money-checks/hypes', 'Failed again.'),
  false, 'and only one stays open for it');

set local role authenticated;
set local request.jwt.claims = '{"sub": "<the admin fixture auth id>"}';
select throws_ok($$ select * from public.admin_waiting_summary() $$, '42501', null,
  'not even a signed-in admin can call it');
set local role anon;
select throws_ok($$ select * from public.admin_waiting_summary() $$, '42501', null,
  'nor can a visitor');
```

Also assert, on an empty set of queues (delete or resolve nothing: run it before seeding), that all seven rows come back with `waiting = 0` and `oldest is null`.

- [ ] **Step 2: Run it to make sure it fails**

Use a throwaway instance, not the local database (it has leftover schema): copy `supabase/` into the scratchpad, set `project_id = "pitchype-check"`, move ports 5432x to 5532x, then `supabase start -x studio,edge-runtime,logflare,vector,supavisor,postgres-meta,imgproxy,realtime,mailpit` and `supabase test db`. Use the Homebrew `supabase`, not `npx`.

Expected: FAIL, `function public.admin_waiting_summary() does not exist`.

- [ ] **Step 3: Write the migration**

A header comment saying what it protects (counts only; service role only; the job has no admin session and `service_role` has no read on `disputes`, `payouts` or `rating_reports`). Then:

- `alter table public.admin_alerts drop constraint admin_alerts_kind_check;` and add it back with the four existing kinds and `job_failed`.
- `create or replace function public.raise_admin_alert(...)`, the body from `20261218100000_create_admin_alerts.sql` with `job_failed` in its list.
- `admin_waiting_summary()` per the table above: `language sql stable security definer set search_path = ''`, `revoke all ... from public, anon, authenticated`, `grant execute ... to service_role`.

- [ ] **Step 4: Run the tests**

Copy the migration into the throwaway, `supabase db reset` there, `supabase test db`. Expected: all pass, including `admin_alerts.test.sql`. Keep the instance for Task 3, or `supabase stop --no-backup`.

- [ ] **Step 5: Add the type**

In `src/types/database.ts`, `Functions`, in alphabetical place:

```ts
      admin_waiting_summary: {
        Args: never
        Returns: {
          oldest: string
          queue: string
          waiting: number
        }[]
      }
```

Run: `npm run typecheck`. Expected: no errors.

- [ ] **Step 6: Commit** — `Count the admin queues and allow a failed-job alert`

---

### Task 2: Failed job steps raise alerts

**Files:**
- Modify: `src/lib/admin-alerts.ts`, `src/lib/admin-alerts.test.ts`
- Create: `src/lib/job-alerts.ts`, `src/lib/job-alerts.test.ts`
- Modify: `src/lib/review-deadlines.ts`, `src/lib/money-checks.ts` and their tests
- Modify: `src/app/api/cron/{expire-engagements,review-deadlines,settle-clicks,money-checks,identity-checks,social-reads}/route.ts`

**Interfaces:**
- Consumes: `raiseAdminAlert(kind, reference, detail)` from `src/lib/db/admin-alerts.ts`; the `RaiseAlert` type from `src/lib/payments.ts` (import as a type).
- Produces:
  - `ALERT_KINDS` includes `"job_failed"`.
  - `jobFailedDetail(job: string, step: string | null): string` in `admin-alerts.ts`.
  - In `job-alerts.ts`: `type CronJob = "expire-engagements" | "review-deadlines" | "settle-clicks" | "money-checks" | "identity-checks" | "social-reads" | "admin-summary"`; `raiseJobAlerts(job: CronJob, steps: readonly (string | null)[], raise?: RaiseAlert): Promise<void>` (null is the whole job; never throws); `alertingOnThrow<T>(job: CronJob, run: () => Promise<T>, raise?: RaiseAlert): Promise<T>`.
  - `reviewDeadlinesFailedSteps(result: ReviewDeadlinesResult): string[]` and `moneyChecksFailedSteps(result: MoneyChecksResult): string[]`.

Words for the new kind: title `A daily job step failed`; help `A scheduled job couldn’t finish a step. It runs again tomorrow. Check the server logs for the job named here, and mark this dealt with once it’s fixed: a later failure raises a new alert.`; href `/admin`; link label `Overview`.

- [ ] **Step 1: Write the failing tests**

`job-alerts.test.ts`, with a fake `raise` that records its calls:

```ts
test("each failed step is one alert, named by job and step", async () => {
  await raiseJobAlerts("money-checks", ["payouts", "hypes"], raise);
  assert.deepEqual(calls, [
    ["job_failed", "money-checks/payouts", "The money-checks job couldn’t finish this step: payouts."],
    ["job_failed", "money-checks/hypes", "The money-checks job couldn’t finish this step: hypes."],
  ]);
});

test("a whole job that failed is named by itself", async () => {
  await raiseJobAlerts("social-reads", [null], raise);
  assert.deepEqual(calls, [["job_failed", "social-reads", "The social-reads job stopped before it finished."]]);
});

test("no failed steps raise nothing", ...); // raiseJobAlerts("settle-clicks", [], raise) -> calls is []

test("one alert that can't be saved doesn't stop the next", ...);
// raise throws on the first call only; the call resolves and the second step was still attempted

test("a job that throws raises an alert and still throws its own error", async () => {
  const boom = new Error("boom");
  await assert.rejects(alertingOnThrow("identity-checks", async () => { throw boom; }, raise), boom);
  assert.equal(calls[0][1], "identity-checks");
});

test("the job's error survives a failing alert", ...); // raise throws; assert.rejects(..., boom)

test("a job that succeeds passes its answer through", ...); // returns 7, calls is []
```

In `admin-alerts.test.ts` the existing "every kind has words" test covers the new kind; change its `href` check to `words.href === "/admin" || words.href.startsWith("/admin/")`.

In `review-deadlines.test.ts`, with a `HEALTHY: ReviewDeadlinesResult` (every count 0, `checkpointNotices`, `draftDeadlines` and `mediaRetention` with `failed: 0`):

```ts
test("a healthy run names no failed step", () => {
  assert.deepEqual(reviewDeadlinesFailedSteps(HEALTHY), []);
});

test("every failed step is named once, in the order they run", () => {
  assert.deepEqual(
    reviewDeadlinesFailedSteps({
      ...HEALTHY,
      released: null, releaseFailed: null, reminded: null, checkpointNotices: null,
      rateRequestsLapsed: null, rehireOffersLapsed: null, draftDeadlines: null,
      ratingReveals: null, campaignsCompleted: null, notificationsPruned: null,
      mediaRetention: null, orphans: null, campaignOrphans: null,
    }),
    ["releases", "reminders", "checkpoint-notices", "rate-requests", "rehire-offers",
     "drafts", "rating-reveals", "campaign-completion", "notification-pruning",
     "media-retention", "proof-cleanup", "campaign-cleanup"],
  );
});

test("a step that ran but couldn't finish everything is failed too", () => {
  assert.deepEqual(
    reviewDeadlinesFailedSteps({ ...HEALTHY, releaseFailed: 2, proofObjectsFailed: 1, campaignObjectsFailed: 1 }),
    ["releases", "proof-cleanup", "campaign-cleanup"],
  );
});
```

In `money-checks.test.ts`: healthy result gives `[]`; `payoutsLookupError: true` or `payoutsErrored: 1` gives `["payouts"]`; `hypesError` and `reconciliationError` together give `["hypes", "reconciliation"]`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `npm test`. Expected: FAIL (missing module and exports).

- [ ] **Step 3: Implement**

Add the kind, words and `jobFailedDetail`. Write `job-alerts.ts`: reference is `job` or `` `${job}/${step}` ``; the default `raise` imports `./db/admin-alerts.ts` lazily; each raise has its own `try`, logging `console.error("job alert failed", job, error.name)`. `alertingOnThrow` raises `[null]` and rethrows.

Add the two failed-steps functions and make each file's existing `cronStatus` return `failedSteps(result).length > 0 ? 500 : 200`, so the status and the alerts can't disagree. The existing `cronStatus` tests must pass unchanged.

- [ ] **Step 4: Wire the six routes**

Each wraps its runner in `alertingOnThrow(job, ...)`, then calls `raiseJobAlerts(job, steps)`:

| route | `steps` |
|---|---|
| `expire-engagements` | none (throw only; no `raiseJobAlerts` call) |
| `review-deadlines` | `reviewDeadlinesFailedSteps(result)` |
| `money-checks` | `moneyChecksFailedSteps(result)` |
| `settle-clicks` | `result.ok ? [] : [null]` |
| `identity-checks` | `[null]` when the status is 500 |
| `social-reads` | `[null]` when `result.failed > 0` |

Status codes, response bodies, log lines and `reportServerError` calls stay as they are.

- [ ] **Step 5: Verify** — `npm test && npm run typecheck && npm run lint`. Expected: all pass.

- [ ] **Step 6: Commit** — `Raise an admin alert when a daily job step fails`

---

### Task 3: The morning email

**Files:**
- Create: `src/lib/admin-summary.ts`, `src/lib/admin-summary.test.ts`, `src/lib/db/admin-summary.ts`, `src/app/api/cron/admin-summary/route.ts`
- Modify: `vercel.json`, `CLAUDE.md`, `docs/TODO.md`

**Interfaces:**
- Consumes: `admin_waiting_summary()` (Task 1); `alertingOnThrow`, `raiseJobAlerts` (Task 2); `sendEmail`, `EmailMessage`, `ResendError` from `resend.ts`; `lagosDateStamp` from `ledger-filter.ts`; `SITE_URL` from `site.ts`.
- Produces, in `admin-summary.ts`:

```ts
export type AdminQueue = "campaigns" | "verification" | "reports" | "disputes" | "appeals" | "payouts" | "alerts";
export type QueueWaiting = { queue: AdminQueue; waiting: number; oldest: Date | null };
export function adminSummaryEmail(
  rows: readonly QueueWaiting[],
  options: { siteUrl: string; now: Date },
): { subject: string; html: string; text: string } | null;
export type AdminSummaryDeps = {
  waiting: () => Promise<QueueWaiting[]>;
  admins: () => Promise<{ id: string; email: string }[]>;
  send: (message: EmailMessage) => Promise<void>;
  siteUrl: string;
};
export type AdminSummaryResult = { waiting: number; sent: number; failed: number };
export function runAdminSummary(now: Date, deps?: AdminSummaryDeps): Promise<AdminSummaryResult>;
```

- In `db/admin-summary.ts` (service-role client, throws with `error.code`): `getAdminWaiting(): Promise<QueueWaiting[]>`; `listAdminRecipients(): Promise<{ id: string; email: string }[]>` (`users` where `role = 'admin'`).

| queue | label | link |
|---|---|---|
| campaigns | Campaigns waiting for review | `/admin/campaigns` |
| verification | Verification requests waiting | `/admin/verification` |
| reports | Open reports | `/admin/reports` |
| disputes | Open disputes | `/admin/disputes` |
| appeals | Account appeals waiting | `/admin/standing` |
| payouts | Payouts to approve | `/admin/money/payouts` |
| alerts | Unresolved alerts | `/admin/alerts` |

Subject: `Pitchype admin: 1 thing waiting` / `Pitchype admin: 3 things waiting` (the sum of counts). Each queue with something is `Label: 2 (oldest 3 days)` followed by its link. Ages: `under an hour`, `N hour(s)` below 24 hours, then `N day(s)`, rounded down. The HTML is its own few lines of plain markup in this file; `renderEmail` is for members and takes one button.

- [ ] **Step 1: Write the failing tests**

```ts
const NOW = new Date("2026-12-24T04:30:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const ROWS: QueueWaiting[] = [
  { queue: "campaigns", waiting: 2, oldest: hoursAgo(73) },
  { queue: "disputes", waiting: 1, oldest: hoursAgo(5) },
  { queue: "payouts", waiting: 0, oldest: null },
];

test("the email lists what is waiting, with count, age and link", () => {
  const email = adminSummaryEmail(ROWS, { siteUrl: "https://pitchype.test/", now: NOW })!;
  assert.equal(email.subject, "Pitchype admin: 3 things waiting");
  assert.ok(email.text.includes("Campaigns waiting for review: 2 (oldest 3 days)\nhttps://pitchype.test/admin/campaigns"));
  assert.ok(email.text.includes("Open disputes: 1 (oldest 5 hours)"));
  assert.ok(email.html.includes('href="https://pitchype.test/admin/disputes"'));
  assert.ok(!email.text.includes("Payouts"));
});

test("nothing waiting makes no email", ...); // every row waiting: 0 -> null
test("each queue links to its page", ...); // all seven waiting 1; the seven links above
test("ages read in hours then days", ...); // 0.5h "under an hour", 1h "1 hour", 24h "1 day", 49h "2 days"
```

For `runAdminSummary`, with fake deps (two admins, ids `a1` and `a2`):

```ts
test("each admin gets one email, keyed by the Lagos day", ...);
// keys: "admin-summary:2026-12-24:a1", "admin-summary:2026-12-24:a2"; result { waiting: 3, sent: 2, failed: 0 }
test("the day is Lagos's", ...); // now 2026-12-24T23:30:00Z -> key holds 2026-12-25
test("nothing waiting sends nothing", ...); // { waiting: 0, sent: 0, failed: 0 }, send never called
test("a repeat Resend refuses counts as sent", ...); // send throws new ResendError("x", 409) -> failed 0, sent 2
test("one failed send doesn't stop the others", ...); // first throws ResendError("x", 500) -> { sent: 1, failed: 1 }
test("counts that can't be read fail the run", ...); // waiting() rejects -> assert.rejects
```

- [ ] **Step 2: Run them to make sure they fail** — `npm test`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement `admin-summary.ts` and `db/admin-summary.ts`**

Real deps are imported lazily, as in `money-checks.ts`. A failed send logs `console.error("admin summary send failed", error.name, status)`, never the address or message.

- [ ] **Step 4: Run** — `npm test`. Expected: PASS.

- [ ] **Step 5: Route and schedule**

The route has the shared `authorised` check (401), then `alertingOnThrow("admin-summary", () => runAdminSummary(new Date()))`, `raiseJobAlerts("admin-summary", result.failed > 0 ? [null] : [])`, and answers the result with status 500 when `failed > 0`, else 200. Add `{ "path": "/api/cron/admin-summary", "schedule": "30 4 * * *" }` last in `vercel.json`.

- [ ] **Step 6: Check it end to end against the throwaway database**

There must be no `.env.local` in the worktree (it may hold live keys). Start `npx next dev -p 3100` with `NEXT_PUBLIC_SUPABASE_URL`, the publishable key and `SUPABASE_SECRET_KEY` of the throwaway, `CRON_SECRET=local-check`, `RESEND_API_KEY=` and `FROM_EMAIL=`. Seed one admin, one business and one open alert. Then:

`curl -i -H "Authorization: Bearer local-check" http://localhost:3100/api/cron/admin-summary`

Expected: status 500 and `{"waiting":1,"sent":0,"failed":1}` (one attempt, so only the admin was a recipient); `admin_alerts` now has a `job_failed` row with reference `admin-summary`. Without the header: 401. Stop the server and the throwaway (`supabase stop --no-backup`). No real email is sent, so delivery stays unverified until the first production morning; say so.

- [ ] **Step 7: Docs**

- `CLAUDE.md` §4: add `admin-summary` to the cron list. §6.6 "Admin alerts": five kinds, `job_failed` (which jobs raise it, first failure, one open per step) and the morning email; remove "There is no email to admins yet". §8: the summary goes straight through `resend.ts`, a second exception beside the fan receipt.
- `docs/TODO.md`: tick "Admin alerts: no email to admins yet", and add two open items: a job that never starts goes unnoticed (needs an outside uptime monitor); confirm the first real summary arrives, and that migration `20261224100000` is pushed before the code deploys.

- [ ] **Step 8: Verify** — `npm test && npm run typecheck && npm run lint`. Expected: all pass.

- [ ] **Step 9: Commit** — `Email admins a morning summary of waiting work`
