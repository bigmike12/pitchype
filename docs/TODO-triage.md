# TODO triage (2026-12-15)

A reading of `docs/TODO.md` (about 290 open items) sorted by when each has to happen. It adds no new work and changes no item; `TODO.md` stays the list. Items are named by section number and a few words, because line numbers drift. Section numbering in `TODO.md` has duplicates (two "14", two "19", no "21"); fixing that is itself a small cleanup.

Three buckets:

- **Launch-blocking:** real people or real money cannot go on the live site until it is done.
- **Soon:** needed before a feature is switched on, or a risk that grows with use.
- **Later:** polish, ideas and small gaps. Nothing breaks if they wait.

Items marked **You** need a dashboard, a decision or a lawyer. The rest are code.

---

## 1. Launch-blocking

### 1a. Live environment (updated 2026-12-15 from the owner)

Done: Vercel project and production env vars, `pitchype.com` and `pitchype.me` live and onboarding creators, an admin account exists. Not doing yet, by choice: Supabase Pro (lean startup; backups and point-in-time recovery stay off, so say so plainly before a bad migration and take a manual `pg_dump` first).

Still open:

- Hosted migrations: only the social-connect ones are unpushed (`20261211100000` to `20261214200000`). Dry run, then push **before** the matching code deploys. Ask first.
- Confirm on the live site what the old list assumed: a real sign-up end to end, a real test email, the `pg_cron` email job exists, the Paystack webhook URL and transfer settings are live. The owner said Vercel and env vars are set; these four were not mentioned, so they are unconfirmed rather than known-open.
- Roll the Paystack test key that was shared in chat (§12).

### 1b. Money safety (Sev-1 class, code)

- §12: a correction/reversal tool with a required reason (including "reversal after paid"); durable admin alerts for `needs_review` and currency-mismatch payments (today only a `console.error`); a real webhook run on a deployed preview with test keys; confirm what Paystack's `fees` field contains (VAT inclusive or not).
- §12: money-checks job runs only daily, so a failed payout poll can sit for a day. Consider more often.
- §12: `settle_money` counts a missing funding payment as no Paystack charge; `reject_payout` does not record who rejected; the stranded-payment edge at the instant of `pay_by`. Read each once and decide; these are small but they are money.
- §20: `scripts/money-race.mjs` scenario 11 still expects the old `mismatch` outcome (the code is right, the script is stale) and `supabase/tests/clicks.test.sql` tests 35–36 fail at some times of day. Both erode trust in the safety net, so fix them first.
- Phase 0 (assessment): run `scripts/money-race.mjs` in CI; add the `currency` column (default `NGN`) to money tables as its own plan with money-path tests.

### 1c. Legal and compliance (all **You**)

- §3 and §12: legal structure for holding escrow funds in Nigeria (CLAUDE.md §6 compliance flag); send `docs/legal/` to counsel (terms, privacy, retention); the same question to Paystack for Hypes and the rate card (§20).
- §12 and §14: retention periods for payment, ledger and payout records and for identity data (only if identity is switched on).
- §6: banned campaign categories are decided (gambling and porn, owner 2026-12-15). Still to do: write them into `/terms` and the campaign brief checks, with counsel's wording. Not yet checked what the terms say today.
- §16: counsel reads the cookie wording.

### 1d. Connected accounts (PR #57 must not merge before these)

- App reviews: TikTok (§18), Meta app setup, App Review and Business Verification (§18), Google OAuth verification (§18).
- Real-account runs of every "confirm" item in §18 for TikTok, YouTube and Instagram (error codes, `fileDetails`, `views` on Reels, `/me/media` paging, `permissions` on token exchange, personal-account refusal).
- §19 platform compliance: ask Google whether a business may see API-read YouTube figures for a hire; ask Meta and TikTok whether eligibility reading platform-derived counts is acceptable and whether the creator consent switch satisfies their sharing rules; restore the Connected accounts text on `/privacy` and `/terms` with a Limited Use statement and deletion instructions (counsel).
- Tell creators who connected before 2026-12-14 about the sharing switch (not built; a notice or an email).
- Look at the new screens at 390px: Platforms tab with three stacked cards, results with "Not shared" and "at least".

---

## 2. Soon

### 2a. Before a feature goes live

- **Hypes and `pitchype.me`:** confirm Paystack's dispute events in test mode; decide how a chargeback fee is booked; confirm the partial-chargeback rule; decide fan email retention; manual test-card Hype in a real browser; set up the `pitchype.me` domain and `HUB_HOST`. Do not switch Hypes on for real money before Paystack answers the category question.
- **Identity (off for the MVP):** the whole §14 Dojah list. Only when the switch is to be turned on: fund the wallet, sandbox end to end, tell existing users, retention schedule, legal review.
- **Rate card:** nothing separate; it rides on the Paystack category question.

### 2b. Risks that grow with use

- §12 and §15: money-checks and review-deadline jobs have no durable alert when a hire keeps failing (auto-release failures are visible only in the database).
- §7: admins are not alerted to campaigns waiting for review or new reports; they have to look. This becomes a real delay once there is traffic.
- §10: business home does not show applications waiting for a decision.
- §18: the `social-reads` job has no time budget; with many hires it can overrun.
- §19 (ratings): `report_rating` has no limit after a dismissal; `countAdminAttention` reads whole lists to count them. Also §12 admin overview and money pages count by reading whole queues.
- §12: paging done in the app for lists the data layer returns whole.
- §11: notifications are never pruned; `cron.job_run_details` needs periodic pruning.

### 2c. Ownership and platform decisions (owner)

- Business ownership model before any catalog, affiliate or integration table (my recommendation: a lightweight `organisations` table with one member; see `docs/ENGINEERING_ASSESSMENT.md` §9). Then a design doc.
- §18 open owner decision: should an admin's bio-code approval be able to move a connected verification? Largely answered by the 2026-12-13 rule ("an admin's approval never takes that badge"); tick or reword the item.
- Write down why `cray-payments` was left unmerged.

### 2d. Small known bugs worth fixing in one sweep

- §12: pay page fees come from TypeScript constants, not `fee_config`; ledger CSV pages by offset while ordering newest first (rows can shift); a lapsed hire's total row still says "You pay"; loose comma parsing in payout amount and the admin amount parser; two admins settling at once both see "Settled".
- §20: early-release block reason length mismatch (form 3–500, table 2–200) gives an admin an error page; `approve_payout()` ignores creator debt; Hype return page thanks a fan after `needs_review`; a malformed hub address is a 500, not a 404.
- §18 and Instagram: follower count not shared shows no line on the card; a per-Reel code 10 reads as "reconnect"; a per-user rate limit stops Instagram for everyone in a run.

---

## 3. Later

- §4 quality: `format:check` fails on old files; update the Supabase CLI; delete merged branches. (`npm run lint` also walks `.claude/worktrees`; exclude it.)
- §5, §13, §9, §8, §14 SEO: directory ranking, portfolio extras, image moderation, Lighthouse runs, landing-page screenshots, dark mode, design-doc updates, sidebar collapse.
- §19 ratings: dismiss on the rate offer, collapsing star-only ratings, reference ids in moderation events, admin screen for a hire's ratings, paging "Recently hidden".
- §18: recheck queue polish, Safari/iPhone checks, small cleanups in the YouTube and Instagram builds, ideas such as a business seeing connected figures on its hire page.
- §20: rate card and Hub ideas left out, sidebar count of waiting requests, accent colour review at 390px.
- §22: tracked link on fixed-price hires, UGC and clipping campaigns (research only).
- Account deletion itself (profile, user, auth); drop `campaigns.views_fit_only` once hosted databases have no live campaign carrying it; log YouTube quota units.

---

## 4. Suggested order

1. ~~Fix the two stale safety nets and put the race script in CI.~~ Done 2026-12-15: scenario 11 rewritten, `clicks.test.sql` dates pinned, `money-race` CI job added (unseen on GitHub; keep it non-required until it has passed on a few PRs).
2. The money-correction tool, durable admin alerts and the real webhook run on a preview. These are the largest launch blockers that are code.
3. Owner track in parallel: legal and Paystack questions, hosted migration dry run, app reviews, Vercel and Resend setup.
4. Admin alerts for campaigns and reports waiting.
5. Ownership decision, then the catalog/affiliate design doc.

Not verified: I read every open item's first lines and the full text of §18–§22 and the platform compliance section, but sections 1–17 only by their opening lines. A few items I placed by title may belong one bucket over once their full text is read.
