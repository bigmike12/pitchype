# Deferred work

Setup steps, polish and known gaps we've parked so the stages can focus on the
heavy lifting. Tick items off as they're done and add new ones whenever
something is deferred. "You" means it needs a dashboard, DNS or a decision;
everything else is code. A sorted reading of this list (launch-blocking, soon,
later) is in `docs/TODO-triage.md`.

## 1. Before real people can sign up on the live site

The live database is ready; these are what stand between it and a working
sign-up email. Details: README, "Auth email setup".

- [x] **You:** Resend → add the domain `pitchype.com` and its DNS records; wait
      for "Verified".
- [x] **You:** pick the sender address. The README says `no-reply@pitchype.com`,
      your env file says `noreply@pitchype.com`. Either works; make the README
      match.
- [x] **You:** Supabase → Authentication → Emails → SMTP: host
      `smtp.resend.com`, port `465`, user `resend`, password = Resend API key,
      sender name `Pitchype`.
- [x] **You:** Supabase → Emails → Templates: paste
      `supabase/templates/confirmation.html` ("Confirm your Pitchype account")
      and `recovery.html` ("Reset your Pitchype password").
- [x] **You:** Supabase → URL configuration: Site URL
      `https://pitchype.com`; add every other address the app runs on
      (Vercel previews, `http://localhost:3000` for local production builds)
      to Redirect URLs.
- [x] **You:** Supabase → Sign in / Providers → Email: "Confirm email" on,
      minimum password length 8. Then raise "emails sent per hour" under Rate
      limits.
- [ ] Sign up with a real inbox on the live site, confirm, finish onboarding.

## 2. Deploying to Vercel

Details: README, "Deploy to Vercel".

- [ ] **You:** import the repo in Vercel; Functions region **Frankfurt
      (fra1)**.
- [ ] **You:** environment variables for Production (and Preview):
      `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
      `NEXT_PUBLIC_APP_URL`, and `SUPABASE_SECRET_KEY` (Supabase → API keys;
      mark it sensitive). Without the secret key, everything but photo
      uploads works.
- [ ] **You:** domain `pitchype.com` (apex redirects to www), matching
      `NEXT_PUBLIC_APP_URL`.
- [ ] After the first deploy, check `/robots.txt`, `/sitemap.xml`, the
      waitlist, a sign-up, and a photo upload.
- [ ] **You (optional):** add the live `SUPABASE_SECRET_KEY` to
      `.env.production.local`, only if you run production builds locally.

## 3. Before launch (opening sign-up to the public)

- [ ] **You:** send `docs/legal/` (README with the questions, `terms.md`,
      `privacy.md`; drafted 2026-11-17) to a Nigerian fintech and data
      lawyer, then swap the approved text into the two pages.
- [x] The privacy notice and terms cover accounts, public creator pages,
      the rate card, Hype, ratings, audience checks and connected TikTok
      accounts, without the draft banner or `noindex`, and are in the
      sitemap (2026-12-11). **You:** they have still not been reviewed by a
      lawyer; the review above can replace the text. The privacy notice
      also still has no retention periods for payment, ledger, payout and
      dispute records. Update both pages (and their "Last updated" date)
      whenever a feature changes what we collect or the rules.
      TikTok connect isn't in them because it isn't live: when it launches,
      put the text in `docs/legal/connected-accounts.md` back.
- [x] **You:** name PostHog as a processor in the privacy notice (error reports
      go to PostHog, see `docs/PROVIDERS.md`), and have the lawyer review the
      cross-border transfer. Then create the PostHog project and set
      `POSTHOG_PROJECT_API_KEY` and `POSTHOG_HOST` in Vercel.
- [ ] **You:** confirm the `hello@pitchype.com` inbox exists. It's in the
      footer and in the message hidden creators see (`src/lib/site.ts`).
- [x] Link sign-up and login from the site; swap the "Join the waitlist"
      buttons (header, directory, creator pages) for sign-up. Done
      2026-11-10; the waitlist form is gone.
- [ ] Link `/creators` from the site nav, and list it in the sitemap even
      when empty.
- [ ] **You:** create the first admin accounts (sign up, then the SQL in the
      README).
- [ ] **You, now:** email everyone on the waitlist that sign-up is open
      (export from the `waitlist` table). Then decide whether to keep or
      delete the table.
- [ ] **You:** legal structure for holding escrow funds in Nigeria (CLAUDE.md
      §6 compliance flag). Stage 6 is built and runs in test mode only; this
      is needed before live money (see section 12).
- [ ] **You:** Supabase Pro and Vercel Pro (backups, point-in-time recovery,
      no cold pauses). Planned for Stage 9.

## 4. Quality and tooling

- [x] CI: `.github/workflows/ci.yml` runs lint, type-check, unit tests and
      build, and pgTAP against a fresh local Supabase, on every PR and push to
      `main` (added 2026-11-18, Stage 9), plus a production `npm audit` (high and
      critical) and the Playwright job. Still to do: make it a required check
      on `main`. `scripts/money-race.mjs` runs in its own CI job (`money-race`,
      added 2026-12-15; not yet seen to run on GitHub, and it is timing
      sensitive, see the scenarios 16 to 21 item below, so leave it
      non-required until it has passed on a few PRs).
- [ ] Formatting: `npm run format:check` fails on 16 files. Format them in one
      commit with no logic changes, then add `format:check` to CI.
- [x] Browser end-to-end tests: Playwright (`@playwright/test` 1.65.1, pinned) in
      `e2e/`, run by `npm run test:e2e` and in the CI `e2e` job against the local
      Supabase stack. Smoke tests at desktop and 390px. Added 2026-11-18, Stage 9.
      Still to do: the signed-in flows (hire, submit, dispute, payout) need test
      accounts and seed data.
- [ ] Try photo upload on real phones: iPhone (HEIC photos), Android, slow
      mobile data.
- [ ] Update the Supabase CLI (2.65 → 3.x).
- [ ] Delete the merged branches `stage-1-landing` and `stage-2-auth`.
- [x] `RESEND_API_KEY` and `FROM_EMAIL` stay in the env files: Stage 8's own
      emails use them (`src/lib/resend.ts`).

## 5. Small follow-ups from Stage 3

- [x] Notifications (Stage 8): email creators when verified, rejected or
      hidden (built 2026-11-18, always sent).
- [ ] Remind creators to re-verify every few months. Tell admins about new
      verification requests and reports (today they check `/admin`; see
      "admin notifications" in §11).
- [ ] The directory lists newest profiles first. Revisit with a fair ranking
      and the "Featured" rules (CLAUDE.md §10).
- [ ] Two accounts can list the same handle as self-reported (only verified
      handles are unique). Consider flagging duplicates to admins.
- [ ] Spot phone numbers and emails in bios (anti-leakage, CLAUDE.md §10).
- [x] Rate limits are shared across server instances: each attempt is a row in
      `rate_limit_hits`, counted by `consume_rate_limit()` (migration
      `20261118100200`, Stage 9; `src/lib/db/rate-limits.ts`). Rows older than
      their window are deleted when their key is checked. Still to do: a
      scheduled sweep for keys that are never checked again (cheap to add to a
      daily job).
- [ ] Profile pages stream their meta description to Googlebot (Lighthouse
      SEO 91; Google handles it). Revisit if search results look wrong.
- [ ] Automated verification through official APIs (YouTube Data API, TikTok
      Login Kit, Instagram Graph API). Never scraping.
- [ ] Creators can't change their page address (slug). Add if asked.
- [ ] Niches are added with SQL. Build an admin screen if it becomes
      frequent.
- [x] Portfolio galleries: built 2026-12-18 as the Hub's Work section (see
      §20 below for what is left).
- [ ] Supabase's security check warns about functions callable through the
      API. They're intended, but `current_user_id`/`current_user_role` could
      move out of the API schema to quiet two of them.

## 6. From Stage 4 planning (campaigns)

Decisions: `docs/campaign-spec-decisions.md`.

- [x] Campaign images and attachments (2026-12-01): links, a PDF brief and up
      to 3 images (design
      `docs/superpowers/specs/2026-12-01-campaign-attachments-design.md`).
      A business logo or cover image is still not built.
- [ ] Campaign attachments, deferred: PDF text and images are not scanned for
      contact details, so admin review is the only check. Scripts in AcroForm
      field actions, RichMedia and XFA are not stripped from PDFs.
- [ ] Campaign attachments, deploying: apply migrations `20261206100000` to
      `20261206100300`; the first creates the private `campaign-files` bucket.
      Check the `review-deadlines` job answer shows `campaignOrphans`.
- [x] Pay-per-click campaigns (design
      `docs/superpowers/specs/2026-11-18-pay-per-click-design.md`, goal
      2026-11-30). Part 1 done 2026-11-19: per-click terms, tracked links,
      click recording and filtering, counts on the hire and campaign pages.
      Part 2 done 2026-11-20: settlement (fee on spent, floors), the 72-hour
      hold and settle-clicks cron, withdrawal, cancel, disputes during the
      hold, proof for the record, notifications, per-click wording. Part 3
      done 2026-11-21: clicks per day and by source, the end-of-campaign
      summary, the business CSV, admin click views, and the end-date lock
      once clicks stop.
- [ ] **You:** set `CLICK_HASH_SECRET` (`openssl rand -hex 32`) on Vercel
      Production and Preview before any per-click campaign goes live; don't
      change it while a campaign runs. Don't push the pay-per-click
      migrations to the hosted project until Part 2 is merged.
- [x] "Pay for all" (built 2026-12-18; design
      `docs/superpowers/specs/2026-12-18-pay-all-hires-design.md`), and the
      applications list saying "your rate … a click" rather than "budget" on
      per-click campaigns (already the case on the applications page and
      board). The pages were rendered locally; the Paystack checkout step
      itself (test keys) and the return page haven't been clicked through.
- [ ] Pay-per-click follow-ups after launch: destination domain verification
      (a DNS TXT code) replacing admin review, a Google Safe Browsing check
      and a daily click rollup if the dashboards get slow.
- [ ] Pay for all, later: wallet balance applied across a batch (v1 refuses
      with `wallet_has_balance` and sends the business to pay one by one), and
      a refund split back per hire if a batch charge is ever disputed (a
      chargeback is a single Paystack event for the whole charge, and the
      dispute code only knows Hypes today). Neither is needed to try the
      feature; both want an owner decision on the rule first.
- [ ] **You:** decide the banned campaign types for the terms (gambling and
      betting are the open question; CLAUDE.md §12, open item 10). The
      pay-per-click numbers (item 11) were decided 2026-11-18.
- [x] Check Paystack's current transfer fees on small payouts before setting
      the minimum payout and minimum cost per click. Done 2026-11-13: tiers and
      the ₦50 stamp duty are from Paystack's support article (`src/lib/fees.ts`);
      the minimum payout is ₦1,000. Recheck the live rates before launch
      (section 12); the pay-per-click minimum cost per click is still open.
- [ ] Spot phone numbers and WhatsApp links in campaign briefs (same check
      as for bios above).

## 7. From building Stage 4

- [ ] Field ids come from field names. Next keeps recently visited pages in
      the DOM (hidden), so the new-campaign and edit forms can briefly sit on
      one page with the same ids. Labels pointed at the right field in
      testing, but switching the form components to React's `useId` would
      rule it out.
- [x] Signed-in pages have no navigation bar (done in the portal UI pass:
      sidebar, top bar and phone drawer).
- [ ] Tell existing applicants when a live brief changes (applicants exist
      since Stage 5; Stage 8 sends the notification). The history is already
      kept in `campaign_revisions`.
- [x] From Stage 5, stop places dropping below the number of accepted
      creators (in `campaigns_before_write`). Done in Stage 5: places can't
      drop below the hires held.
- [ ] Admins aren't alerted to first campaigns waiting for review or to new
      campaign reports (Stage 8); they check `/admin`.
- [ ] Eligibility is worked out per campaign per creator on every list; add
      caching or a precomputed table if campaigns or creators grow into the
      thousands.
- [ ] The landing page's open-campaign count refreshes hourly.

## 8. From the portal UI pass

Design: `docs/superpowers/specs/2026-11-09-portal-ui-design.md`.

- [ ] Collapse the sidebar to icons once Inbox and Wallet make it longer
      (Stage 5 and 6).
- [x] Notification bell in the top bar. Built 2026-11-11 (in-app, live); emails
      off the same table are Stage 8.
- [ ] Signed-in pages need JavaScript: their content streams in behind
      Suspense, so without it they stay on the loading message. True since
      Stage 2; revisit only if no-JS visitors matter.
- [ ] The campaign form's spend summary is still a cream box; restyle with
      the form if it changes.

## 9. From the "porcelain and aurora" redesign (2026-11-10)

Design: `docs/DESIGN_SYSTEM.md` and CLAUDE.md §4a.

- [ ] **You:** click through every signed-in page as a business, a creator
      and an admin, on a phone and a desktop. The landing page, sign-up,
      log-in, one onboarding step and the business home were checked in a
      browser with sample data; the other portal pages only picked up the new
      tokens, `panel` cards and shell, unseen.
- [ ] Firefox doesn't run scroll-driven animations yet, so `reveal` content
      simply appears there. Fine as is; nothing to do unless that changes.
- [ ] Swap the drawn hero window for a real product screenshot or short
      recording once the Stage 5–6 screens exist (optional).
- [ ] Dark mode isn't designed. The tokens would carry it; only build it if
      people ask.
- [ ] The outside figures (`src/components/landing/stats.tsx`, shown on
      `/for-business` and `/for-creators`) were checked on 2026-11-10. Recheck them every few months (TikTok's
      Creator Rewards countries change), and replace them with Pitchype's
      own numbers once there are enough.
- [ ] Next for the landing page argument, from the positioning notes:
      creator performance analytics (reach, clicks, earnings per campaign) so
      "measurable" can be claimed with our own data.
- [ ] Audience pages (2026-11-18): `/for-business` and `/for-creators` are
      built and the home page is a front door that links to them. When UGC
      (or any new product) ships, add a section to the right page and a line
      to the home page's `AudienceSplit`; don't mention it before it exists.
      Design: `docs/superpowers/specs/2026-11-18-audience-pages-design.md`.
- [ ] Audience pages: the "How it works" steps on each page are the same four
      steps as the home page's tabs. If the product grows, give the pages
      their own, deeper steps. The home page's bento `Features` section was
      left as it is (its tiles serve both sides).
- [ ] `ChoiceGroup`'s `pills` variant lost its only user with the waitlist
      form. Remove it if nothing needs it by the next design pass.
- [ ] `docs/design-inspiration-clay.md` still describes the old cream look;
      rewrite or archive it when convenient.

## 10. From building Stage 5 (applications, chat, account standing)

Design: `docs/superpowers/specs/2026-11-10-stage-5-applications-chat-design.md`.

- [ ] **You:** push the Stage 5 migrations (and Stage 4's, if still unpushed) live,
      and set `CRON_SECRET` in Vercel (the daily lapse job needs it).
- [ ] Strikes never expire; only an admin removing one lowers the count.
      Revisit with real data (for example, strikes older than a year stop
      counting).
- [ ] Blocking hides nothing in lists: a creator who blocked a business
      still sees its campaigns. Hide them if people ask.
- [x] Stage 6: a suspended account keeps what it's owed. Payouts carry on;
      any hold must be per payment, with a written reason (spec, "Money").
      Done in Stage 6: payouts and running work are unaffected by suspension,
      and there are no payment holds.
- [x] Stage 6: store that the business saw the non-refundable fee notice on
      the pay page (CLAUDE.md §6.2). Done in Stage 6: `payments.fee_notice_seen_at`
      and, for cancels, `engagements.cancel_fee_notice_seen_at`.
- [x] A hire that lapsed or was cancelled before payment can't be re-made for
      the same application. Fixed 2026-11-14: the lapse now shows everywhere the
      moment the deadline passes, and the creator can apply again on the same
      application (`20261114100000_lapse_and_reapply.sql`). The business can also
      hire them again or pass, from the "To decide" tab, and a lapsed hire no
      longer reads as a filled place under "Hired"
      (`20261114100100_rehire_after_lapse.sql`).
- [ ] Business home: show new applications waiting for a decision (today the
      campaign table shows the counts).
- [ ] Admin decisions on standing show no confirmation when the row leaves
      the list (lifting a suspension, answering an appeal). The list
      changing is the confirmation; add a toast when toasts arrive.

## 11. From the notifications bell (2026-11-11)

- [x] Stage 8: email off the `notifications` table (Resend), with
      per-person preferences; money-critical ones always send (CLAUDE.md §8).
      Built 2026-11-18: queue columns on `notifications`, three switches in
      `notification_preferences`, sent right after actions and by the
      backstop routes.
- [ ] **You:** add `RESEND_API_KEY` and `FROM_EMAIL` to `.env.production.local`
      and to Vercel (Production and Preview). The domain is already verified
      in Resend.
- [ ] **You:** in Supabase (SQL editor) add the two Vault secrets the
      per-minute backstop reads: `select vault.create_secret('<live site URL>',
      'app_url');` and `select vault.create_secret('<same value as
      CRON_SECRET>', 'cron_secret');`. Until both exist the job does nothing.
- [ ] **You:** push migrations `20261118100000` (email queue) and
      `20261118100100` (email schedule) to the live project. Ask first.
- [ ] **You:** after pushing, check the job exists: `select jobname from
      cron.job;` must show `send-notification-emails`. A failed `create
      extension` or `cron.schedule` on hosted only prints a NOTICE during
      `db push`, and without the job chat emails wait for the 03:45 UTC daily
      call.
- [ ] **You:** when `CRON_SECRET` rotates, update the Vault secret too: find
      its id with `select id from vault.secrets where name = 'cron_secret';`,
      then `select vault.update_secret('<id>', '<new secret>');`. Otherwise
      the backstop gets 401 and fails silently.
- [ ] **You:** prune `cron.job_run_details` periodically (about 1,440 rows a
      day; `pg_cron` never prunes it), for example `delete from
      cron.job_run_details where end_time < now() - interval '14 days';`.
- [ ] **You:** send one test email on the live site (for example send a chat
      message to a second test account and wait 15 minutes) and check the
      inbox and the spam folder.
- [ ] **You:** the email's logo header is `public/email/header.jpg`, served
      from the site itself, so it shows only after this branch is deployed
      (until then mail apps show the "Pitchype" text in its place). It was
      rendered once from the brand mark and Bricolage Grotesque over the
      aurora tints; if the logo changes, render it again at 1200 x 296.
- [ ] **You (local development):** blank `RESEND_API_KEY` in `.env.local`, or
      use a Resend test key, so local test accounts don't get real emails.
      Clear the local queue with `update public.notifications set
      email_due_at = null where emailed_at is null;`: run it before starting
      a dev server on this branch, and after running `scripts/money-race.mjs`
      (the script already clears its own people's rows at the end).
- [ ] Paid features: paid campaign-alert emails and "Featured" placement
      (CLAUDE.md §10) are not built; they need the entitlements check.
- [x] Stage 7: add kinds for submissions and auto-release (a trigger plus a
      case in `src/lib/notifications.ts`). The payment, work started, paid
      cancellation, settlement and payout kinds were added in Stage 6.
- [x] The bell shows the latest 20. Built 2026-12-18: a full `/notifications`
      page (All / Unread, 25 a page, Mark all as read), linked from the bell.
- [x] Notifications are never deleted. Built 2026-12-18: the daily
      `review-deadlines` job runs `prune_notifications()` (read after 90 days,
      unread after 180; money, payout, hype and dispute notices are never
      pruned). **Owner:** the privacy notice should say how long notifications
      are kept (not edited here: legal wording). Rows of a kind the app no
      longer words are skipped on the page, so a page can show fewer than 25.
- [x] Admin notifications: new verification requests, reports and campaigns
      waiting are in the admins' morning email (2026-12-24, CLAUDE.md §6.6).
      Admins still have no bell, and nothing is sent the moment they arrive.

## 12. From building Stage 6 (money)

Design: `docs/superpowers/specs/2026-11-13-stage-6-money-design.md` (§13 lists
where the build differs). Stage 6 runs in Paystack test mode only.

Before any real money (in this order):

- [ ] **You:** set `PAYSTACK_SECRET_KEY` (the live key) and `CRON_SECRET` in
      Vercel, as sensitive variables. Without `CRON_SECRET` neither daily job
      runs; without the key nobody can pay or be paid.
- [ ] **You:** push the Stage 6 migrations to the live project (nine files,
      `20261113100000` to `20261113100600`, plus Stage 4 and 5's if still
      unpushed). Steps and rules: README, "Pushing migrations to the live
      database". Take a backup first and read the dry-run list.
- [ ] **You:** in the Paystack dashboard set the webhook URL to
      `https://pitchype.com/api/webhooks/paystack` with the events
      `charge.success`, `transfer.success`, `transfer.failed` and
      `transfer.reversed`, and switch OTP confirmation for transfers off
      (live payouts cannot work with it on). Real webhook delivery has never
      been exercised: it needs a public URL.
      Seen on 2026-11-14: a ₦23,750 test payout was approved and Paystack
      held the transfer at status `otp` (it waits for a code), so it stayed
      `processing` and the money stayed in "payout in flight" while nothing
      reached the bank. The app handled it correctly; the dashboard setting
      is the only fix. In test mode, switch OTP off, or finish that transfer
      in the dashboard, then press **Check with Paystack** on
      `/admin/money/payouts`.
- [ ] **Build (next build):** an admin "Confirm with OTP" button on
      `/admin/money/payouts` for a payout Paystack holds at `otp`. The admin
      types the code Paystack sent, and a server action calls Paystack's
      `transfer/finalize_transfer` with the transfer code and the OTP. Needs:
      the admin-only check, the OTP never stored or logged, a rate limit,
      a test that a non-`processing` payout is refused, and a note in
      PROVIDERS.md (it is a Paystack endpoint). Only needed if OTP stays on
      for live transfers; if it is switched off in the dashboard, this can
      wait.
- [ ] **You:** legal review of holding third-party funds and paying them out
      (CLAUDE.md §6 compliance flag; same item as in section 3). Nothing here
      should go live before it.
- [ ] **You:** roll the Paystack TEST key that was shared in chat while this
      stage was being built (Paystack dashboard, API keys), then update
      `.env.local`.
- [ ] **You:** click through every Stage 6 screen as a business, a creator and
      an admin, on a phone and on a desktop, with the seeded
      `@e2e.pitchype.test` users. **This has not been done.** The signed-in
      browser run did not happen in the build (the Chrome extension was never
      connected), so the pay, return, wallet, job, payout and admin money
      screens are unverified in a real browser. Only signed-out routes, a
      signed webhook, the unit and database tests and the race script were
      run.
      Since then (2026-11-14) you paid one hire by hand with the test card:
      the lapse and hire-again path, the pay page, the return page, funding
      and the creator's Start work all worked (checked in the database, see
      the next item). Wallet, payout and admin money screens are still
      unclicked.
- [ ] **You:** recheck Paystack's transfer fee tiers and the ₦50 stamp duty
      against the live rates before launch (`src/lib/fees.ts`, the `fee_config`
      seed). The stamp-duty source article was not independently verified.

### Before real money (from the final whole-branch review, 2026-11-13)

Release blockers. Each must be done, or consciously waived by you, before a
live key is set.

- [x] **You:** Paystack's settlement mode must keep collected money in the
      Paystack balance. By default Paystack pays collections out to the bank
      account; if so, every reconciliation shows a large difference and payouts
      fail for lack of balance. Configure it, or model settlements in the ledger.
      Confirmed by the evidence 2026-12-16: the daily reconciliation agrees
      with no difference on every run from 6 to 15 Dec (Paystack's balance and
      the ledger's expected cash are both ₦6,818.86), so collected money is
      staying in the balance.
- [x] **You:** "Pass transaction charges to the customer" must be OFF in
      Paystack. It was on in production on 2026-11-26 and stranded one payment
      (repaired by `scripts/repairs/2026-11-26-overpaid-card-payment.sql`); the
      owner switched it off the same day. Since `20261130100000` a payment for a
      different amount is applied (extra to the business wallet, a short one
      stranded) instead of being left as a `mismatch`, but with the setting on,
      businesses would still pay more than checkout showed.
- [x] **Build:** a correction/adjustment tool with a required reason. Built
      2026-12-15 for the two real cases (a transfer reversed after `paid`, a
      business wallet paid out by hand): `/admin/money/corrections`, design in
      `docs/superpowers/specs/2026-12-15-money-corrections-design.md`. Still to
      do: a typed correction for a transfer-fee difference and for a mismatched
      payment when a real one appears, and a second approver once there is a
      second admin. Lives on its own branch `money-corrections` (cut from
      `main`, pushed; pgTAP 55 checks, race scenarios 41 to 43). Not yet seen
      working in a browser: the dev page errored until the two migrations were
      applied to the dev database by hand, and the fix was checked through the
      REST API only. PR #58 (CI green). **Applied to hosted 2026-12-16**
      (`20261215100000`, `20261215100100`, `20261215100200`, together with the
      six social-connect migrations `20261211100000` to `20261211100500` that
      main already contained). Until PR #58 deploys, the live overview's
      revenue card reads the old key and shows ₦0.
- [x] **Build:** the admin overview's "Pitchype revenue" and the Hype page's
      "Our revenue" show what we keep: our fees and card surcharges **less**
      Paystack's charges (they showed the gross, which included the surcharge
      and ignored Paystack's charge). `admin_platform_overview()` now returns
      `net_revenue_kobo` (migration `20261215100200`; the old `revenue_kobo`
      key is gone, so the migration has to reach hosted before this code).
      Done 2026-12-15, commit `3b8020e`. Checked on the dev database
      (₦611.36 = ₦1,034.00 revenue less ₦422.64 charges); not yet seen in a
      browser at 390px.
- [x] **Build:** durable admin alerts for `needs_review` and currency-mismatch
      card payments, Hypes held for review and a non-zero reconciliation
      difference: built 2026-12-18 (`/admin/alerts`, CLAUDE.md §6.6). Payouts
      waiting for approval already have a sidebar badge and an overview count,
      so they raise no alert.
- [x] Admin alerts: email to admins. Built 2026-12-24 as one morning summary
      to every admin, with alerts for failed daily job steps (CLAUDE.md §6.6).
- [ ] Admin alerts: check the alerts page at 390px and as a signed-in admin in
      a browser (not seen in one).
- [x] **You:** push migration `20261224100000` to the live database. Done
      2026-12-24, just after PR #74 merged (188 applied).
- [ ] **You:** confirm the first real morning summary arrives. A sample sent
      from a local run was accepted by Resend (2026-12-24), but the live job
      has not sent one yet; it sends nothing while nothing is waiting.
- [ ] Admin alerts: a daily job that never starts, or that the host stops at its
      time limit, raises nothing. That needs an outside uptime monitor on the
      cron routes.
- [ ] Admin alerts: a reconciliation alert stays open until an admin resolves
      it, even if a later run agrees; its details name the day it was found.
      Auto-close on a clean run if that proves noisy.
- [ ] **You/Build:** a real webhook run on a deployed preview with test keys:
      pay, settle, pay out, and a reconciliation run showing zero difference
      (spec §12 lists this test; it never ran).
- [ ] **You:** confirm what Paystack's `fees` field contains (is VAT
      included?) and that one real transfer costs exactly the tier fee plus
      stamp duty. **Fees field: confirmed on the live account 2026-12-16 for
      bank-transfer payments** (₦509 → fees ₦7.64, ₦5,685.28 → ₦185.28: 1.5%,
      plus ₦100 from ₦2,500, no VAT on top) and the daily reconciliation shows
      no hidden deduction. Still open: one live **card** payment, and the
      transfer part (one real payout's cost against `transferFee()`). A
      transfer-fee difference is not booked to `paystack_fees`; it shows only
      as a reconciliation difference.

Parked from the final review (not release blockers on their own):

- [ ] `confirmTransfer` does not compare Paystack's returned reference and
      amount with the payout.
- [ ] The ledger CSV export pages by offset while ordering newest first, so
      rows inserted during an export shift pages.
- [ ] The pay page shows fees from TypeScript constants, not `fee_config`; the
      first new `fee_config` row will make it disagree with `start_payment`
      (the `payout_paid` notification's net amount has the same dependency).
- [ ] `recipient_code` is readable by its owner through RLS; restrict it with
      column grants.
- [ ] Consider running the money-checks job more often than daily: a failed
      transfer call can wait up to 24 hours (an admin can now press **Check
      with Paystack** meanwhile).

Product and code follow-ups:

- [ ] Business wallet withdrawal to a bank (CLAUDE.md §12, open item 9).
      Today an admin refunds by hand on request.
- [x] A "reversal after paid" correction: built 2026-12-15 (see "Build: a
      correction/adjustment tool" above). The durable admin alerts were
      built 2026-12-18.
- [x] The `paid_out` engagement status is unused (payouts come from the
      wallet). Decided in Stage 7: it stays in the enum, unused (dropping an
      enum value means rebuilding the type).
- [ ] Cache `listBanks()`; it runs uncached, up to five pages, on every form
      render, name check and save.
- [x] Rate limits (bank checks, payout requests) are shared now, like the
      others (section 5, Stage 9).
- [x] Stage 7 must call `settle_engagement_internal` for accept, auto-release
      and disputes, skip the actor in `engagements_money_notify`, and widen
      settlement to `submitted` and `disputed`.

Deferred from Stage 7:

- [x] Email for the Stage 7 notices (work submitted, denied, review
      reminders, auto-release, dispute opened/statement/withdrawn, decision).
      Built in Stage 8 (2026-11-18); all always send.
- [ ] Build the hire terms snapshot decided in
      `docs/campaign-spec-decisions.md` (accepted creators keep the terms they
      agreed to). Stage 7 shows the current campaign, which is safe only
      because price, requirements and deliverables are locked once live.
- [x] Move a campaign to `completed` once all its hires are settled: built
      2026-12-18 (`complete_finished_campaigns()`, run by the daily
      review-deadlines job; CLAUDE.md §5). Left out: a notice to the business
      (nothing to act on), and the hidden rate-card campaigns, which stay
      `in_progress` (nobody sees them). A campaign with an application nobody
      decided stays open; revisit if businesses leave those hanging.
- [ ] Auto-release runs in one transaction per cron run, so a statement
      timeout would roll back a whole backlog. Batch or cap
      `release_overdue_submissions()` if volume grows.
- [ ] A hire whose auto-release keeps failing is visible only in the database
      log and as a daily 500 from `/api/cron/review-deadlines`. Surface it on
      `/admin/money`.
- [ ] Race scenarios 16 to 21 in `scripts/money-race.mjs` are timing
      dependent: scenario 18 sometimes sees only one winner order, and the
      delays are tuned to one machine. Make them wait on locks instead of
      sleeping if they start to flake.
- [ ] Submission notes and denial reasons aren't checked for contact details
      (only dispute text is, in the database). The owner's call; decide before
      launch whether they should be.
- [ ] Accepting during a dispute overwrites the denied round's `decided_at`
      (the denial time is lost). Keep the denial time if it ever matters.
- [ ] A dispute can be opened, withdrawn and reopened repeatedly; this is
      only rate-limited (5 opens a day), not capped per hire.
- [ ] The business hire page lists the pending round twice (under "Work to
      review" and "All rounds of work") when there is more than one round.
- [ ] `/admin/money/escrow` shows an exact count of hires holding escrow but
      no total held across them.
- [ ] A proof object can be orphaned for good if its storage delete fails
      after the database row is gone; there is no job to find it, so clean up
      by hand (compare the `work-proof` bucket against `proof_files`).

Deferred minors, database:

- [ ] `settle_money` counts a missing funding payment as no Paystack charge
      instead of raising (only hand-made data can reach it).
- [ ] `reject_payout` records the reason but not who rejected or when.
- [ ] `admin_ledger`'s date filter casts `created_at` per row, so it cannot
      use an index; fine at current volume.
- [ ] `save_bank_account` has no callers and no grant to any role (the
      service role's went in `20261113100600`); drop it in a later migration.
- [ ] `record_card_payment` payloads are not scrubbed in SQL (the server
      trims them); revisit if bank-transfer or USSD channels are enabled.
- [ ] The header comment of `20261113100200` still describes the old fault
      refund charge sum; `20261113100250` replaces it (applied migrations are
      not edited).
- [ ] A payment started at the very instant of `pay_by` can be stranded into
      the business wallet instead of funding (no money is lost).
- [ ] A comment that the `engagement_settled` notification guard relies on
      admin settlements having a null `cancel_reason`; the wallet-only
      `hire_funded` notification path is untested; the split-outcome notice
      wording is clumsy.

Deferred minors, Paystack and the webhook:

- [ ] `listBanks()` silently stops after five pages.
- [ ] Test gaps in `paystack.test.ts`: a bad reference on `verifyTransfer` and
      `initializeTransaction`, bad bank details on `createTransferRecipient`,
      and the `Authorization` and `Content-Type` headers on POSTs.
- [ ] The money-checks job logs only the error class and status, not the
      database error code; its stuck-payout lookup is capped at 100 and the
      response does not show that more remain; a very large backlog of
      sequential Paystack calls could outlast the default function duration
      (set `maxDuration` if that happens).
- [ ] A revisit of the payment return page after a stranded payment, while
      another payment funded the hire, says "Payment received" and is silent
      about where this payment went.

Deferred minors, screens:

- [ ] The pay button's amount is computed when the page loads; the real
      amount is confirmed at Paystack.
- [ ] A failed `initializeTransaction` leaves an `initiated` payment that
      blocks cancel and the lapse for 30 minutes (a retry supersedes it).
- [ ] The Server Actions for money have no unit tests (they are thin; the
      database enforces the rules).
- [ ] A lapsed `awaiting_payment` hire's total row is still labelled "You pay".
- [ ] The payout amount box and the admin amount parser accept loose comma
      grouping (`10,00`, `1,2,3`).
- [ ] The admin payouts list is not capped in code, but the API returns at most
      1,000 rows, so past 1,000 waiting payouts the list and the exact count
      disagree; "recently decided" is sorted by request time, not decision
      time; a stale admin tab is not refreshed after an "already settled"
      message.
- [ ] Two admins settling the same way at once both see "Settled", and only
      the first reason is kept.

Deferred minors, scripts and tooling:

- [ ] The race script's pair "flip" changes only the spawn order (a warning
      covers one-sided results), and killing the `docker exec` client does not
      kill the server session (the statement timeout bounds it).
- [ ] The local ledger holds permanent rows from the race script (emails ending
      `@race.pitchype.test`, about ₦11.5M in total); the ledger is append-only,
      so they stay until the local database is reset. The admin reconciliation
      screen shows a large difference locally because of them and of the
      Paystack test balance.
- [ ] Eight files already fail `prettier --check`, from before Stage 6.

Portal rebuild (2026-11-16, the dashboard-kit look):

- [x] Rendered against the local database on 2026-11-16 (read-only page
      loads as existing local accounts, headless Chrome screenshots): both
      home pages at 1440px, the creator home and work board at 390px, both
      boards, the creator wallet. `listMyHires` returns a business's hires
      under RLS. Not exercised: the phone drawer, anything that needs a click.
- [x] Deeper pass on the remaining pages (2026-11-16): both campaign detail
      pages, the hire and job pages (two columns), the campaign form (titled
      cards), the applicants page (spacing, breadcrumb). Seen in headless
      Chrome at 1440px, and the creator's campaign page at 390px. The pay page
      was deliberately left as a narrow checkout.
- [x] Lists, filters, tables and the admin split (2026-11-16): one pager
      (`Pagination`, `lib/paging.ts`) on every list, a slimmer `FilterBar`,
      `FilterTabs`, one table look (`TABLE`), tabs on a business's campaign
      list, and the admin area as one page per job (see the design system,
      "Admin pages"). Seen in headless Chrome at 1440px, and the campaign
      list and directory at 390px.
- [ ] Paging is done in the app for lists the data layer returns whole
      (a business's campaigns, inbox, applicants, wallet history, payouts,
      admin queues, escrow, reconciliation runs); those reads are capped at
      100–200 rows, so anything older than the cap is not reachable yet.
      Move each to a paged query (limit and offset with a count) when a real
      account gets near its cap; the creator campaign list, the directory and
      the admin ledger already page in the database.
- [ ] The admin overview and `/admin/money` read whole queues only to count
      them. Replace with count queries if the admin pages get slow.
- [x] Search and new cards (2026-11-16): a search box on Find creators
      (name, city, state, niche) and on a creator's campaign list (title, brief,
      business), and redesigned creator and campaign cards. Migration
      `20261116100000_search_text.sql` is applied locally only; pgTAP tests
      added to `creator_directory_rls` and `campaigns_rls`.
- [ ] Push `20261116100000_search_text.sql` to the hosted project with the
      other unpushed migrations. Until then the hosted app's creator and
      campaign lists fail, because the app now passes `search`.
- [ ] Search is a plain substring match (`ILIKE`) with no index. Fine for
      hundreds of rows; add a trigram index (`pg_trgm`) if the lists get slow.
- [x] Landing page (2026-11-16): the hero illustration now draws the
      rebuilt portal (grouped sidebar, figures, the hiring board) instead of
      the old campaign screen. Seen at 1440px, 820px and 390px. The public
      `/creators` page's new filter toolbar was seen at 1440px too.
- [ ] The landing page's other sections still describe the product without
      the hiring board (How it works, the feature tiles). Decide whether the
      board deserves its own tile or step.
- [x] The pages not looked at before (2026-11-16): the live-campaign edit
      form, account standing, the inbox thread (one card: messages over the
      composer), the admin page (queue counts, one titled card per queue) and
      the admin money overview (two figures at the top). The business's
      campaign list lost its second "New campaign" button, and the top bar
      now names the section on hire, pay, job and account-standing pages.
      Seen in headless Chrome at 1440px; the thread and the admin page also
      at 390px. Looked at and left as they are: the inbox list, both creator
      directory pages, the creator's campaign list, pay-return (breadcrumb
      only), and the admin payouts, ledger and money-trail pages.
- [ ] Not seen with data: a draft campaign's edit page, the pay-return
      page (it needs a real payment reference), and the admin queues with
      anything in them (every local queue was empty).
- [ ] The admin money-trail page (`/admin/money/engagements/[id]`) still
      uses plain section headings, not titled cards.
- [ ] The boards (`/business/board`, `/applications`) render correctly, but
      no card has been dragged or clicked in a browser, and no local account
      had a card in Applied, Shortlisted, To pay or Ready to start. Check
      dragging in Chrome, Safari and Firefox (Applied →
      Shortlisted, a drop on To pay opening the Hire dialog, a creator's
      Ready to start → In progress), the phone tabs, and a keyboard-only
      pass.
- [ ] The hiring board's "All campaigns" view calls `campaign_applications`
      once per campaign (capped at 12). Replace with one database function
      returning a business's applications across campaigns, with a pgTAP
      test, when the local database is running.
- [x] Board columns for submitted work and review, with Stage 7.
- [ ] Sidebar count next to "Campaigns" (creators: open campaigns they
      qualify for; businesses: applications to decide) and tabs (All, Live,
      Drafts) on the home page's campaigns table: both were in the mockup and
      left out, because each needs data in the shell or client state.
- [ ] A business's home has no list page behind "In progress" and
      "Completed" yet, so those two pipeline stages are not links.
- [x] Pay per click is live in production. The For businesses page has a
      pay-per-click section and FAQ, and the For creators page covers how
      those campaigns pay (2026-11-22).
- [x] Onboarding copy and the privacy and terms drafts now describe the live
      product, not the waitlist (2026-11-22). Both stay drafts, noindex, for
      lawyer review.
- [ ] Privacy notice: the rate limiter stores each request's IP address in
      `rate_limit_hits`, and old rows are only removed when the same address
      tries again. Decide whether to purge them on a schedule, then state the
      answer in the notice (2026-11-22).
- [ ] Privacy and terms: set the retention period for payment, ledger, payout
      and dispute records, which the notice says is still being set.
- [ ] Landing copy: check the pages at 390px in a real browser. The
      headless screenshot used on 2026-11-22 crops the right edge of every
      page, including the unchanged privacy page, so it could not confirm the
      new hero wrap.
- [x] Pay-per-click rate guidance, phase 1 (2026-11-22): the campaign form's
      spend summary shows clicks needed per creator and what a creator keeps
      after our fee, and warns at the ₦50 minimum (`perClickGuidance()` in
      `src/lib/campaign.ts`). It states no market rate on purpose: the only
      Nigerian figures found were one agency blog (Meta, about ₦30–₦300 a
      click, by objective) and one unofficial guide, with nothing by niche or
      platform, which CLAUDE.md §3 doesn't let us ship as a statistic.
- [x] Pay-per-click rate guidance, phase 2 (2026-11-22): creators propose their
      own cost per click, businesses compare and approve the rate they saw,
      and the hire's rate is frozen on the engagement. Design:
      `docs/superpowers/specs/2026-11-22-per-click-creator-rates-design.md`.
- [ ] Phase 2 follow-ups: tell the business when a creator changes their rate
      after applying (only the first application notifies today); decide
      whether the business can counter a creator's rate (today it hires at it
      or passes); and push migration `20261126100000` to the live project with
      the app (production has no per-click campaigns yet).
- [ ] Merge order: `apply_to_campaign()` and `approve_application()` carry
      identity checks on other branches, and this change leaves both alone on
      purpose. Whoever merges those branches should confirm the apply and
      hire flows still work end to end, and that
      `20261126100000` sorts after every migration that redefines the click or
      application functions it replaces (`campaign_applications`,
      `my_applications`, `engagement_json` and the click functions).
- [ ] Pay-per-click rate guidance, phase 3: a typical-rate band from our own
      completed hires, by niche and platform, shown only above a sample size
      the owner sets, as aggregates that never expose one business's rate. The
      form says "We don't show a typical rate for your niche yet" until then.
- [ ] Open from 2026-11-22: whether to raise the ₦50 minimum cost per click
      (CLAUDE.md §12 item 11) now that businesses can choose the floor.

## 13. From the creator portfolio (2026-11-23)

- [ ] **You:** ship the creator portfolio to production, in this order
      (decided 2026-11-23: pictures move from `<user id>/…` to
      `<media key>/…` folders, migration `20261127100200`). Copy, never move:
      the live app reads the old paths until step 3.
      1. Push migrations `20261127100000` to `20261127100400` (they sort after
         every migration on the other open branches, up to `20261126100000`).
         From here until step 3, signed-out visitors and creators see
         broken photos on the old app (it builds image addresses from the
         user id, which these functions no longer send them; businesses are
         unaffected), so do steps 1 to 3 back to back.
      2. `node --env-file=<production env> scripts/move-photos-to-media-keys.mjs`
         (dry run: check the counts, `missingSource` should be 0), then the
         same with `--apply`.
      3. Deploy the app from this branch.
      4. Run `--apply` again: it copies anything the old app stored between
         steps 2 and 3 and skips the rest.
      5. Check a few creator pages and the business inbox show photos.
      6. `--delete-old` (dry run: the old object count), then
         `--delete-old --apply`. It refuses unless every current picture is at
         its new path.
- [ ] Automatic image moderation for covers and samples. Today: the report
      button and an admin takedown.
- [x] Tell the creator when an admin removes their cover or takes down a
      sample: `cover_removed` and `portfolio_sample_hidden` notices with the
      reason, always emailed (2026-11-23, migration `20261127100400`).
- [x] Public image addresses no longer carry user ids: folders are named by
      `influencer_profiles.media_key` (2026-11-23).
- [ ] Replacing a sample's picture in place (today: remove it and add another).
- [ ] The directory's GET form sends empty fields (`?q=&niche=…`); harmless,
      but the URLs could be tidier.
- [ ] Run Lighthouse on `/creators` and a profile (not run in this change; CLS
      measured 0 on both).

## 14. From SEO, llms.txt and the error pages (2026-11-23)

- [ ] **Vercel: apex to www redirect is a 307 (temporary).** `pitchype.com` redirects to `www.pitchype.com` with a 307; search engines should see a 308 (permanent). Change it in the Vercel dashboard (Domains → the apex domain → redirect status 308). Not code.
- [ ] **Vercel: check Bot Protection / Firewall isn't blocking AI crawlers.** `robots.txt` allows every crawler (except the private paths), and `/llms.txt` is public, but a firewall rule could still stop GPTBot, ClaudeBot, PerplexityBot and the like. Decision recorded 2026-11-23: stay open to AI crawlers. Change `src/app/robots.ts` if that ever changes.
- [ ] **Submit `https://www.pitchype.com/sitemap.xml` in Google Search Console and Bing Webmaster Tools**, and check "Pages" for errors after a week. Not code.
- [ ] **Error reference codes.** The `500` pages show the error's `digest`, and the server log and PostHog carry the same value. If support starts getting these, add a way to search PostHog by it.
- [ ] **Errors after a page has started streaming still answer HTTP 200** (a Next.js limit). The error pages add `noindex` themselves; nothing else to do unless Search Console shows them indexed.
- [ ] `/llms.txt` lists the five public pages and the home FAQ. If the audience pages' FAQs or the escrow page's questions should be in it too, move them into `src/lib/` the way the home FAQ was (`faq.ts`).
- [ ] **After the first deploy of the share cards, check them.** Run `https://pitchype.com/` and one creator's `https://pitchype.me/<handle>` through a link-preview checker (Facebook Sharing Debugger, X Card Validator, LinkedIn Post Inspector) and confirm the card loads at 1200×630. Run one creator page through Google's Rich Results Test (ProfilePage). Checked so far only on the dev server: the creator card with and without a picture, the claim card and the home card all render. The creator page's card address in production comes from Next's metadata base, read from Next's source, not from a production build.
- [ ] **After the deploy, check `https://pitchype.me/llms.txt` starts with `# Pitchype Creator Hub`.** On the hub host it's a rewrite (`src/lib/hub-routing.ts`); a dev server started before that rule was added keeps serving the marketplace text until restarted.

## 14. Identity verification with Dojah (2026-11-23)

Design: `docs/superpowers/specs/2026-11-22-identity-verification-design.md`; plan:
`docs/superpowers/plans/2026-11-22-identity-verification.md`. Built and tested
locally with fakes; the Dojah sandbox checks are listed below, so every
"verify in sandbox" line is an assumption in code, kept in one small function.

**Switched off for the MVP (2026-11-25).** Identity checks and screening are
off (`identity_settings`, migration `20261129100000`) until the idea is
validated; everything below waits for switching them on.

### Switching identity checks on (when the time comes)

- [ ] Fund the Dojah wallet (minimum deposit ₦50,000 at the time of writing)
      and finish the owner tasks below (compliance, keys, widget, webhook).
- [ ] Set the Dojah variables in that environment (`.env.example`), then run
      `node scripts/check-dojah.mjs`.
- [ ] Test end to end in the sandbox first (a creator's NIN, an unregistered
      owner's NIN, a registered business with "John Doe Limited" and any RC
      number), then switch checks on at `/admin/identity`.
- [ ] Tell existing users before switching on: an email to everyone, a portal
      prompt, or both. Neither is built. The portal banner already shows to
      everyone unverified once checks are on.
- [ ] Payouts requested while checks were off wait for a screening once they
      are on: screen those creators again from the payouts page.
- [ ] Rate card: a brand's hire through a rate card is made by the creator's
      accept, so `screenBeforeHire` (first hire approval) never runs for it.
      Before switching screening on, call it in `sendRateRequestAction` and
      refuse on `hold`, as `approveAction` does for a campaign hire.

### You (owner tasks)

- [ ] **You:** Dojah: complete compliance in the dashboard; get sandbox and live
      keys; build one EasyOnboard flow (NIN + liveness
      selfie) **without Dojah's AML step**, theme them in Pitchype's colours,
      publish them and note the widget ids; subscribe
      `https://<domain>/api/webhooks/dojah` to the `kyc_widget` service and copy
      the webhook secret; fund the wallet (calls answer 402 when it is empty).
      Put them in `DOJAH_*` (see `.env.example`, `docs/PROVIDERS.md`). Then run
      `node --env-file=<env file> scripts/check-dojah.mjs <webhook url>` per
      environment (keys, subscription, signature; changes no data) and complete
      each flow once in the browser. Sandbox keys checked 2026-11-25: they
      authenticate, the CAC lookup has `affiliates` with `first_name`/`last_name`
      and no status field, an unknown verification reference is a 404.
- [ ] **You:** generate `IDENTITY_FINGERPRINT_KEY` per environment
      (`openssl rand -base64 32`) and keep a copy: losing it restarts
      duplicate-ID checks and a NIN checked again then needs a fresh Dojah check.
- [ ] **You:** legal review of the privacy lines on the identity pages
      (`src/components/identity/identity-panel.tsx`, the transfer-account
      director step and the onboarding "why we ask" copy) and of Dojah's
      data-processing terms and our transfer assessment (policy §7.5). The text is
      a draft.
- [ ] **You:** decide the retention schedule for `identity_checks`,
      `screenings` and `identity_events` (policy §6, §7.6). Nothing is deleted
      today; there is no deletion job.
- [ ] **You:** update the policy's gap register (CAC/business verification,
      creator identity verification) once this ships.
- [x] Playwright specs: none of `e2e/*.spec.ts` (smoke, audience pages, sign-up
      role) applies, submits, hires or requests a payout or goes through
      onboarding, so none needed a verified user. Any future spec that does
      needs one (the database refuses otherwise).
- [ ] **You (optional):** add an "Identity" link to the admin sidebar
      (`src/lib/portal.ts`) and update the exact admin-nav assertion in
      `src/lib/portal.test.ts`. The page is reached from the admin Overview card
      and the payouts page today.

### Verify in sandbox (each is one small mapping)

- [ ] Widget result shape (`decideIdentityResult`, `stepPassed` in
      `src/lib/identity.ts`): the step keys `government_data` and `selfie`, that a
      boolean `status` marks a step passed, where the record's names and date of
      birth sit (`data.government_data.data.<nin|bvn>.entity`), the date formats
      Dojah returns for a BVN, and the wording of a failed selfie step (we read
      "live" for liveness, otherwise a selfie mismatch).
      **Confirmed for BVN in sandbox 2026-11-25** (step keys, boolean status,
      names at `data.government_data.data.bvn.entity`, BVN date `01-Jun-1982`).
      NIN confirmed the same day (`data.government_data.data.nin.entity`, ISO
      date). A failed liveness is `verification_status: Failed` with **no
      selfie step** and the top-level message "Liveness Verification Error";
      `failingStepReason` now reads that message (it was `other` before). A
      face mismatch (another person's face) is still unseen. Note: the widget's sandbox
      returns its own records (BVN: IFEANYI OKERE; NIN: JOHN DOE DOE), with a
      different number from the one typed, not the API sandbox's John Doe
      Adamu; we fingerprint the typed `value`, which in live is the same number.
- [x] `GET /api/v1/kyc/verification?reference_id=`: it wraps the session in
      `entity` (the webhook does not) and does carry top-level `value`.
      `getVerification` now unwraps it (2026-11-25); before that the daily
      backstop would have failed every session it looked up.
- [ ] CAC: the status vocabulary (`isCompanyActive` treats inactive, struck,
      dissolved and wound as inactive; a missing status is active), that the
      advanced lookup returns `affiliates`, and that `type_of_company` and the
      `company_type` query values agree.
- [ ] AML: that `entity.results` counts only real matches at the default
      threshold (we treat any result as a possible match); consider
      `match_threshold`.
- [ ] Dojah's webhook retries and what it does on a 5xx.

### Code follow-ups

- [ ] No automatic re-screening, transaction monitoring or screening schedule
      (policy §5): screening is once per person, plus an admin's "screen again".
- [ ] No data-subject-request tooling and no deletion job for identity data.
- [ ] Registered businesses: the director check (NIN + selfie, must be a CAC
      director) has no screen, so nothing starts it and a registered business is
      verified by CAC alone. Decide whether a director must verify, then wire it in.
- [ ] The identity pages and the director step have only been type-checked and
      built, not opened in a browser, and not checked at 390px beyond reasoning.
- [ ] An admin's "screen again" assumes a creator in `screenAgainAction` only for
      the fallback subject; the subject normally comes from the verified check.

## 15. From building campaign timelines and checkpoints

- [ ] Look at the new screens in a browser at 390px and desktop: the builder's
      Timeline, Checkpoints and Final submission parts, the progress bar, the
      creator's checklist and forms (including the screenshot upload and figures
      fields), the business read-only list and trail, the admin dispute and
      money-trail sections. Built without a browser run.
- [ ] Files already attached to checkpoint evidence are not excluded by the
      "unattached" test in `submit_work()`, `write_dispute_statement()`,
      `record_click_proof()`: reusing one fails the one-parent constraint
      instead of a clean refusal. Add `checkpoint_evidence_id is null` there when
      those functions are next touched.
- [ ] Email check: send the reminder, overdue, warning and dispute-available
      emails once through Resend and read them (wording is in
      `src/lib/notifications.ts`).
- [ ] Not built, by decision: business approval of checkpoint evidence, analytics
      pulled from platform APIs, per-checkpoint evidence rules, rolling
      per-creator schedules, and adding checkpoints when a live campaign's
      deadlines are extended.
- [ ] The creator page for a campaign shows today's position from the day the
      page was opened; a draft's checkpoint dates are computed in the page until
      it is submitted.

## 16. Google Analytics (2026-11-27)

- [ ] **You:** set `NEXT_PUBLIC_GTM_ID=GTM-55WS49WK` in Vercel (Production
      only), then redeploy.
- [ ] **You:** in the GTM container, add a Google tag with the GA4 measurement
      id, firing on all pages, and publish the container. The snippet loads GTM;
      GA receives nothing until that tag exists.
- [ ] **You:** keep Google signals and ads personalisation off in GA4, or the
      privacy notice's "we don't use them for advertising" stops being true.
- [ ] Legal review of the cookie wording on the privacy page and the banner
      (NDPA consent), with the rest of the draft notice.

## 17. Contact page and feedback (2026-11-27)

- [ ] **You:** push migrations `20261202100000`, `20261202100100` and
      `20261202100200` to the hosted project after the PR merges (dry-run first).
- [ ] Contact-form messages aren't stored; if `hello@pitchype.com` ever stops
      being read, they're lost. Store them (approach B in the design) if that
      becomes a risk.
- [ ] Senders aren't told when a request moves to `planned` or `not_planned`;
      add a notice if people ask for it.
- [ ] Contact-form spam is held back by a honeypot and 5 sends per IP per
      hour; revisit (e.g. a CAPTCHA) only if spam gets through.

## 18. Audience check (2026-11-27)

Piece 1 (admin checks, the flag, the filter, recheck, the campaign switch) is
built; design `docs/superpowers/specs/2026-11-27-audience-check-design.md`.

- [ ] **You:** push migrations `20261204095900` to `20261204100400` to the
      hosted project after the PR merges (dry-run first).
- [ ] **You:** set the first cut-offs on `/admin/verification` once a
      handful of creators per platform have been checked, from what real
      checks show. Until then nothing is flagged.
- [x] Piece 2: TikTok connect (own design): the creator signs in with TikTok
      and we read followers and recent videos' views as a check (source
      `connected`); a recheck on a connected platform fetches at once. One
      boundary file and an entry in `docs/PROVIDERS.md`. Built 2026-12-11, with
      post figures on hires (design
      `docs/superpowers/specs/2026-12-11-social-connect-design.md`).
- [ ] **You:** TikTok owner steps before launch: start the app review now
      (it can take weeks and connecting can't be used live without it), with
      Login Kit and all four scopes (`user.info.basic`, `user.info.profile`,
      `user.info.stats`, `video.list`); register the redirect URI
      `https://<NEXT_PUBLIC_APP_URL host>/api/connect/tiktok/callback`; publish
      the privacy policy and data-deletion wording for connected accounts; set
      `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` and a freshly generated
      `SOCIAL_TOKEN_KEY` in each environment.
- [ ] **You:** apply migrations `20261211100000` to `20261211100500` before the
      code deploys (dry-run first); without them the creator profile, a campaign
      page with paid hires and a job page with TikTok links error.
- [ ] Nothing has run against TikTok, and the new screens haven't been seen in
      a browser. TikTok doesn't document PKCE for web apps, and web redirect
      URIs must be https, so the sign-in can't be tried on localhost.
- [ ] Any host other than `NEXT_PUBLIC_APP_URL`'s must redirect to it, or
      connecting ends with `?tiktok=state` (or at the login page).
- [ ] Show "Connected" as the source on audience figures: a connected check
      still reads "Checked by Pitchype on …" (`audienceSourceText()`).
- [ ] TikTok photo posts aren't read and short links (`vt.`, `vm.`) aren't
      resolved. One such link on a hire keeps its TikTok totals self-reported,
      and the creator is told to use the full video link, photo posts included.
- [ ] A TikTok account connected to one creator stays refused to any other
      (for example after its handle is verified on a new account) until the old
      connection is removed; there's no admin tool for that.
- [ ] Click proofs on per-click hires aren't read, and per-click campaigns have
      no results table, so their posts show no connected figures to the
      business (checkpoint links are read, and noted to the creator only).
- [ ] Connected figures aren't on the business's hire page (the design said
      they would be), only on the campaign page and its CSV. A rate-card hire's
      page leads back to requests, not to that campaign page.
- [ ] The daily `social-reads` job has no time budget: with many hires it could
      be cut off and miss the same tail every day.
- [ ] Confirm in the sandbox which error codes a dead refresh token returns.
      Only `invalid_grant` and `access_denied` count as refused; with any other,
      the creator is never told to reconnect and the daily job keeps failing.
- [ ] Confirm in the sandbox how the video query answers a deleted or private
      ID (leaves it out, or refuses). Either is recorded as not found while the
      token still works, so a TikTok fault refusing every video query would put
      totals back to self-reported until the next good read.
- [ ] The scopes a token refresh returns aren't saved. A creator who withdraws
      `video.list` at TikTok has their posts stop counting and reads "not
      matched" until they reconnect.
- [ ] Retry a failed save of refreshed tokens once: TikTok rotates the pair, so
      losing it forces the creator to reconnect.
- [ ] The business isn't told a post was removed, only that it stops counting.
      A post removed after the hire settles, or while the creator isn't
      connected, isn't noticed and keeps its last figures.
- [ ] A creator can make only their weakest videos private (leaving 5 or more
      recent ones) and a connected read clears a low-views flag. Before a
      platform has a cut-off, a read with fewer than 5 videos can also replace
      stored low figures.
- [ ] Piece 3: YouTube connect, then Instagram connect (professional
      accounts only), each its own design.
- [ ] Piece 4: clicks per 1,000 followers on settled pay-per-click hires,
      shown on profiles (own design).
- [ ] Browser check of the creator's recheck flow, which wasn't exercised in
      a browser: press "Request a recheck", see the open and too-soon states,
      answer it as an admin, see the bell notice, check at 390px, and check
      that the campaign page's "Request a recheck" link scrolls to
      `#audience-<platform>` on the profile (the section is inside a Suspense
      boundary, so the jump may not fire on client navigation).
- [ ] **Owner note:** re-verifying a handle brings back its older flag
      without a fresh notice (the creator was told when it first appeared).
      This follows the design's "re-verifying doesn't clear a flag"; add a
      notice if it confuses people.
- [ ] The recheck queue shows the last figures but not whether the creator
      is flagged (`list_audience_rechecks()` doesn't return the state); add it
      if admins need it when answering.
- [ ] Phone check of the admin "Views on recent …" box on an iPhone: the
      keyboard must have a return key so several numbers can be typed, one per
      line (the box has no `inputMode` for that reason).
- [ ] A recheck request can be counted stale the moment it's made, in a
      microsecond race with a check saved at the same time; compare with
      `clock_timestamp()` or the request's own snapshot instead.
- [ ] A later routine check (not from the queue) can answer a hidden stale
      request and send "we've rechecked your views"; close stale requests in
      `write_audience_check` instead, which already holds the platform row.
- [ ] The recheck queue's "Saved …" message sits above the list, so it can be
      off-screen after saving a lower row (the verified-platforms list now
      works the same way); bring it into view or repeat it near the form.
- [ ] CLAUDE.md says stale recheck requests are "closed by the creator's next
      request", but a later check can also answer one; correct the wording
      when the item above about `write_audience_check` is fixed.

## 19. Hire ratings (2026-11-28)

Design `docs/superpowers/specs/2026-11-28-hire-ratings-design.md`; how it
works in CLAUDE.md §5 "Ratings".

- [ ] A rating hidden before the reveal (possible until migration
      `20261205100700`, which refuses it) and unhidden after the reveal is
      never announced: the reveal marked it as told without a notice. Send a
      `rating_revealed` on unhide if that ever matters.
- [ ] Check ratings on a real phone. Headless Chrome at 390px and 1280px
      (2026-11-29, throwaway database) covered rating, editing, removing and
      the reveal on both hire pages, the reply under "From you", the creator
      profile, the creator campaign page and board card, `/ratings` (reply,
      change, contact-detail refusal, report) and the admin rating reports
      (dismiss, hide, unhide, "It may already be hidden or shown."). Not
      covered: the email copy as received, keyboard-only use of `/ratings`.
- [ ] Star-only ratings (no comment) are listed with the others so the list
      matches the count; if lists of bare stars read as noise, collapse them
      into a line ("and 4 more without a comment").
- [ ] The rate offer has no "dismiss": it is an optional panel and the
      reminder is sent once. Add a client-side dismiss if people ask.
- [x] `rating_revealed` links to the hire page, where the rated person reads
      the rating; replying and reporting are on `/ratings`, so the revealed
      view links there under the rating received ("Reply or report on your
      Ratings page", 2026-11-29). Point the notice itself at `/ratings` if
      people still look for the reply box on the hire page.
- [ ] Rating hides and unhides write `moderation_events` against the author
      without naming the rating; add a reference (or a `rating_id` column) if
      an admin needs to trace one back.
- [ ] A dismissed report's note is stored (`rating_reports.resolution_note`)
      but no page shows it yet.
- [ ] Businesses have no profile page, so on the admin rating reports a
      business's name links to its money trail (`/admin/money/ledger?person=`).
- [ ] The business doesn't see its own rating on its campaign pages; it sees
      it on `/ratings`.
- [ ] `countAdminAttention` reads the whole open rating-report list to count
      it; add a count-only function when the queues grow.
- [ ] On the admin rating reports a creator's name links to the public
      `/creators/{slug}`, which may 404 for a hidden or unpublished creator.
- [ ] "Recently hidden" on the admin reports shows the latest 50 with no
      paging (`list_hidden_ratings` already takes `page_offset`).
- [ ] The admin branch of `hire_rating_state` (`AdminHireRatings`, both sides,
      hidden or not) has no screen yet; a candidate is
      `/admin/money/engagements/[id]`.
- [ ] `report_rating` has no limit after a dismissal: a person can report the
      same rating again straight away. Consider one report per rating per
      reporter, or a cooldown.
- [ ] `rating_summary` gives `raters` below 3 (the count only, no stars or
      comments) to the browser through `campaign_card`; it could give it only
      from 3.
- [ ] Deploy order: push migrations `20261204100000`–`20261205100800` before
      the app deploy (the hire pages throw if `hire_rating_state` is missing).

## 20. Creator Hub and Hypes (2026-12-02)

- [ ] **Claude/owner: confirm Paystack's dispute events in test mode before
      Hypes go live** (owner of the check: whoever has Paystack dashboard
      access). Paystack's docs don't document the dispute webhook payload; the
      code (`confirmHypeDispute` in `src/lib/payments.ts`) assumes, from the
      Dispute API docs and third-party samples:
      - events `charge.dispute.create`, `charge.dispute.remind`,
        `charge.dispute.resolve`, each with `data.id` = the dispute id;
      - `GET /dispute/:id` answers `status` (`resolved` once decided),
        `resolution` (`merchant-accepted` or `declined`; `auto-accepted` when
        Paystack accepts after 16 hours), `refund_amount` in kobo, `currency`
        and `transaction.reference`;
      - a lost dispute is any resolution other than `declined` with a refund
        above zero.
      Check each, and whether `declined` really means Pitchype kept the money.
- [ ] **Paystack's chargeback fee isn't booked.** Nothing says how it's taken
      (CLAUDE.md §6.4 says ₦2,500 each). `reverse_hype()` accepts a fee, but
      the webhook passes 0, so a fee taken from the balance shows up as a
      reconciliation difference. Once the test above shows where the fee
      appears, pass it in.
- [ ] **You: confirm the partial-chargeback rule** (decided by Claude in the
      final review, 2026-12-03, migration `20261207101600`): when a lost
      dispute refunds the fan less than they paid, the creator gives back what
      was refunded, up to their share, and Pitchype keeps its fee and charge.
      The alternative is pro rata (the creator gives back refund × share ÷
      paid). One function to change (`reverse_hype()`).
- [ ] **You: decide how long fans' emails are kept** (on `hypes`, for
      receipts and chargeback evidence) and say so in the privacy policy. The
      spec doesn't say.
- [ ] Minor gaps from the final review, none blocking: the early-release
      block reason allows 3–500 characters in the form but 2–200 in the
      table (a long reason shows the admin an error page); `approve_payout()`
      doesn't look at creator debt, so a payout requested before a chargeback
      still goes out (show debt on `/admin/money/payouts` at least); the Hype
      return page thanks a fan who refreshes after a `needs_review` result;
      clearing failures don't fail the daily money-checks job; no record of
      which admin blocked early release; "7-day" is hard-coded in the wallet
      copy; the Hypes overview is on `/hypes`, not My page (spec §8);
      `reserve_handle()` drops an earlier reservation before the new pick
      wins; `needs_review` Hypes aren't counted on `/admin/money` itself; a
      malformed hub address (`/%E0`) is a 500, not the 404; disputed Hypes
      still show among supporters until reversed.
- [ ] **Manual check owed:** pay a Hype with a Paystack test card in a real
      browser (headless Chrome is stopped by Paystack's Cloudflare check), and
      confirm the return page thanks you, the row is `held`, a replayed
      webhook is a duplicate and the receipt email arrives once.
- [ ] **You: ask Paystack whether fan tips fit our merchant category** and
      our account's terms, alongside the escrow question (CLAUDE.md §6.4
      compliance flag). Hypes hold fans' money for creators for 7 days, the
      same kind of question as escrow. Don't switch Hypes on for real money
      before the answer.
- [ ] **You: set up `pitchype.me`.** Buy or confirm the domain, add it to the
      same Vercel project, point its DNS at Vercel, and set
      `HUB_HOST=pitchype.me` and `NEXT_PUBLIC_HUB_URL=https://pitchype.me` in
      the production environment (docs/PROVIDERS.md, "Second domain"). Until
      `HUB_HOST` is set, Hub pages are off and the editor's public link has
      nowhere to go.
- [ ] **You: look at the 8 accent colours** on each of the 4 themes (the
      My page preview shows them). They pass the contrast tests in
      `src/lib/hub.test.ts`; whether they look right is your call. Change the
      hexes in `HUB_THEMES` (`src/lib/hub.ts`), and the test tells you if a
      new one is too faint.
- [x] `scripts/money-race.mjs` scenario 11 ("unknown reference, bad amounts")
      rewritten for the 2026-11-26 rule (over-paid funds and credits the extra,
      under-paid is stranded; null amount and fee above amount still refused).
      Fixed 2026-12-15; all 40 scenarios pass.
- [x] `supabase/tests/clicks.test.sql` tests 35–36 failed only when the test ran
      on 1 or 2 December 2026: the clicks it records with `now()` shared a
      Lagos day with its hard-coded ones. The fixed clicks now sit 10 Lagos days
      back from `lagos_today()`. Fixed 2026-12-15.
- [ ] Early release has an admin off switch, Hype itself doesn't: an admin
      stops a creator's Hypes only by hiding their profile. Add a switch if
      repeat chargebacks make it needed.
- [x] **A rate card on the Hub and profile** (built 2026-12-03; design
      `docs/superpowers/specs/2026-12-03-rate-card-design.md`). Money is
      untouched: an accepted request becomes a normal hire waiting for
      payment. Deploy note: migrations `20261207101700` to `20261207102300`
      must ship with the code (the Hub, profile and requests pages call the new
      functions).
- [ ] Rate card: the Paystack / escrow category question (compliance flag in
      CLAUDE.md §6.4) covers orders from a rate card too; nothing changes
      there, but say so when you ask.
- [x] Rate card: the lapse notices, the pay page and the cancel emails had
      words for a campaign hire ("the place is open again", "apply again");
      fixed in the final review (2026-12-03), with the Hiring board and the
      hire's breadcrumbs.
- [ ] Rate card: the sidebar's Requests links show no count of waiting
      requests (the bell and the page do). Add a badge if creators miss them.
- [ ] Rate card: saving the About form while a card exists doesn't ignore the
      typed starting rate on the server (the trigger overwrites it on the next
      line change, and the field is read-only in the UI). Guard it in
      `saveAboutAction` if it ever matters.
- [ ] Rate card ideas left out: "brands I won't work with", bundles (a price
      for several lines together), counter-offers on a request, a creator
      editing a pending request's quantity, and per-click lines.
- [ ] Hub ideas left out of the 2026-12-03 redesign: a verified badge, link
      thumbnails, and a way to open the Hype checkout without JavaScript. (The
      work gallery was built 2026-12-18 as the Work section.)
- [ ] Work section (2026-12-18): the gallery reuses the marketplace profile's
      grid and lightbox, which use the app's tokens, not the Hub theme's
      `--hub-*` colours; check it on every theme (and a creator's own colours)
      at 390px and restyle if a theme clashes. Post links on the Hub are an
      opt-in switch (off by default); no view or like counts are shown
      (self-reported figures). **Not seen in a
      browser yet:** the long-running dev server held the old `HUB_SECTIONS`
      until restarted.
- [ ] Link thumbnails (2026-12-04): TikTok pages give servers no preview
  picture, so TikTok links keep their icon; a connected account (API) would
  be the way. When a creator removes their last link, its picture file stays
  in storage until they add a link again (the clean-up finds their folder
  through their links). A creator can't hide one link's picture yet.
- [ ] **You: look at the redesigned Hub** at 390px on a real phone (the
      header, the coloured icons, the floating Hype button and its sheet).
      Brand marks are Simple Icons 16.39.0 (CC0) in
      `src/components/hub/brand-marks.ts`.
- [ ] **Paystack VAT and the Hype surcharge (checked 2026-12-16).** "Pass
      transaction fees to customers" is off in Paystack (it was on for the
      26 Nov hire payment, which collected ₦5,685.28 for ₦5,500). It must stay
      off: it is one switch for the whole account, Hypes need the exact quoted
      amount, and with it on the extra goes to the business wallet while we
      still pay the charge. Two live bank-transfer payments (₦509, fee ₦7.64;
      ₦5,685.28, fee ₦185.28) and the daily reconciliation (difference none,
      6–15 Dec) show Paystack charging 1.5% (+₦100 from ₦2,500) with **no 7.5%
      VAT on top**; `paystackCharge()` in `src/lib/fees.ts` and `hype_charge()`
      in the database add it, so the fan's "card processing" line is a little
      above the real charge (₦9 against ₦7.64 on ₦500; ₦929 against ₦864 on
      ₦50,000) and the planning profit figures in CLAUDE.md §6.4 are about ₦66
      low per ₦50,000 hire. Once a few live **card** Hypes have been paid and
      show the same, drop the VAT term (TypeScript, a new migration for
      `hype_charge()`, the tests that pin them) so the line matches the real
      charge. Until then it is a cushion against an unobserved card fee.

## 22. Campaign results, UGC and clipping (2026-12-10)

- [x] A tracked link on fixed-price hires, so clicks are measured by us and
      not only reported (design `docs/superpowers/specs/2026-12-16-fixed-price-tracked-links-design.md`).
      Built and merged (PR #59, 2026-12-16): the destination field, the link, counting,
      the business section, the creator's link and the results CSV columns
      (`Tracked clicks`, `Tracked clicks source`). Migrations `20261216100000`–`20261216100600`
      are on the live project. Browser check done.
- [x] Required content style on campaigns (seven options, locked on submit), shown on
      the campaign pages and filterable in browse (PR #59, 2026-12-16).
- [x] Filters apply as they are chosen; search applies after a 400ms pause. No submit
      buttons on data filters (PR #59, 2026-12-16).
- [x] Read views from connected accounts into the results table: built for
      TikTok (2026-12-11); YouTube and Instagram follow with piece 3 (§18).
- [x] UGC creator campaigns, fixed price (built on branch `ugc-campaigns`,
      2026-12-19/20, merged to main in PR #68 (2026-12-20) and on the live project from the same day; design
      `docs/superpowers/specs/2026-12-19-ugc-campaigns-design.md`; how it works in
      CLAUDE.md §5; open items in §24 below). Checked on 2026-12-19: `npm run typecheck` and
      `npm run lint` clean, `npm test` 1388/1388, pgTAP full suite 91 files / 3803 tests pass,
      `scripts/money-race.mjs` 46/46 scenarios pass (throwaway local stack), and a browser
      pass at 1280px and 390px of the whole journey (create and submit, admin approval,
      `/ugc` only, apply with the agreement, hire, pay, start, deliver, send back,
      resubmit, accept, wallet and licence on both sides, results panel; influencer
      browse, campaign and hire pages unchanged). See §24 for what was not covered.
      Nothing was run against Paystack, Web Risk, URLhaus, TikTok or the live project.
- [ ] Pay-per-view clipping (reference: vyro.com), now "Project 2" in the UGC
      design (§12 there): researched, not built. It needs a pooled or per-creator
      budget, per-clip submissions and trusted view counts (connected accounts,
      §18), and it **adds money code**, so it needs its own design, pgTAP and race tests.

## 23. Verified domains (2026-12-19)

- [ ] Not seen in a browser or run against real DNS: add a domain on `/account#websites`, add the TXT record at a real domain, "Check now", then submit a campaign linking to it.
- [ ] Existing live campaigns with platform links (Instagram, Linktree, shop subdomains) keep running; only campaigns submitted from now on are checked. Decide whether to review the live ones.
- [ ] Google Safe Browsing check on destination links (follow-on).
- [ ] Confirm the bumpa.shop and selar.co hosts in `destination_on_platform()` against real store links; add other platforms businesses use (a new migration changes the list).
- [ ] Check the creator's "Verified website" badge in a browser (per-click card and the new Link card on fixed-price campaigns).
- [ ] Owner: get an abuse.ch Auth-Key (auth.abuse.ch) and set `ABUSECH_AUTH_KEY`, and check abuse.ch's terms: its API page says commercial or for-profit use "may require a paid subscription" (Spamhaus's commercial API). The request and response shapes come from abuse.ch's API page and have never been run against the live service.
- [ ] Owner: create a Google Cloud project, enable the Web Risk API, set `WEB_RISK_API_KEY` (not run against the real service; until then every link is "not scanned" and campaigns with links wait for an admin). Free for the first 100,000 lookups a month.
- [ ] Links are scanned at submit only: a link whose page changes later isn't rescanned, and the attached links of a live campaign aren't either.
- [ ] Privacy copy / help text for the TXT record, with a plain "send this to whoever manages your domain" explanation.

## 24. UGC campaigns (2026-12-19)

Merged to main in PR #68 (2026-12-20). Migrations `20261220100050`–`20261220100800` are on the live project. What is still open is below.

### Before it ships to the live project (owner)
- [x] Pushed 2026-12-20: the nine migrations `20261220100050`–`20261220100800` are on the hosted project, after a dry run and owner approval.
- [ ] Legal review of the licence wording and the items in the design's §11 (nothing in code decides these): copyright formalities for a licence versus an assignment and whether an in-app tick is a sufficient written record; personality, voice and image use in ads (and by other creators, for amplify) and Nigeria Data Protection Act implications for likeness and people shown in the content; advertising disclosure for sponsored content; whether paid-ad use (whitelisting, partnership ads) needs terms beyond the tick; licence start for splits and refunds (today: none unless an admin's written reason says use may continue); minors. Until then the copy says what was ticked and when each side accepted, and nothing about legal effect. Add a link to the lawyer-reviewed text on the agreement card when one exists.
- [ ] Owner: set `WEB_RISK_API_KEY` and `ABUSECH_AUTH_KEY` (§23). Without them every delivered UGC link shows "Not scanned" to the business, and sample links are never scanned either.
- [ ] Mention UGC on the audience pages and the home page (deliberately left off the branch; UGC is live).
- [ ] If a Content-Security-Policy is ever added, its `frame-src` must list `https://www.youtube.com https://player.vimeo.com https://drive.google.com` (the delivery previews; `docs/PROVIDERS.md`). There is none today.

### Not seen or not run
- [ ] Not checked in a browser (the final pass paid hires through the real money functions in the database, so the Paystack checkout and the pay page after hiring were not re-seen; the pay page's amounts were seen in the task 10 pass): keyboard and screen-reader use of the UGC pages; the skeleton fallbacks (they stream too fast to catch); a non-qualifying creator on a UGC job; an empty `/ugc`; removing filter chips; a rating average from three or more raters on the UGC applicants and results screens; card payment through Paystack (hires were funded through the real money functions in the database); shortlist and pass on a UGC applicant; auto-release of a UGC hire; the creator and business dispute pages for a UGC hire (only the admin's was seen); a UGC hire with a split settlement in the results panel; the admin's results view; saving an influencer campaign after editing one in the same session.
- [ ] A scanner's "unsafe" answer on a real delivered link (the refusal wording is code-reviewed only); real Drive playback of a private file.

### Known gaps and polish
- [x] **Agreement immutability** (final review, migration `20261220100800`): `usage_agreements` is append-only for every role (triggers like the ledger's, `service_role` update, delete and truncate revoked). A cascade from a deleted application is refused too, which is intended: an application with an agreement can't be deleted anyway. `application_samples` is left mutable (a re-apply replaces it).
- [ ] **Sample links aren't link-scanned**, and the database accepts any https URL (up to 500 characters) if `apply_to_ugc_campaign()` is called by hand; the host allow-list and the credentials check are in TypeScript (`parseSampleLinks`). Either check the host in the database or scan samples best effort like deliveries.
- [ ] **The delivery rules (count, hosts, scan) are in the server action only**, by design (spec §7), so a direct `submit_work()` call skips them. The business still reviews every submission. Move them into the database if that ever matters.
- [ ] **A creator can swap or delete a file after delivery.** The submit form asks them to keep each file at its link until the business has reviewed it, and the business is told to download a copy; neither is enforceable. Direct upload to object storage (option B in the design, Cloudflare R2 a candidate behind `src/lib/storage.ts`, with `docs/PROVIDERS.md` updated in the same change) is the fix when volume justifies it.
- [ ] **A malformed agreement shows the generic error page** on the business's hire page and the admin's dispute page (the creator's page has its own message and the submit action refuses). An admin can't open that dispute. Render those pages without the agreement card and a notice, using `readHireAgreement()`.
- [ ] **UGC reference attachments are not in the form.** The influencer builder's links, PDF and images aren't offered on a UGC brief (the spec mentions them, no task built them); businesses describe references in the brief text. Add them to `ugc-campaign-form.tsx` using the existing attachment actions.
- [ ] **`/ugc` filters:** language and content-format filters and a sort need another `list_open_campaigns()` signature change (filtering in TypeScript would break paging). Today it has search, niche and content style.
- [ ] **Navigation:** the sidebar and top bar still highlight "Campaigns" (and say "Find campaigns") on a UGC job page (`/campaigns/<id>`), and "UGC jobs" shares the Campaigns icon.
- [ ] UGC campaigns that are open or paused have no live-edit form (drafts only); a business that wants to change wording after listing can't yet.
- [ ] **Edit "creators also post it" on a rehire offer.** A content offer carries the source campaign's `post_on` as it was (hidden fields, shown in the form's usage summary); `RightsFields` hides the choice for it (`showPostOn={false}`) because the offer action doesn't offer it as an edit. Show the choice on the offer form when a business should be able to add or drop the posting duty for the new job. Until then an offer from a hire whose campaign asked creators to post asks them again; a business that doesn't want that sends a new campaign instead.
- [ ] A long UGC title truncates beside the type chip and status in the business's campaign list at 390px; the new-campaign picker skeleton has three columns where the page has two.
- [ ] Results panel wording: a split-dispute release counts as "approved" so cost per deliverable is understated (say "including partial releases from a dispute"); "Released to creators, before our fee" should say it excludes our fees on both sides; hires refunded or cancelled aren't counted (say so); "delivered" can read "3 of 2" if a creator sends extra links; the skeleton appears for a UGC campaign with no paid hire and then disappears; a summary read failure goes to the error boundary rather than hiding the panel.
- [ ] Small form follow-ups: focus after a refused save doesn't reach checkbox-group errors; the sample caption error doesn't say which of the three rows; error paragraphs lack `role="alert"`; "Reposting by other creators" is hard-coded in the rights fields and in `rightsSummary()` (share one constant); content style is optional for UGC but required for influencer campaigns (confirm intended); the sidebar spend ignores `MAX_PRICE_NAIRA`.
- [ ] **No unit tests for the UGC branches of `applyAction` and `submitWorkAction`** (the refusal of a new UGC application on the plain form, the fail-closed malformed-agreement path, the delivery rules). They were exercised by hand and by the database tests only.
- [ ] The apply form's terms checkbox is `aria-required` but has no native `required`, so a browser doesn't stop an unticked submit before the server answers (the server and the database refuse it either way). Decide whether to add `required`.
- [ ] The licence line for a lapsed unpaid hire says "No licence: the work was not released in full", which reads oddly when no work was done; a separate line for a hire that was never paid would be clearer.
- [x] Admin queue: a UGC campaign whose terms fail to load now logs the error code and the row says "Terms couldn’t load; open the campaign to read them."
- [x] `save_campaign_draft()` on a UGC campaign (final review, migration `20261220100800`): the function itself still doesn't refuse, but `saveCampaignAction` and `liveEditAction` refuse a UGC campaign id, and the database refuses the fields that would break a delivery (`campaigns_ugc_shape_check`, no platform or deliverable rows). Attachments set through `set_campaign_attachments()` on a UGC draft are not blocked in the database (they only send the campaign to review).
- [x] Formatting of `src/lib/ugc.ts`, `src/lib/ugc.test.ts` and the branch's lines in `src/lib/campaign.ts` (final review, own commit). `campaign.ts` still has older lines prettier would change; they were left alone.

### Later projects (design §12)
- [ ] **Phase 2 of UGC:** a UGC section in the Hub's Work section and a UGC filter in Find creators; invitations; structured rate counter-offers; priced add-ons (ads usage, raw footage, rush, extra revisions) and licence extensions; per-deliverable approval; recurring monthly work; rate-card UGC lines; a UGC-only creator path with no platform; direct upload (see above); a CSV of UGC results.
- [ ] **Project 2, pay per 1,000 views** (see §22): a third `payment_model` modelled on per-click. Prerequisite: connected-account views proven against the real TikTok service (§18).
- [x] **Project 3a, work with them again:** built as direct offers to one creator (§27). Still open: invited creators on a draft copied from the old campaign, and optional invite-only visibility (touches listing and access checks, so security tests).
- [ ] **Project 3b, amplify:** several creators post an existing winning piece, allowed only when the source hire's frozen agreement has `rights_repost_by_others`, an unexpired licence and the right territory. Needs the legal review above and a test of platform duplicate-content behaviour with a few creators first.
- [ ] Revisit with real data: the "No end date" rights option (do creators avoid those jobs?), "no licence on a split by default", and whether the 12-month default is right.

## 25. Security audit follow-ups (2026-12-19)

From the application security audit. Click fraud and framing are fixed on branch `security-click-fraud-and-headers`; the rest is open.

- [ ] Before the click-network limit goes live, apply `20261220100000` before the app deploys (the app sends `network_hash`; the database ignores a missing one, but a database without the new argument would reject it). Existing clicks have no network hash and are never counted against one.
- [ ] Watch `network_limit` in the click dashboards after launch: if real creators lose clicks (many phones behind one address), raise `per_network_limit` in `record_click()` (a new migration).
- [ ] Click fraud from many addresses (proxies, a botnet) isn't stopped by a per-network limit. Ideas, none built: a per-link billable-click velocity flag for admins, and "many different user agents from one network" on the dispute page.
- [ ] Content-Security-Policy `script-src`: Google Tag Manager and Dojah's widget load scripts, so add nonces and run it report-only first. Then `form-action`, only after checking the Paystack hand-off (browsers also apply it to redirects after a form).
- [ ] Permissions-Policy: leave the camera and location alone until Dojah's widget is settled (it runs on our own page).
- [ ] Hosted Supabase Auth: captcha on sign-up, sign-in and reset (Turnstile or hCaptcha), minimum password 10+ with `password_requirements`, exact production redirect URLs. `supabase/config.toml` carries local values; don't `config push` it as it is.
- [ ] Anonymous RPCs `report_creator()` and `handle_availability()` skip the app's rate limits when called through the Data API directly: move them behind service-role wrappers called from the rate-limited actions.
- [ ] Hub view and link-click counts are forgeable by changing the User-Agent (`hubVisitorHash`): rate-limit `/api/hub/view` per address.
- [ ] Delete `cray-signing-key.pem` and `.pub.pem` from the repo folder (ignored and never committed; a leftover from the dropped Cray integration).
- [ ] Drop the unused `waitlist` INSERT policy (`with check (true)`).
- [ ] Run `npm audit` (sends package names to the registry; get the owner's OK).

## 26. Media uploads and Cloudflare R2 (2026-12-22)

Built on branch `media-uploads`, merged to main in PR #70 and #71 (2026-12-22/23) (design `docs/superpowers/specs/2026-12-22-media-uploads-design.md`, plan `docs/superpowers/plans/2026-12-22-media-uploads.md`, infrastructure plan `docs/cloudflare-migration.md`). **Nothing has run against R2, and the new screens have not been seen in a browser**: the migrations are on the live project (checked 2026-12-23 in the migration table).

- [x] Migrations `20261222100000`–`20261222100600` are on the live project (checked 2026-12-23).
- [ ] Regenerate `src/types/database.ts`; it was edited by hand for these migrations.
- [ ] Create the R2 buckets, the API token, the custom domain `media.pitchype.com` and the browser upload rules (CORS: `PUT` from the site's origins, header `content-type`) by hand (`docs/cloudflare-migration.md` §5), set the `R2_*` variables, then look at one upload and one download with `STORAGE_PROVIDER=r2` on a preview deploy before production.
- [ ] Run `scripts/find-orphan-media.mjs` now and then (read only; 2026-12-23: 0 orphans of 21 objects). It only reports; deleting what it finds needs its own go-ahead. A failed object delete after a removal is logged as a count and not retried.
- [ ] Copy the existing Supabase objects to R2 and check every one: `scripts/copy-storage-to-r2.mjs` is written (dry run by default, `--apply`, `--verify`; never overwrites or deletes) but **has not been run against real Supabase or R2**. Deleting anything from Supabase Storage needs its own written approval.
- [ ] Remove the Supabase driver and `STORAGE_PROVIDER` once everything is on R2 (`src/lib/object-store-supabase.ts`, the switch in `object-store-select.ts`), and update `docs/PROVIDERS.md`.
- [ ] Browser walk-through at 390 px and desktop: banner and video on the campaign form, a 5 MB, an 18 MB and a 21 MB video, a renamed text file; the submit form on both kinds of hire; the business, creator and admin views; the logo on the account page; an iPhone `.mov` in desktop Chrome (the download fallback).
- [ ] Retention words check with the owner: the notices say videos are removed 90 days after the work ends, with a warning 14 days before; the creator and the business both get it.
- [ ] Per-deliverable approval, hosted video above 20 MB, transcoding and thumbnails are not built. A paid tier that keeps media longer changes `MEDIA_RETENTION_DAYS` (`src/lib/media.ts`) and the retention functions' `retention_days` argument.
- [ ] The creator-facing campaign list cards do not show the business logo or banner (the card files have unreviewed changes of the owner's on this branch's base).
- [ ] DNS to Cloudflare, and the proxy decisions in `docs/cloudflare-migration.md` §3 and §6, need the owner's explicit approval. Do not change nameservers before the email records are copied across.

## 27. Rehire offers (2026-12-20)

Merged to main in PR #72 (2026-12-23). Migrations `20261221100000`–`20261221100300` are on the live project since 2026-12-23. Design `docs/superpowers/specs/2026-12-20-rehire-offers-design.md`.

### Before it ships to the live project (owner)
- [x] Pushed 2026-12-23, after a dry run, a full schema and data dump, and owner approval. No existing money function changes; `campaigns.source` is widened to allow `rehire`.
- [x] **Checked the TEMP privilege on the hosted database (2026-12-23: `postgres`, `authenticated` and `anon` all have it).** Before the first content (UGC) offer: `send_rehire_offer()` validates a content offer's terms by inserting them into a temporary table (`rehire_terms_trial`), which needs the `postgres` role to have TEMP on the database. A local dry run can't show it. Run `select has_database_privilege('postgres', current_database(), 'TEMP')` on the hosted database, or send one content offer there and watch for `offer_terms_invalid`. Influencer offers don't use the table.

### Not covered
- [ ] **Business standing is not checked when the creator accepts** beyond suspension (a business under a strike pause can still be accepted into a hire). This matches the rate card and `start_payment()`, which don't check it either; the business has 48 hours to pay and can't send new offers while paused.
- [ ] **Content-brief extras are carried, not editable, in the rehire form:** format, length, usage platforms, talking points, dos and don'ts, script, languages, equipment note and samples are copied from the old campaign and shown read-only. Editing them needs the UGC form's `PointsField` and `PillChecks` exported from `ugc-campaign-form.tsx`. Rights, product, objective, deliverables per creator, price, dates and the brief are editable.
- [ ] **Invite-only campaigns and offers to several creators stay open** (Project 3a's other half in §24): a draft copied from an old campaign with invited creators, and visibility limited to them.
- [ ] **Skip locked can refuse a send for a moment.** Since `20261221100300` the lapse skips an expired offer that an answer or the daily lapse has locked, so a send to the same creator can refuse `open_offer_exists` or `offer_limit_reached` until that finishes; retrying works.
- [ ] **Money-race scenario 50 is weak:** it is a copy of rate-card scenario 39 and doesn't race accepting an offer just before it expires against the daily lapse.
- [ ] The header comment of `20261221100200` about the database "aborts one of the two" is out of date; `20261221100300`'s header supersedes it (an applied migration isn't edited).
- [ ] **A joined-terms false positive in the contact-detail check:** several short terms of a content offer are joined with spaces before the check, so words that happen to read as a number or address across two fields can be refused. Rare; the message asks the business to reword.
- [ ] The rate card has the same instance of the accept-against-send-at-expiry lock order that `20261221100300` fixed for rehire offers (`lapse_rate_requests()` and `send_rate_request()`); race scenario 39 doesn't reach it. Apply the same `skip locked` change in a new migration if it ever shows.
- [ ] **UGC `usage_platforms` and `languages` are bounded by count only** at send: no length or value limit in the database. A business calling the RPC directly can freeze long strings into an offer the creator reads (contact details are still refused). Consider a length check in a later migration.
- [ ] **`my_rehire_offers()` has no limit** and returns the creator's handle and photo even after an admin hides the creator.
- [ ] **Test gaps:** no positive `auto_released` source-hire case, no paused-business case and no identity-gate-on case.
- [ ] Not seen in a browser: the business's offer form at 390px with a long content brief, the creator's accept with identity checks switched on, the skeleton fallbacks, and card payment of a rehire hire through Paystack (the hire was funded through the real money functions only).

## 28. Approval before posting (2026-12-21)

Merged to main in PR #72 (2026-12-23), after `rehire-offers`. Migrations `20261223100000`–`20261223100800` are on the live project since 2026-12-23 (renumbered from `20261222100000`–`100700` in `496fb1e`). Design `docs/superpowers/specs/2026-12-20-post-approval-design.md`; plan `docs/superpowers/plans/2026-12-20-post-approval.md`.

### Before it ships to the live project (owner)
- [x] Pushed 2026-12-23 in this order (rehire first, then these nine), after a dry run, a full dump and owner approval. No existing money function changes (CLAUDE.md §5, "Approval before posting").
- [ ] Owner question: the switch is offered on **any** UGC campaign (builder and rehire offers), but the spec (§2) says "UGC campaigns that require posting". Keep it on every UGC campaign, or show it only when "creators also post it" is ticked?
- [ ] Not seen in a browser by the reviewers: only the implementers' own checks at 1280px and 390px for the draft screens (creator form, business review, admin list, "Needs you" row), the switch on the campaign, UGC, request and rehire forms, and the four UGC submit combinations.

### Not built
- [ ] **The ₦500 referral bonus** (design §2).
- [ ] **Enforcing disclosure labels** (TikTok commercial content, Instagram paid partnership): the brief can ask; nothing verifies it.
- [ ] **Editing or withdrawing a sent draft**; a new draft after the final submission; hosted video (drafts are links to a hosted file).
- [ ] **Drafts on pay-per-click campaigns** (the database refuses the switch there).
- [ ] **Edit "creators also post it" on a rehire offer:** see §24 (an offer copies the source campaign's `post_on`; not repeated here).

### Known gaps and polish (from the task reviews, not fixed)
- [ ] (Task 2) The host help string is written twice (`drafts.ts` and `ugc.ts` `checkDeliverableLinks`); the change-reason limits 3 and 500 are hard-coded in `drafts.ts`; no tests for an emoji caption or for links that differ only by case or a trailing slash.
- [ ] (Task 8) The reasons-list filter block is copied three times (`notifications.ts`, and twice in `notification-email-copy.ts`); the bell says "Answer by <date>" without "(Lagos time)"; the reminder's subject is fixed to "1 day left" while the job sends it at 2 days or less (a reminder sent at 2 days, never earlier, is still worded as 1 day).
- [ ] (Task 1) `post_drafts_reasons_check` accepts a non-`changes_requested` row with an empty or over-long reasons array (false = false); the functions never write one, and a direct caller has no grant. Missing tests: payment model changed to per click while the switch is on, and a direct insert of `drafts_required` (the column grant refuses it, 42501); `service_role` keeps the usual column UPDATE (server only).
- [ ] (Task 3) `hire_post_drafts()` returns `decided_by` to the creator (harmless); a same-instant answer race maps to `draft_decided`, which the action re-reads; a TikTok draft link is accepted by the database by design (no host allow-list in SQL; the action's allow-list and scan are the check), and a direct caller of `submit_post_draft()` could store any https link: the business sees it as "Open link" with its real host.
- [ ] (Task 4) No pgTAP test for the per-draft failure path (the TypeScript side has one).
- [ ] (Task 5) A few loose single-word regexes remain in the refusals and drafts tests (`/approved/`, `/sent back/`, `/ended/`); two exported pure helpers answer one small decision; `scanSubmittedLinks` runs before the database authorises the call (bounded to 10 an hour, as on the UGC path).
- [ ] (Task 6) The influencer edit page shows a refused switch twice (callout and under the field); `DraftsField`'s `aria-describedby` doesn't point at the error's id; no TypeScript test that old card JSON without `drafts_required` reads false; the string "Creators send a draft for approval before they post" is retyped next to `DRAFT_CREATOR_TERM`; a campaign saved as per click clears the switch before the save, so a failed save leaves it off (harmless).
- [ ] (Task 7) The business hire page says "creator sends you a draft... no draft yet" even on a cancelled, withdrawn or settled hire (show it only while in progress or earlier); `docs/DESIGN_SYSTEM.md`'s `DraftForm` row documents only one of its callout titles; the business home's draft row uses `formatDateTime` with no "Lagos time" label (confirm it is Lagos-based).
- [x] (Task 9, done in the final-review fixes: now "Creator also posts on …") "You also post it on …" was creator-voiced but shows to business and admin readers and joins into the /ugc card's "Rights:" list with a capital "You"; consider neutral wording ("Also posted on TikTok") or render it outside "Rights:".
- [ ] (Task 10) The flagged-live-link refusal says "send a clean copy"; if the drafts read fails on the business page of a live-post job, every link reads "Piece" (display only); the creator's page lists the file and live links together without a "Live posts" label.
- [ ] (Task 11) `DraftsField` is controlled: after a refused native `<form action>` React 19 resets the form, so it shows unticked while its state stays ticked, and a resend would drop the switch. The campaign builders submit by hand and are unaffected; the request and rehire forms work around it with a `key`. Smallest fix: key the export on `String(defaultChecked)` inside the component and drop both callers' keys. The rehire form's `RightsFields` checkboxes and deliverable selects may reset the same way after a refused send (not checked in a browser).
- [x] (Task 11) `post_drafts_requests_offers.test.sql` didn't assert that a UGC rehire offer's hidden campaign has `drafts_required = true` or that its hire is gated (done in the final-review fixes).
- [ ] (Task 12) `scripts/money-race.mjs` scenario 53 reaches both orders only by held-back calls of a few milliseconds, so on a very slow machine one order can go unseen (it prints a warning, not a failure). Scenarios 53–56 run on any local database; `RACE_DB_CONTAINER` points the script at a throwaway stack.

## 29. Click prices by niche (2026-12-25)

- [ ] Apply migration `20261225100000_click_prices.sql` to the live project **before** this code deploys (the campaign form reads `click_prices`).
- [ ] After deploying, check the starting values on `/admin/campaigns/click-prices` (general ₦50/₦100; finance, tech ₦100/₦200). They are a judgement, not data.
- [ ] Revisit the values once there are enough per-click hires to read real rates from.

## 30. The page of a closed campaign (2026-12-26)

- [ ] Apply migration `20261226100000_closed_campaign_page.sql` to the live project before this code deploys (after `20261225100000`).
- [ ] An applicant who was never hired sees no attachments on a closed campaign (`campaign_attachments()` needs a hire once it stops being open).
- [ ] "Your work" still links only open campaigns (`viewable` in the applications page), though applicants can now read closed ones.

## Done

- [x] Database migrations for Stages 1–3 pushed to the live project
      (2026-11-09), with the `profile-photos` bucket.
