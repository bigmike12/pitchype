# Engineering assessment and roadmap

Written 2026-12-12 against `main` at `a0447f5` (plus the YouTube design). It
follows the first assignment in the product vision: what exists, how solid it
is, and how to evolve it toward "Social Commerce Infrastructure for Africa"
without rebuilding it or building ahead of need.

## How this was done

I read the repository, migrations, CI configuration, route tree and the
provider docs, and counted what I could. I did not run the app, and nothing here
was exercised against live providers. Where a claim rests on notes from earlier
work rather than the code in front of me, it says so. Statuses:
**built and tested** (code and tests exist and pass in CI-style runs),
**built, never run against the provider** (tests use fakes), **partial**,
**not started**.

At commit `75dee0f`, the last code commit, `npm test` passed 1,284 tests and the
pgTAP suite 3,378 tests on a throwaway database. The newest migrations
(`20261211100000` to `20261211100500`, `20261212100000` and `20261212100100`) have not been applied to hosted Supabase.

## 1. What exists

| Area | Status | Notes |
|---|---|---|
| Repo and stack | Built | One Next.js 16 app (App Router, React 19), Supabase (Postgres, Auth, Storage, Realtime), Tailwind 4 and shadcn/Radix, Paystack, Resend, Dojah, PostHog, Vercel. About 88k lines of source (including 5.8k of generated database types) and 21k of unit tests, 678 files under `src`, 138 migrations, 76 pgTAP files, and 13 runtime dependencies. |
| Database | Built and tested | 71 tables, each with an explicit `enable row level security`; 115 migration files define `security definer` functions. CLAUDE.md requires `set search_path = ''` on them; I saw it used 500 times but didn't check each function. Money, settlement, escrow and ratings transitions are database functions. |
| Auth and authorization | Built | `src/lib/auth.ts` is the one boundary; `src/proxy.ts` redirects; RLS and role checks inside functions decide access. One role per account. Service-role client is used only in `src/lib/db/*` and `src/lib/storage.ts`. |
| Business onboarding and verification | Built; identity switched off | Onboarding steps exist. Dojah NIN/CAC checks are built and tested but turned off by an admin switch, and have never run against Dojah's sandbox. |
| Creator onboarding and verification | Built | Handle-first sign-up, bio-code verification by an admin, follower ranges, optional identity step (off). Since 2026-12-12 on branch `social-connect`: a matching connected TikTok or YouTube account also verifies the handle (built, never run against either provider). |
| Creator profiles and discovery | Built | Public directory, portfolio, rate card, Creator Hub on its own domain, audience checks and a low-views flag, filters, ratings. |
| Campaign lifecycle and applications | Built and tested | Fixed-price and pay-per-click campaigns, checkpoints, attachments, first-campaign review, applications with proposed prices or rates, approval at a locked rate. |
| Messaging | Built | Realtime chat, contact-detail blocking, strikes, blocks. |
| Money | Built, test mode only | Append-only ledger, escrow, 48-hour pay window, 7-day review and auto-release, disputes, refunds to a business wallet, payouts approved by an admin, daily reconciliation. Paystack only. The compliance question about holding funds is still open. |
| Creator monetization | Partial | Hype (fan tips) and the rate card are built. No affiliate, storefront, discount codes or earnings dashboard. |
| Social integrations | Partial | TikTok connect is built and merged but has never run against TikTok and its app review isn't started. YouTube connect is built (2026-12-12, on branch `social-connect`, not merged) on generic social figures, with verification by connecting; it has never run against Google, its OAuth verification isn't started, and nothing has been seen in a browser. Instagram isn't started. Creators' other platforms are self-reported handles and bio-code verification. |
| Admin | Built | One page per job: campaigns, disputes, verification, standing, reports, feedback, identity, home creators, money (escrow, payouts, ledger, reconciliation, Hype). |
| Analytics and reporting | Partial | Admin overview counts; per-campaign results table and CSV (self-reported plus connected figures); click dashboards for pay-per-click; Hub views and clicks. No business-wide analytics, no creator earnings or performance history screen. |
| External integrations | Built | Paystack, Resend, Dojah, PostHog, Google Tag Manager, TikTok, YouTube (built, unrun). `docs/PROVIDERS.md` lists each and how to replace it. |
| Testing | Strong for logic, thin for flows | 106 unit-test files, 76 pgTAP files, a manual race-test script. 5 Playwright specs, almost all public pages and the sign-up and email-link pages. |
| Deployment and monitoring | Partial | GitHub Actions run lint, types, unit tests, `npm audit`, build, pgTAP and Playwright. Seven daily Vercel crons. PostHog receives server errors and failed cron steps. |

## 2. Fully implemented, partly implemented, planned

**Fully implemented (code and tests):** the marketplace core, escrow and ledger,
disputes, checkpoints, per-click campaigns, the Hub with Hype, the rate card,
ratings, audience checks, moderation, notifications and email.

**Partly implemented:** social integrations (TikTok and YouTube built, neither proven against its provider), analytics
(per campaign only), creator monetization beyond Hype, verification (identity
built but off).

**Planned, not implemented:** Instagram connect,
clicks per 1,000 followers (piece 4), affiliate links and commissions, product
catalogs, storefronts, business teams, sales attribution, e-commerce
integrations, AI features, multiple currencies or markets.

## 3. Strengths to protect

1. **Money correctness is enforced in the database.** An append-only ledger with
   balanced groups, locks taken in one order, idempotent webhooks and
   settlement, and tests that race the functions. This is the hardest thing to
   retrofit and it is done.
2. **Default-deny RLS on every table**, with writes through functions, not
   direct table access.
3. **Boundaries exist where replacing a provider is realistic:** `lib/db/*`,
   `lib/auth.ts`, `lib/paystack.ts`, `lib/dojah.ts`, `lib/tiktok.ts`,
   `lib/resend.ts`, each listed in `docs/PROVIDERS.md`.
4. **A working discipline of design, plan, review and tests**, with migrations
   as the only way to change the schema and CI applying every migration from
   scratch.
5. **Restraint.** The code mostly avoids frameworks and speculative layers.

## 4. Architectural limitations against the vision

These are the places where today's design would make a future requirement
expensive. None needs fixing today; each needs a decision before more is built
on top of it.

1. **A business is one person.** `campaigns.business_id` references
   `business_profiles.user_id`, and RLS across campaigns, applications, hires,
   wallets and chat keys off that user. Pillar 4's teams and agencies mean
   moving ownership to an organisation with members. That touches RLS and the
   money functions' ownership checks. It is cheapest to decide before new
   business-owned tables (catalogs, affiliate programs) are added, because each
   adds another table keyed to the user.
2. **Social connect is TikTok-shaped in a few places.** The tables are mostly
   generic (`social_connections.platform`, `audience_checks`,
   `post_metric_snapshots.platform`), but:
   - `social_connections` has `check (platform = 'tiktok')`;
   - `record_post_snapshots()` hard-codes `'tiktok'` (both its connection lookup
     and the platform it stores);
   - a found post row must carry **all four counts** (views, likes, comments,
     shares). YouTube's API has no share count, so a YouTube row can't be
     stored as the constraint stands. Instagram will differ again;
   - link parsing, the reader and the results rules (`allTikTokRead`) are
     TikTok functions, not per-platform ones.
3. **Compensation models stop at fixed price and per click.** `payment_model`
   extends cleanly, but `settle_money()` settles once per hire. Affiliate
   commission pays per sale over time, which is a different ledger pattern
   (many small credits, a clearing period, refunds of sales), not a new value in
   an enum.
4. **Tracked links belong to hires.** The click redirect and bot filtering are
   the closest thing to affiliate infrastructure, but `tracked_links` are made
   by `start_engagement()` for one hire. Affiliate links need links that exist
   without a hire.
5. **One currency, implied.** Amounts are `bigint` kobo and non-NGN payments are
   refused, but no money table has a currency column (CLAUDE.md §6 says it
   should; the code and the document disagree). Multi-market support will need
   one, and adding it now, defaulted to NGN, is a small migration; adding it
   later means touching a ledger that can't be updated.
6. **The ledger names its provider.** `ledger_entries.paystack_reference` and a
   `paystack` account exist in the core ledger. Adding a second payment provider
   means generalising these. The seam was deliberately left until a second
   provider exists (CLAUDE.md §2); this records the cost.
7. **Analytics are per campaign, and self-reported figures are per platform
   reports**, not per post. That is why connected figures replace a platform's
   figures only when every link on a hire was read. It is correct but limits
   what intelligence (pillar 5) can say until posts are read directly.

## 5. Technical debt

- **Large files:** `campaign-form.tsx` (1,433 lines), `notification-email-copy.ts`
  (1,325), `campaign.ts` (1,090), `db/money.ts` (879), `my-page/editor.tsx` (813).
  They work; they will be slow to change safely.
- **252 open items in `docs/TODO.md`**, 72 of them under money (Stage 6). Many
  are small, but none is triaged by severity, so a launch-blocking item can sit
  beside a polish item.
- **Local development state:** the `.claude/worktrees` directories make
  `npm run lint` fail locally, and the owner's local database lacks the newest
  migrations and carries leftover objects from an unmerged payments experiment
  (notes from earlier work, not re-verified).
- **An unmerged `cray-payments` branch** exists on the remote. `main` is
  Paystack-only. The decision to leave it unmerged should be written down so it
  isn't rediscovered.
- **The documents are large.** `CLAUDE.md` carries the product's rules and
  history together, which makes it accurate but long; the vision is not in the
  repo yet.

## 6. Security and reliability concerns

In order of concern. None is a known exploit; these are gaps against the
vision's own bar.

1. **Never exercised against real providers.** Paystack runs in test mode only;
   Dojah and TikTok have never been called. Webhook shapes, error codes and
   settlement behaviour are assumptions listed in `docs/TODO.md`. In particular
   my earlier notes say Paystack can settle collections to a bank account on its
   own, which would break the ledger's assumption that funds sit in the Paystack
   balance. This needs confirming in the dashboard before any real money moves.
2. **The compliance question about holding third-party funds is open**
   (CLAUDE.md §6). It is a business decision, not an engineering one, and it
   gates a real launch.
3. **No security headers or Content-Security-Policy** are set in the app
   (`next.config.ts`, `vercel.json`, `proxy.ts`). Vercel may add some at the
   edge; I did not check the deployed site. A baseline (frame, content-type,
   referrer, HSTS) is cheap; a CSP needs care because of Google Tag Manager.
4. **Money-race tests are manual.** `scripts/money-race.mjs` isn't in CI, so a
   concurrency regression in the money functions would pass CI.
5. **No authenticated end-to-end test.** Nothing in CI drives apply, hire, pay,
   submit, accept, wallet, payout in a browser. The vision asks for end-to-end
   coverage of significant features.
6. **Monitoring is thin.** PostHog gets server errors and failed cron steps.
   There is no uptime check, no client-side error report, no log retention
   plan, and 87 `console` calls. Cron jobs run once a day on Vercel and
   `send-emails` also depends on a Supabase `pg_cron` job; a silent failure in
   either is noticed only if someone looks.
7. **Cron jobs have no time budget.** `social-reads` could be cut off by the
   platform's function limit and repeatedly miss the same hires.
8. **Hosted state drifts from `main`** until someone applies migrations; the
   deployment steps in `docs/TODO.md` §2 are unticked, so I can't tell from the
   repo what is live.

## 7. How TikTok, YouTube and Instagram should fit together

This is the part of the assessment that decides the next build.

**What the vision needs from social connect.** Pillar 1 wants verified accounts
and audience statistics; pillar 2 wants campaign analytics; pillar 5 wants
performance history. All three read the same two kinds of fact, from any
platform: *an account's audience figures* and *a post's figures over time.*

**Recommended shape (small, not a framework):**

- **Pitchype-owned types, per-platform adapters.** Two plain types in app code,
  an account reading (followers, as-of time, source) and a post reading
  (platform, post id, url, views, likes, comments, shares, found), where every
  count is optional because platforms differ. Each platform file (`tiktok.ts`,
  `youtube.ts`, later `instagram.ts`) maps its provider's answers into them. The
  reading pipeline, the miss rule, the token refresh and the results display
  consume only these types. This is the normalisation the vision asks for.
- **Make the database generic once, now.** One migration that widens the
  platform check, makes post counts optional per platform (the current
  "all four counts" rule goes), and has `record_post_snapshots()` and
  `hire_post_figures()` take the platform from the row, not a constant.
  Because TikTok connect has never run in production, this is the cheapest
  moment to change it. Later it means migrating live rows.
- **Share the pipeline when the second platform lands, not the third.** CLAUDE.md
  says to extract at three uses. Here the boundary is a domain boundary (the
  vision names it), so define the shared types and the per-platform read
  functions now, and keep each platform's link parsing and API calls in its own
  file. Don't build an interface hierarchy or a plug-in registry.
- **One daily read job for all platforms,** with a time budget, so a slow
  platform can't starve the others.
- **Connect as proof of ownership (decided 2026-12-12, §9).** Today a creator must
  already have an admin-verified handle before connecting, and the connected
  account must match. For YouTube and Instagram, OAuth already proves the
  creator controls the account, so connecting could *be* verification and
  remove the admin step for those platforms. That changes a decided rule
  (CLAUDE.md §12, Stage 3), so it was the owner's call, and they agreed.
- **Instagram is the constrained one.** Professional accounts only, a Meta app
  review, and Reels as the one counted format. Treat it as its own design,
  after the shared shape is proven by YouTube.

**What not to do yet:** pull full account histories, build affiliate or
attribution data on the connects, or add a creator-data vendor. The figures we
read today serve pillars 1, 2 and 5 and nothing more is needed to start.

## 8. Phased roadmap

Each phase ends with something a person can use. Later phases are directions,
not commitments, and each gets its own design before any build.

**Phase 0: make Stage 1 real (now, mostly owner steps and small code)**
- Apply the pending migrations to hosted Supabase (dry run first); confirm what
  is deployed.
- Settle the compliance question and confirm Paystack's settlement setup.
- Start TikTok's app review; run the connect flow and post reads in the sandbox.
- Triage `docs/TODO.md` into launch-blocking, soon and later.
- Add the money race script to CI, one authenticated end-to-end test of the
  happy path (apply to hire to pay to submit to accept), baseline security
  headers, uptime and client-error reporting.
- Write the vision into the repo and point `CLAUDE.md` at it; reconcile the
  currency-column rule.

**Phase 1: social connect as a platform (next)**
- One migration to make social figures generic (§7), shared types, a daily job
  with a time budget.
- YouTube connect (its design is written), then Instagram.
- Connect-as-verification (decided, §9); show connected figures on the business hire
  page and the creator profile; an admin tool to release a connection.

**Phase 2: creator monetization (vision stage 2)**
- A creator earnings view over data that already exists (wallet, Hypes, hires).
- Affiliate links and discount codes: a design first. Needs links that don't
  belong to a hire, and a commission ledger pattern for many small credits.
- Storefronts as an extension of the Hub, only if affiliate proves demand.

**Phase 3: business infrastructure (vision stage 3)**
- Decide the business ownership model (organisation and members) **before** the
  catalog and affiliate tables are created, so they hang off the right owner.
- Minimal product catalog, creator-product matching, sales attribution through
  the tracked-link redirect, and one e-commerce integration chosen by real
  demand.

**Phase 4: marketing operating system (vision stage 4)**
- Intelligence over the post and account snapshots that Phase 1 collects:
  comparisons, recommendations, brief drafting where it solves a real task.
- Multi-currency and multi-market support (the currency column from Phase 0
  makes this a feature, not a rewrite), agency tools, external APIs.

## 9. Decisions (made 2026-12-12)

The owner asked me to go with my recommendations on all five. Two of them (2
and 5) I hadn't stated a recommendation for in the first draft; what I chose is
marked.

| # | Question | Decision | Cost if wrong |
|---|---|---|---|
| 1 | Make social figures generic before TikTok ships | **Yes.** One migration and shared types as in §7, done in the YouTube build. | A migration that has to be undone before anything ships; nothing live is affected. |
| 2 | Connect as verification | **Yes, on every platform that can connect, TikTok included** (my choice). A connection whose handle matches the profile verifies it; bio-code verification stays for X and for creators who don't connect. | The TikTok code that was built to require admin verification changes; a connection could verify a handle the admin would have refused (mitigated by one verified account per handle). |
| 3 | Business ownership model | **Decide it before any catalog or affiliate table is created** (Phase 3 gate). Nothing is changed now. | If a catalog table is added first, it has to be re-keyed later. |
| 4 | Currency column | **Add one, defaulted to NGN, in Phase 0,** as its own small plan, because it touches the ledger and payments (money-path tests required). | Money tables get a column nothing uses until a second currency exists. |
| 5 | The unmerged `cray-payments` branch | **Keep it as it is, and write down that it is unmerged on purpose** (my choice: the least destructive; nothing is deleted). | A stale branch stays on the remote until someone archives it. |

Where these land: 1 and 2 in the YouTube design (§5.5 to §5.7); 3 to 5 in
`docs/TODO.md` §18 as Phase 0 and Phase 3 items.

## 10. What I did not verify

The live deployment, hosted database state, Vercel settings, Paystack and Dojah
dashboards, response headers on the deployed site, and anything about
performance under load. Findings about these are gaps in my evidence, not
findings of absence.
