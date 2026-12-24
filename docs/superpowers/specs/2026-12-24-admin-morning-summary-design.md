# Admin morning summary

2026-12-24. Status: approved by the owner on 2026-12-24, with account appeals added to the summary.

## Why

Admins learn about waiting work only by opening the admin pages (the sidebar badges). A failed daily job step is a log line. A campaign waiting for review, or a job that fails every night, can sit unnoticed for days.

**Goal:** either one is noticed within a day, without anyone having to check.

## Goals

1. A failed step in a daily job shows on `/admin/alerts`.
2. Every admin gets one email each morning, only when something needs them.

## Not in this change

- A bell or live notifications for admins.
- An instant email when something happens.
- Noticing a job that never starts. That needs an outside uptime monitor.
- The notification email job (`send-emails`): it retries by itself, and when email is down the summary can't arrive either.
- Identity reviews and new feedback in the summary.
- Any change to money, statuses or what the jobs do.

## Approaches

| | How | Trade-off |
|---|---|---|
| **A. A separate morning job (picked)** | A new scheduled job runs after the others and emails the summary | One more route to keep, but it reports every job's failures from the same morning |
| B. Send from the review-deadlines job | No new route | That job runs before money checks and social reads, so their failures arrive a day late |
| C. Reuse the notification email queue | Free retries | The queue is built for one event to one person, and admins have no bell; needs a migration and a special list email |

## Design

### Failed job steps

- A new admin alert kind, `job_failed`. The reference is the job and step (for example `review-deadlines/releases`, or just `social-reads` where a job has one result). The detail names the step and nothing else: no error message, no personal or money details.
- Raised by the cron routes for `expire-engagements`, `review-deadlines`, `settle-clicks`, `money-checks`, `identity-checks`, `social-reads` and the new summary job, both when a step reports a failure and when the whole job throws.
- It is raised on the first failure. Waiting for a second would cost a day.
- One open alert per step (the existing rule), so a step failing every night is one row. It stays open until an admin resolves it, even if the next run succeeds; a later failure then raises a new one.
- Raising is best effort and never changes a job's answer. Today's log lines and error reports stay.

### The morning email

- New route `/api/cron/admin-summary`, scheduled at 05:00 UTC (06:00 Lagos), an hour after the last daily job. Changed from 04:30 while building: Vercel's Hobby plan fires a cron anywhere within its hour, so 04:30 could run before the 04:00 job.
- Recipients: every account with the `admin` role.
- Contents, counts and the age of the oldest, each with a link to its page:

| Queue | Counted when |
|---|---|
| Campaigns waiting for review | waiting more than 24 hours |
| Verification requests | waiting more than 24 hours |
| Profile, campaign and rating reports | open |
| Disputes | open |
| Account appeals | waiting for a decision |
| Payouts to approve | requested |
| Alerts | unresolved |

- Nothing to count: no email.
- Counts only. No names, amounts or alert details.
- Sent straight through `src/lib/resend.ts`, like the fan receipt, not through `notifications`. This is a second exception to CLAUDE.md §8 and is written there.
- One email per admin per Lagos day (idempotency key from the date and the admin's id). Resend refuses a repeat of a key with different words, so that refusal counts as already sent.
- One admin's failed send doesn't stop the others. Any other failure makes the job answer 500 and raises `job_failed`.

### Data

One migration:

- widen the alert kinds (the table's check and `raise_admin_alert()`);
- add a read-only function, callable by the service role only, that returns each queue's count and oldest time. The job has no admin session, so it can't use the admin pages' queries.

## Tests

- Database: the new kind, the one-open-alert rule for it, the counts and the 24-hour line, and that no signed-in or anonymous role can call the function.
- Code: which job results raise which alerts, the email's words, no email when all counts are zero, a second run on the same day, one failed send among several.

## Left to the builder

File and function names, the email's wording, where each `job_failed` alert links, and the migration's number.
