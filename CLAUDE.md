# CLAUDE.md — Pitchype

Guidance for Claude (and any engineer) working in this repository. Read it fully before making changes. When this file and the code disagree, say so and ask; don't silently pick one.

---

## 1. What Pitchype is

Pitchype is a two-sided marketplace, closer to Fiverr/Upwork than to a traditional influencer agency, connecting **businesses** with **micro and nano influencers** (primarily Nigeria/Africa first, Paystack-based payments).

Two ways work gets started:

1. **Campaign-led (influencers come to the work).** A business creates and publishes a campaign. Influencers browse and filter listed campaigns and apply to the ones they fit and qualify for.
2. **Influencer-led (business goes to the talent).** A business browses and filters the influencer pool, opens a chat, negotiates, and hires directly.

Both paths converge on the same thing: an **engagement** (one influencer doing one job for one business), protected by escrow.

### Core lifecycle (the happy path)

```
Business creates campaign → publishes (listed)
  → Influencer applies (optionally proposing a price)
  → Business is notified of the application
  → Business reviews, chats/negotiates if needed, approves N influencers (N = slots needed)
  → Business pays the agreed price (campaign default OR negotiated) → funds held in ESCROW
  → Influencer does the work
  → Influencer submits completion (with proof) → Business is notified
  → Business reviews the submission:
        ACCEPT → escrow released to influencer wallet (minus platform fee)
        DENY   → must give reason(s); influencer may resubmit or dispute
        NO RESPONSE for 7 days → AUTO-RELEASE escrow to influencer
  → Influencer requests payout from wallet → bank transfer
```

### Product principles (these shape code decisions)

- **Money safety is the product.** Businesses trust us because escrow is real; influencers trust us because auto-release is real. A bug in money flow is a Sev-1, always.
- **Both sides must win.** Don't add features that make one side's economics worse without a matching benefit to the other.
- **Fairness over cleverness in ranking.** Paid placement must always be visibly labelled (see §10).

---

## 2. Engineering philosophy (non-negotiable)

Simplicity, readability and maintainability take priority over abstraction and architectural sophistication. These rules apply to all new development and every refactor.

- **Build for today's requirements.** Solve the problem in front of you. Don't add speculative extension points, configuration options or generic frameworks for needs that don't exist yet.
- **Prefer the straightforward implementation.** Choose plain functions, direct data flow and explicit code over clever patterns, indirection or layers of wrappers.
- **Abstract only when it earns its place.** Extract shared code when there is real, repeated duplication (usually three or more uses) or a clear boundary that makes callers simpler. A little repetition costs less than the wrong abstraction.
- **Avoid new dependencies by default.** Use the platform, the framework and the libraries already in the project first. Add a package only when it replaces substantial, non-trivial code and is actively maintained.
- **Don't refactor to reduce line count.** The goal is clearer code, not shorter code. Don't collapse readable code into dense one-liners, long chains or premature helpers.
- **Preserve what works.** Keep existing abstractions that are useful and in use, and keep existing behaviour intact. A refactor must not drop functionality, edge-case handling or tests.
- **Justify complexity before adding it.** Before introducing a layer, pattern, dependency or generalisation, name the concrete problem it solves today and confirm that the benefit outweighs the cost of reading, testing and maintaining it. If you can't, leave it out.

### How this applies here, concretely

- No repository/service/factory/DI layers or interfaces "for flexibility". **Database access goes through plain functions in `lib/db/<domain>.ts`** (one file per domain; the only code that queries the database). Server Actions and route handlers call those functions, not the Supabase SDK. This is the one seam §2a needs, not a layer to grow.
- **One payment provider (Paystack).** Do not build a multi-processor abstraction. If a second provider is ever needed, introduce the seam then.
- **No state library by default.** Server Components + URL search params + local `useState` cover most needs. Add Zustand only if a specific piece of cross-component client state can't be handled otherwise, and say which one.
- **No Socket.io.** Supabase Realtime covers chat and live notifications.
- Prefer a `switch`/lookup object over a state-machine library for the status flows in §5.
- Don't add feature flags, plugin systems, or generic "providers" until a second real use exists.

### Where complexity IS justified (don't "simplify" these away)

Money handling, escrow state transitions, webhook idempotency, RLS policies and auto-release are deliberately explicit and defensive. Extra checks, transactions and tests here are not over-engineering. Simplicity means *clear*, not *unguarded*.

### 2a. Infrastructure portability (non-negotiable)

Start with Vercel and Supabase for speed, but keep the app movable to Docker or plain Node, self-hosted Postgres and another auth provider without a rewrite. Ship a maintainable product first; don't engineer for hypothetical scale.

- **Modular monolith.** One Next.js app. Business logic, data access, authentication, authorization and infrastructure live in separate modules. No microservices.
- **Business logic is provider-free.** Validation, domain rules and authorization decisions live in app code and never import a provider SDK. Provider SDKs are confined to boundary modules: `lib/db/*` (database), `lib/supabase/*` (clients), `lib/auth.ts` (from Stage 2), `lib/paystack.ts`, and the same for storage, email and jobs when they arrive.
- **Database portability.** Standard Postgres; every schema change is a version-controlled SQL migration. Keep business data out of Supabase-managed schemas (`auth`, `storage`) and avoid proprietary database features unless the benefit is named.
- **App-owned identities.** Use Supabase Auth, but business tables reference our own `users` table and id; the provider's user id is a separate column. Never build custom auth.
- **Deployment portability.** The app must run with `next build && next start` on any Node host (and in Docker). Configuration comes from environment variables. Scheduled jobs are plain route handlers or functions; Vercel Cron or `pg_cron` only triggers them.
- **Data ownership.** Schema, migrations, data and files must be exportable and restorable on independent infrastructure.
- **Document the seams.** `docs/PROVIDERS.md` lists every provider-specific dependency and how to replace it. Update it in the same change that adds or removes one.
- **Every abstraction earns its place.** A boundary module exists because replacing that provider is realistic. It is a set of plain functions, not an interface hierarchy; §2's simplicity rules still apply.

---

## 3. Tech stack (current defaults)

| Concern | Choice |
|---|---|
| Framework | Next.js (App Router) + TypeScript (strict) |
| Backend | Server Actions and Route Handlers in the Next app |
| Database / Auth / Storage / Realtime | Supabase (Postgres, Auth, Storage, Realtime) |
| Authorization | Postgres Row Level Security (RLS) + role checks server-side |
| Styling / UI | Tailwind CSS v4 + shadcn/ui (Radix primitives through `radix-ui`, set up in `components.json`), restyled to our tokens; Lucide icons; CSS-only motion (see §4a) |
| Payments | Paystack (charges, webhooks, transfers for payouts) |
| Identity checks | Dojah (hosted NIN + selfie widget for creators, unregistered business owners and registered businesses' directors, CAC lookup for registered businesses, sanctions/PEP screening); results arrive by signed webhook (§5, §7) |
| Email | Resend (transactional) |
| Connected accounts | TikTok's sign-in and Display API, optional: a creator connects their own account so we can read their follower count and video views, and the figures of the posts they submit on a hire (§5 "Connected accounts") |
| Visitor analytics | Google Analytics through Google Tag Manager, public pages only, after cookie consent (`components/analytics/analytics.tsx`; `NEXT_PUBLIC_GTM_ID`) |
| Deploy | Vercel, Frankfurt region next to the database; must also run on plain Node/Docker (§2a). Vercel Cron or Supabase `pg_cron` triggers scheduled jobs |

If you are about to use something not in this table, apply §2 first and tell the user.

### Known inconsistencies in the old README (do not copy them forward)

- Used `VITE_*` env vars in a Next.js app. Use `NEXT_PUBLIC_*` for browser-exposed values only.
- Listed both NotificationAPI and Resend for email. **Pick Resend** unless told otherwise.
- Listed Socket.io alongside Supabase Realtime. Use Realtime only.
- Listed "multi-processor payments". Paystack only.
- Marketing stats (50K creators, 300% ROI) were placeholders. **Never ship unverified statistics** in UI or copy.

---

## 4. Repository layout

Start small and let structure grow with real need. Suggested starting shape:

```
src/
  app/
    (marketing)/           public pages, influencer directory (SEO), contact/ (form emails the team inbox, nothing stored)
    (auth)/                login, signup, password reset (signed out)
    (onboarding)/          step-by-step profile setup (signed in, own shell)
    (portal)/              every signed-in page; its layout draws the sidebar shell once
      home/, account/      role home page, settings (any role)
      feedback/            businesses' and creators' feedback requests (private; admins triage on /admin/feedback)
      (business)/          campaigns, find creators, applications, hires, payments, inbox, requests (the rate-card requests a brand has sent)
      (influencer)/        browse campaigns, profile (with the rate-card editor), applications, jobs, requests (rate-card requests to accept or decline), wallet, inbox
      (admin)/             one page per job: alerts, standing, campaign review, verification, reports, feedback, hidden profiles; money (escrow, payouts, ledger, reconciliation); home page creators (the hero's four, picked by an admin)
    hub/                   the Creator Hub, served only on the hub domain (pitchype.me, `HUB_HOST`; `next.config.ts` rewrites that host's paths here, src/lib/hub-routing.ts): [handle]/ the public page and its report form, page.tsx the claim page, hype/return/ the Hype thank-you, l/[id]/ counted link clicks, robots/, sitemap/, llms.txt/ (the Hub's text for AI assistants) and opengraph-image.tsx (the claim card; `[handle]/opengraph-image.tsx` is each creator's card); on pitchype.com these 404
    auth/                  emailed links: confirm/ is a page with a button (the link is used only when it's pressed, so email scanners and previews can't spend it); finish/ repairs a session
    api/webhooks/paystack/ webhook endpoint (thin adapter; the decisions are in lib/payments.ts)
    api/webhooks/dojah/    Dojah webhook endpoint (thin adapter; `handleDojahWebhook` and `applyIdentityEvent` in lib/identity.ts)
    llms.txt/              route handler: the site's public pages and FAQ as plain text for AI assistants (built by src/lib/llms.ts from the site's own copy; robots.ts and sitemap.ts sit beside it)
    not-found.tsx, error.tsx, global-error.tsx   the 404 and error pages; (marketing) and (portal) have their own so the header or sidebar stays (components/ui/status-page.tsx, error-status.tsx)
    api/connect/tiktok/    the TikTok sign-in: start/ and callback/ (thin adapters; the decisions are in lib/connect-tiktok.ts)
    api/hub/view/          the Hub's page-view beacon (sendBeacon after load, so the cached page stays cached)
    api/cron/              scheduled jobs: expire-engagements, review-deadlines, settle-clicks, money-checks, send-emails, identity-checks, social-reads (bearer CRON_SECRET)
  components/
    ui/                    design-system components (Button, fields, …; shadcn/ui-based where a primitive is needed); see docs/DESIGN_SYSTEM.md
    brand/                 wordmark, product fragments, stickers, illustrations
    shells/                page layouts (auth, onboarding, portal)
    hub/                   the Hub page (hub-page.tsx, one component for the public page and the editor's preview), the Hype box and checkout, the handle field
    <feature>/             campaign, application, escrow, chat, wallet…
  lib/
    db/                    data access, one file per domain; the only code that queries the database (§2a)
    supabase/              server, browser, and admin clients
    auth.ts                auth boundary (from Stage 2; §2a)
    money.ts               formatting + integer math (see §6)
    fees.ts                fee, Paystack-charge and transfer-fee maths; mirrors the fee_config seed (§6.1)
    paystack.ts            thin fetch wrapper for the endpoints we use; the only file that calls Paystack
    dojah.ts               thin fetch wrapper for Dojah (CAC lookup, verification lookup, AML screening, webhook signature, widget keys); the only file that calls Dojah
    identity.ts            what a Dojah session means (`decideIdentityResult`, one pure decision function), the webhook handler, the daily backstop; identity-crypto.ts (keyed fingerprints of NIN), identity-names.ts (name and registration-number matching), identity-gate.ts (words around the gates), identity-queue.ts, company-types.ts
    screening.ts           sanctions/PEP screening once per person at their first payout request or first hire approval (§5)
    tiktok.ts              the only file that calls TikTok; connect-tiktok.ts, social-*.ts (token sealing and refresh, audience and post reads, profile card words) and post-readings.ts use it or its figures; db/social.ts is the only code that handles the sealed tokens, db/social-posts.ts the post figures
    payments.ts            what a verified Paystack answer means: funding, stranding, payout results, webhook decisions (§6.6)
    money-checks.ts        the daily job: settle stuck payouts, record a reconciliation run
    money-limits.ts        rate limits for bank checks and payout requests
    campaign-pdf.ts, campaign-image.ts   server-side checks and tidying of a campaign's PDF brief (`@cantoo/pdf-lib`) and reference images (`sharp`); shrink-image.ts (the browser's shrink step) lives here too, shared by profile and campaign uploads
    db/campaign-files.ts   rows for a campaign's links, PDF and images; the bytes are in storage.ts (bucket `campaign-files`)
    handles.ts             handle format and reserved words (mirrored in the database); db/handles.ts reserves them at sign-up
    hub.ts, hub-stats.ts   Hub themes, accents, sections and link checks; visitor hashing for views and clicks; db/hub.ts reads and saves a Hub
    hub-seo.ts             the Hub page's search description and its structured data (schema.org ProfilePage), drawn from what the page shows
    rate-card.ts           the rate card's pure rules: line and request checks, the fee preview, expiry and payment-window words; db/rate-card.ts is the only code that calls the rate-card functions; components/rate-card/ holds the card, the request panel and form
    hype-*.ts              Hype form checks, the fan's receipt, the creator's wallet words, the admin filter and CSV; db/hypes.ts is the only code that calls the Hype functions
    ledger-words.ts, …     pure money helpers (words for ledger rows, payout and settle previews, trail checks, CSV)
  types/                   generated DB types + hand-written domain types
supabase/
  migrations/              timestamped SQL, the source of truth for schema; escrow, settlement and payout transitions live here as functions (§6.6)
  tests/                   pgTAP tests, run by `supabase test db`
  seed.sql
scripts/                   development tools: money-race.mjs (concurrency), sign-webhook.mjs (signed fake webhooks); move-photos-to-media-keys.mjs (one-off storage move, docs/TODO.md §13)
docs/
  PROVIDERS.md             provider-specific dependencies and how to replace them
  creator-directory-decisions.md   why the creator directory works the way it does (Stage 3; portfolio 2026-11-23)
  campaign-spec-decisions.md       campaign rules for Stage 4 onward, incl. pay-per-click (built; see docs/superpowers/specs/2026-11-18-pay-per-click-design.md)
```

All pages use the one design system in `docs/DESIGN_SYSTEM.md`: build from its tokens and components, and extend it (code and doc together) rather than styling around it.

### 4a. Design direction and UI rules

The look is **"porcelain and aurora"** (since 2026-11-10): futuristic but calm, clean and sophisticated. References: Passionfroot (split onboarding with a gradient panel and a "why we ask" card) and Clay (sidebar app shell, quick-action cards with 3D-style icons). Since 2026-11-16 the signed-in portal also takes its structure from HeroUI Pro's dashboards (grouped sidebar, stat cards, titled cards, a "Needs you" list, compact desktop density), built on our own stack and tokens: HeroUI itself is not installed. Borrow structure and feel only: never their names, logos, copy, illustrations or typefaces.

- **Type stays:** Bricolage Grotesque 600 for display, Inter for text. Don't add or swap fonts without the user's say-so.
- **Tokens only.** Colours, radii, shadows and motion come from `src/app/globals.css`. No new hex values in components unless documented as a one-off.
- **Surfaces:** porcelain `canvas` page; white cards as `panel` (hairline + faint shadow); `glass` for anything that floats over content (headers, top bars); `aurora`/`aurora-warm` for illustrated panels only; violet (`brand-violet`) is the one saturated accent, used sparingly. Ink text on pastels; never `muted` on a pastel or an aurora.
- **Layouts:** marketing pages under the floating glass header; auth as a split with the aurora panel; onboarding as one framed split card per question; the portal as a sidebar on the canvas beside an inset white work panel. Details in `docs/DESIGN_SYSTEM.md`, "Page patterns".
- **shadcn/ui:** use it for interactive primitives we would otherwise hand-build badly (dialog, dropdown menu, popover, tooltip, tabs, sheet, select, toast). Add one component at a time with `npx shadcn@latest add <name>` when a feature needs it, keep it in `src/components/ui/`, restyle it to our tokens, and document it in the design system. Don't install components "for later". Native elements (`<dialog>`, `<details>`, radio inputs) are fine where they already work.
- **Motion is CSS only and subtle** (`enter`, `reveal`, `animate-aurora`, `animate-marquee`, `beam`, `skeleton`, …; see the design system's "Motion": entrances move 8px at most, hovers 1px, ambient loops are slow and faint). Every animation runs only under `motion-safe`/`prefers-reduced-motion: no-preference`, and the page must be complete and readable with motion off. Animate `transform`, `opacity` and `filter`, never layout. Entrances 0.3–0.9s; ambient loops slow. No animation library until a specific need can't be met with CSS; name it first (§2). The candidate then is `motion`.
- **Loading states are skeletons.** A page's Suspense fallback is a skeleton shaped like that page, built from `src/components/ui/skeleton.tsx` and wrapped in `PageLoading`; never a bare spinner or "Loading…" text. New pages get one in the same change.
- **Cursor:** marketing pages use the triangle pointer on clickable things (`triangle-cursor`, set by the marketing layout). Keep the system cursors in the portal and in text fields.
- **Mobile and slow networks first** still wins over effects: no video or heavy image backgrounds, no JavaScript just for decoration, and check every page at 390px.
- **Illustrations use fictional sample data**, labelled as one sample image for screen readers. No visible "Sample" tag (owner's decision 2026-11-29). Never fake brand logos, testimonials, counts or statistics (§3).

Co-locate code with the feature that uses it. Don't create `utils/` dumping grounds; a helper used in one place lives next to that place.

---

## 5. Domain model & state machines

Every status below is a Postgres enum or check-constrained text column. **Transitions are validated server-side in one place per entity**, never trusted from the client.

### Roles
`business`, `influencer`, `admin`. A user has exactly one role (decide before building if a person can be both; if yes, model it as two profiles, not one tangled profile).

### Campaign
`draft → open → in_progress → completed`; also `closed` (stopped accepting applications, or taken down by an admin) and `cancelled`. Since Stage 4 also `pending_review` (a business's first campaign, between `draft` and `open`) and `paused` (hidden from influencers, back to `open` on resume). All changes go through `transition_campaign()` in the database.
- **Completion** (built 2026-12-18; migration `20261218100100`): the daily `review-deadlines` job runs `complete_finished_campaigns()`, which sets an `open` campaign to `completed` when it can take no more hires (its application deadline has passed, or every place is held), at least one hire was paid for, every hire has ended (accepted, auto-released, refunded or cancelled; an unpaid hire past its deadline counts as cancelled) and no application is waiting for a decision or lapsed unpaid and can be hired again. Paused and closed campaigns, and the hidden `rate_card` campaigns, are left alone. It sets a status only: no money, no hire changes, no notice. It re-checks each campaign under the lock `approve_application()` takes first, so a hire approved at the same moment either wins (the campaign stays open) or is refused. A completed campaign can't be applied to, approved on or edited. The status can lag by up to a day after the last hire settles.
- Fields to capture at creation: title, brief, deliverables, platforms, niche/category, location, follower criteria (minimum range per platform; optional "verified creators only"), payment model (fixed price at first), default price per influencer, slots needed, application deadline, deliver-by date.
- A campaign is listed to influencers only while `open` and not past deadline and slots not all filled.
- Campaigns are visible only to signed-in influencers, admins and the owning business. Deliverables are a structured list (platform, type, quantity) plus notes. Once a campaign is live, price, requirements, deliverables and any destination link are locked; wording, deadline and extra slots can change. A business's first campaign is held for admin approval. Details: `docs/campaign-spec-decisions.md`.
- **Pay per click** (Part 1 built 2026-11-19; design `docs/superpowers/specs/2026-11-18-pay-per-click-design.md`): `payment_model = 'per_click'` adds `cpc_kobo` (≥ ₦50, whole naira), `destination_url` (https; checked in `src/lib/campaign.ts`), `utm_tags` and `blocked_channels`; `price_kobo` is the budget per creator (≥ ₦5,000, a whole number of clicks). Those terms lock on submit, every per-click campaign goes to admin review (a stand-in for domain verification), and a creator can't propose a price for the budget. **Creators propose their own cost per click (decided 2026-11-22, reversing the Stage 4 rule; design `docs/superpowers/specs/2026-11-22-per-click-creator-rates-design.md`):** a creator's optional rate (≥ ₦50, whole naira, and it must fit the budget in whole clicks) is `applications.proposed_cpc_kobo`, set through `set_application_rate()` (a separate call after applying, so `apply_to_campaign()` is untouched); the business sees every rate, can order by it, and hires through `approve_application_at_rate()`, which refuses `rate_changed` if the creator changed it since the page loaded; the agreed rate is frozen on the hire as `engagements.cpc_kobo`, and everything that caps, counts or pays clicks (`record_click`, the click summaries, `settle_click_hire`, an admin's release) reads that, never `campaigns.cpc_kobo`. The budget per place stays the business's, so a higher rate means fewer clicks and never a higher spend. Each hire's share is funded like a fixed-price hire. When the creator starts, `start_engagement()` makes the hire's `tracked_links` row; `/r/[code]` (`src/app/r/[code]`) records every hit through `record_click()` and 302s to the destination, and still redirects if recording fails. Billable: a person (not a preview or bot), not from a blocked channel, hire `in_progress`, before the end of `deliver_by` (Lagos), under the cap, once per visitor per link per 24h, ≤ 20 hits a minute per visitor. `record_click()` locks the hire (share) then the link: settlement must take them in that order. `link_clicks` is append-only; visitors are an HMAC with `CLICK_HASH_SECRET`, never a raw IP. **Click money (Part 2, built 2026-11-20):** clicks count until the end of `deliver_by` (Lagos); 72 hours later the daily `/api/cron/settle-clicks` (`settle_due_click_hires()`) settles each unsettled `funded`/`in_progress` per-click hire through `settle_click_hire()` → `settle_money()`, releasing `least(billable × cpc, agreed price)` (outcome release/split/refund; status `accepted` or `refunded`). The same job tells both people once when the window ends (`click_hold_started`). A started hire settles only once both people have had 72 hours' notice, so a late run never notifies and settles together; a hire that never started gets no notice and is refunded at the hold. A creator who withdraws after starting only stops the clicks (`clicks_stopped_at`, and the business is told: `clicks_stopped`); they're paid for the clicks so far at the hold. An admin "release" on a per-click hire (dispute or escrow tool) pays what the counted clicks are worth, never the whole budget; the admin preview (`settlePreview`, `clickEarnedKobo`) shows the same. Either person may open a dispute during the hold (not while clicks count); an open dispute holds the settlement, and an admin decides as usual. Stage 7 submissions are refused on per-click hires; instead the creator records proof for the record (`click_proofs`, no review). **Dashboards (Part 3, built 2026-11-21):** the business campaign page, both hire pages and the admin dispute and money-trail pages show clicks per Lagos day (CSS bars, no chart library), where visits came from and, per creator, counts, spend and posts added (`link_summary`/`campaign_click_summary` add `days` and `sources`); once every paid hire on a campaign has settled, `campaign_click_results()` gives "How it went" (spent, back to the wallet, our fees), and the business can download `/business/campaigns/[id]/clicks.csv`. **Once clicks have stopped, a per-click campaign's `deliver_by` can't change** (owner's decision 2026-11-20; `campaigns_before_write()`, migration `20261121100000`), so the settle date both sides were told holds.
- **Timeline and checkpoints** (built on branch `pre-merge-updates`; design `docs/superpowers/specs/2026-11-22-campaign-checkpoints-design.md`): every campaign has a start (`post_from`), a final-delivery cutoff (`deliver_by`) and an end (`ends_on`, display and terms only: posts stay up until then; the final submission is still due by `deliver_by`). A new campaign needs `post_from` and `ends_on` before it can be submitted (`transition_campaign()`: `timeline_required`, `timeline_in_past`, also at admin approval of a start that has passed; campaigns that were live before keep nulls), and `ends_on` may only move later. **Checkpoints are optional (off by default):** `checkpoints_enabled`, `checkpoint_interval_days` (2–30; presets 3, 7, 14), `checkpoint_evidence` (any of `progress_update`, `content_links`, `publication_screenshots`, `analytics`) and `final_requirements` (any of `content_links`, `publication_screenshots`, `analytics`, `final_report`; none for per-click) lock on submit. `generate_campaign_checkpoints()` writes the fixed `campaign_checkpoints` dates when the campaign leaves draft (`post_from + k × interval`, strictly before `deliver_by`; none fitting is `checkpoints_do_not_fit`; a campaign sent back regenerates). `start_engagement()` then makes each hire's `hire_checkpoints`: a kickoff due 48 hours after "Start work" and one row per date, `skipped` (`started_after` or `too_soon`) unless it falls at least 3 days after the creator's Lagos start date. A progress checkpoint opens for evidence at the start of the day before its due day, Lagos time (owner's decision 2026-11-27; `submit_checkpoint()` refuses earlier with `checkpoint_not_open`, migration `20261201100000`; the page shows "Opens for evidence on …" instead of a form); the kickoff is open from "Start work". A row's states: `due → done | done_late | overdue`, `overdue → done_late`, `due → closed`, or `skipped`; due means the end of that day, Lagos. Evidence (`submit_kickoff()`, `submit_checkpoint()`, append-only `checkpoint_evidence`, screenshots through `proof_files`) is always accepted once it can be sent, late is recorded as late, and it is a record only: **no checkpoint path writes the ledger or changes an engagement's status, review deadline, escrow or wallets.** `submit_work()` refuses (`checkpoints_outstanding`) while the kickoff or a checkpoint whose time has passed has no evidence, and (`final_requirements_missing`) unless the campaign's final requirements are met, resubmissions included; a checkpoint still to come never blocks and is `closed` when the final work goes in. After that it is today's flow: 7 days from the submission, reminders, auto-release. The daily `/api/cron/review-deadlines` also runs `run_checkpoint_notices()`: a reminder (creator, due within 24 hours), the overdue notice (both), a warning at 2 days overdue (creator, fixed-price only) and, once the warning is at least 24 hours old and the row is more than 3 days overdue, "dispute available" (business, fixed-price hires in progress), each once (guarded by `checkpoint_events`). `non_delivery_dispute_at()` is the earlier of the old rule and the earliest still-overdue, warned row's `greatest(due + 3 days, warned + 24 hours)`; late evidence ends the overdue state so the date goes back, and a dispute already opened stays open. Per-click hires get checkpoints as information only (reminder and overdue, no warning, no early dispute, no final requirements). Wording never ties a missed checkpoint to money.
- **Attachments** (built 2026-12-01; design `docs/superpowers/specs/2026-12-01-campaign-attachments-design.md`): an optional section on the campaign builder with up to 5 links (https, from an allow-list in `src/lib/campaign.ts`, checked for contact details like the brief), one PDF brief (≤ 5 MB) and up to 3 images (JPEG, PNG or WebP in; stored as JPEG, ≤ 2,000 px, no metadata). The typed brief stays required. Files go to the private `campaign-files` bucket under opaque paths (no user id): the browser PUTs the PDF to a signed upload URL, then the server checks it, strips metadata and scripts and stores the cleaned file (`campaign-pdf.ts`); images go through a Server Action (`campaign-image.ts`). **A campaign with any attachment always goes to `pending_review` on submit, even for a trusted business** (`transition_campaign()`), and the admin review queue (`/admin/campaigns`) shows what is attached, with the full view and Remove on the campaign page (`/campaigns/[id]`). They change only while the campaign is `draft`, and are fixed from submit on. Visibility is the `campaign_attachments()` function: the owner, admins, creators who can see the campaign and creators with a hire on it; everyone reads through 10-minute signed URLs made from the paths it returns. An admin can remove one attachment at any status with a reason of 2–200 characters (`remove_campaign_attachment()`): the row and the stored object are deleted, `moderation_events` (`campaign_attachment_removed`) is the record, and the business is notified. The daily `review-deadlines` job deletes unattached or never-finished uploads older than a day (`campaignOrphans` in its answer). PDF text and images are not scanned for contact details; admin review is the check.
- **Results on a fixed-price campaign** (built 2026-12-10): once a hire is paid, the business campaign page shows "How creators are doing" (views, likes, comments, shares, cost per 1,000 views with our fee) and `/business/campaigns/[id]/results.csv` has one row per creator with all their figures, cost and post links (`src/lib/campaign-results.ts`, `src/lib/db/campaign-results.ts`). The figures are what creators reported at checkpoints and with the final work, labelled self-reported: the latest reading per platform replaces earlier ones and they are never added over time. **Connected figures** (since 2026-12-11; see "Connected accounts" below): each submitted TikTok video read from the creator's account is listed under their name ("Connected · read …"), and only where **every** TikTok link on a hire was read do those readings replace the self-reported TikTok views, likes, comments and shares in the row and totals (reports are per platform, not per post, so part of them can't be replaced). The CSV has no per-post readings: connected figures reach it only as part of a creator's row, when every TikTok link on the hire was read. Each row's source, also a CSV column, is `connected`, `self-reported` or `mixed`. Refunded hires stay out of the totals. Nothing here touches money.
- Slots filled = number of `approved`/`active` engagements. Enforce in the database (constraint or transaction), not only in the UI. Two business clicks must never over-fill slots.

### Application
`submitted → shortlisted? → approved | rejected | withdrawn`
- Application stores the influencer's proposed price (nullable; null = accepts campaign default).
- **Eligibility is checked server-side at apply time** against the campaign criteria (min followers, niche, location, platform). The UI should show *why* someone is ineligible rather than hiding the campaign.
- One application per influencer per campaign (unique constraint).

### Engagement (the unit that carries money)
Created when a business approves an application. Holds the **agreed price** (campaign default or negotiated; frozen at funding time).

`awaiting_payment → funded → in_progress → submitted → accepted | denied → (resubmitted → …)`
plus `disputed`, `auto_released`, `cancelled`, `refunded`. `paid_out` stays in the enum but is never used (payouts come from the wallet). Since Stage 7 everything after `in_progress` is built: the engagement is `submitted` while its latest round waits for review, `denied` after a denial, `disputed` while a dispute is open, and `accepted` or `auto_released` once the escrow is released. Decided in Stage 7: the creator can withdraw from `funded`, `in_progress` or `denied` (a withdrawal after starting settles as creator at fault, §6.2); either person can open a dispute from `denied`; the business can also open one from `in_progress` once the campaign's deliver-by date (end of that day, Lagos time) and 7 days after the start have both passed, or earlier when a checkpoint of a fixed-price hire is more than 3 days overdue and its warning is at least 24 hours old (see Campaign, timeline and checkpoints). Nothing settles by itself while a dispute is open.

- An influencer must **not** start work until the engagement is `funded`.
- **"Work started" = the influencer clicks "Start work" on a `funded` engagement** (`funded → in_progress`). Show a clear confirmation before they click. This moment decides who can cancel alone (see §6.2).
- If a business doesn't fund within **48 hours** of approval, the approval lapses (`awaiting_payment → cancelled`, reason `payment_expired`) and the place is freed. `expire_unpaid_engagements()` does it, run daily (03:00 UTC, `vercel.json`) by `/api/cron/expire-engagements`, and before every approval and every application on the same campaign. The stored status can lag the deadline, so `engagement_json` (which every read goes through) shows an unpaid hire past its deadline as `cancelled`/`payment_expired` at once, unless a payment started in the last 30 minutes holds it. An application can have many hires over time but only one that isn't cancelled; when a hire ends without ever being paid for, its creator can apply again on the same application (`apply_to_campaign` sets it back to `submitted`) and the business can hire them again or pass (`approve_application` and `decide_application` accept it; the "To decide" tab and counts include it, and it never reads as a filled place under "Hired"). The rule lives in one place: `engagement_lapsed` and `hire_ended_unpaid` in the database, `hireEndedUnpaid` and `applicationBucket` in `src/lib/applications.ts`. Since Stage 6 the business pays from the engagement's pay page (§6.6).

### Submission
Proof of work: up to 10 links, 0–5 screenshots (stored as WebP, private `work-proof` bucket) and a note of up to 1,000 characters; at least one link or screenshot. `pending_review → accepted | denied | auto_accepted`. Built in Stage 7 (`20261117100000_create_submissions.sql`).
- Denial **requires** 1–5 reasons (3–500 characters each), stored and shown to the influencer.
- After denial the influencer can resubmit, **at most 3 times** (`round` is 1–4), or either person can open a dispute.
- **Review window: exactly 7 days from each submission**, stored as `review_deadline_at` and never recomputed. A denial or a dispute stops the clock; a resubmission starts a new 7 days. `auto_accepted` is a submission the business never reviewed; the hire becomes `auto_released`. The daily `/api/cron/review-deadlines` releases overdue hires (one subtransaction per hire, so one failure doesn't block the rest) and sends the review reminders: one once 3 days or less are left and one once 2 days or less are left (worded "1 day left", so the daily job always gives about a day's notice); if both are due at the first run, only the later one is sent.
- **Disputes** (`disputes`, `dispute_statements`, `20261117100200_create_disputes.sql`): a written reason of 20–2,000 characters, then statements (1–2,000 characters, append-only, contact details refused but not a strike) from both sides until an admin decides from `/admin/disputes` with a written reason. One open dispute per hire. The opener can withdraw it; the business can also accept the work during a dispute, which releases in full and closes it.

### Identity (since 2026-11-23)

**Switched off for the MVP (owner's decision 2026-11-25).** One switch, `identity_settings.checks_required` (migration `20261129100000`, off by default), turns the whole feature on or off; an admin flips it on `/admin/identity` (`set_identity_checks_required()`), and turning it on is refused until Dojah is set up in that environment. While off: `identity_verified()` answers true for everyone, so every gate below, the portal banner and the disabled buttons open without any other code knowing; `approve_payout()` asks for no screening and `ensureScreened()` neither calls Dojah nor writes a row; onboarding has no identity step (`stepInfo(role, step, withIdentity)`) and the account page has no identity section. Nothing is deleted. Turning it on brings back the rules below for everyone who hasn't verified, as on the day identity first shipped; a payout requested while off waits for a screening. The checklist for switching on is in `docs/TODO.md` §14.

Design: `docs/superpowers/specs/2026-11-22-identity-verification-design.md`; plan: `docs/superpowers/plans/2026-11-22-identity-verification.md`. Everything is built and tested locally; **nothing has run against Dojah's sandbox** (`docs/TODO.md` lists each assumption).
- **Who is checked, how.** Creators: legal name + NIN + live selfie (Dojah hosted widget). Unregistered businesses: the owner's legal name + NIN + selfie. Registered businesses: registered name + company type + RC/BN number against CAC (Dojah API, advanced lookup, so the directors' names come with it); a duplicate RC/BN goes to an admin. The legal name is private (shown only to the person and to admins). Onboarding has a skippable step; the same checks run from the account page. Rows live in `identity_checks` (kinds `creator_nin`, `owner_nin`, `business_cac`, `director_nin`; status `started|pending|verified|failed|needs_review|abandoned`), written only through `start_identity_check()`, `finish_identity_check()` and the admin functions (`20261123100000`, `20261123100200`; `20261128100000` replaced the BVN kinds and dropped the BVN store).
- **Dojah's signed webhook decides**, never the browser (`/api/webhooks/dojah`, `x-dojah-signature` HMAC-SHA256 of the raw body, checked before parsing). `decideIdentityResult()` verifies only when the overall status, the government lookup and selfie steps passed **and** the name matches. The same event key (`dojah:<reference>:<status>`) from the webhook and the daily `/api/cron/identity-checks` backstop decides once. The same NIN (creators, owners) or RC/BN on another account is `needs_review` for an admin, never auto-verified or auto-rejected.
- **Gates, in the database:** `apply_to_campaign()` and `approve_application()` raise `identity_required` unless the caller is verified; `transition_campaign()` raises it on `submit` (draft to listing); `request_payout()` raises it for an unverified creator (the wallet is untouched); `approve_payout()` raises `screening_hold` unless the creator's latest screening is `clear` (or an admin cleared it). Existing accounts are unverified until they complete a check; nothing already agreed is affected (running hires, escrow, wallets, requested payouts, a hire approved earlier can still be paid, live campaigns stay live). Unverified people see disabled buttons with "Confirm your identity first" and a portal banner.
- **Screening** (`screenings`, `lib/screening.ts`): once per person at the first payout request (creator) or first hire approval (business, before any hire exists), plus an admin's "screen again". PEP and sanctions only. A possible match holds payout approval or the first hire in neutral words (never "match found"); a Dojah error holds payouts and lets a hire proceed; an admin clears or confirms with a written reason (`/admin/identity`).
- **Attempts:** at most 3 answered attempts per person and kind in 24 hours and 5 since an admin last allowed more (`identity_attempt_state()`); a check Dojah never answered does not count.
- **Director check (registered businesses, identity only):** a registered business's director verifies with Dojah (NIN + selfie) and must be one of the CAC directors. Nothing about the director is held after the decision. Nothing requires it and no screen opens it yet (`docs/TODO.md`).

### Creator Hub and Hype (built 2026-12-02)

Design: `docs/superpowers/specs/2026-12-02-creator-hub-design.md`; plan: `docs/superpowers/plans/2026-12-02-creator-hub.md`. Hype money is in §6.7.
- **Handles.** A creator's handle is `influencer_profiles.slug` (one value for `pitchype.me/<handle>` and `/creators/<handle>`): 3–30 characters, `^[a-z0-9]+(-[a-z0-9]+)*$`, stored lowercase, reserved words refused (`src/lib/handles.ts` and the database). New creators pick it at sign-up on a screen of its own, with a live, rate-limited "taken" check, and reach the email and password screen only once it's free (`signupStep()`); sign-up reserves it against the email for 7 days (`handle_reservations`) and onboarding turns the reservation into the slug. Slugs made before handles (2 characters, `creator`, up to 70) don't fit that shape and still resolve: the hub pages accept any slug a profile can have (`isHubAddress`). The old site's redirects (`/services`, `/contact-us`, …) skip the hub host, where those words are handles (`siteRedirects` in `src/lib/hub-routing.ts`). Creators who existed before get **one free handle change** (`handle_change_used_at`); the old slug goes into `slug_redirects`, redirects permanently on both sites and stays taken for ever. Otherwise a handle doesn't change.
- **The page.** `pitchype.me/<handle>` (redesigned 2026-12-03, `docs/superpowers/specs/2026-12-03-hub-redesign-design.md`): restyled 2026-12-05 (`docs/superpowers/specs/2026-12-05-hub-bold-restyle-design.md`): a 4:5 hero of the creator's Hub background (since 2026-12-05, `docs/superpowers/specs/2026-12-05-hub-background-and-crop-design.md`: a picture of its own, `influencer_profiles.hub_background_version`, set only by the server, stored at `<media key>/hub-bg-<version>.webp`, added on My page → Look; else the marketplace cover, else the photo, else a soft accent glow) that dissolves into the page (a mask, no hard edge), with the name, handle, bio and the social icons in the brands' own colours where it has faded out, in the theme's own colours; then the creator's other sections under small labels, links with a picture as picture cards; from 1024px the public page is a framed column over a blurred copy of the hero picture with a "View on your phone" QR code of `HUB_URL/<handle>` at the left (`hub-qr.tsx`, drawn on the server with `qrcode-generator`). Sections come in the creator's order (`hub_sections`: links, work_with_me, supporters; `flowSections()`). `socials` and `hype` stay in `hub_sections` as on/off switches only: the icons always sit under the bio, and Hype, while on, is a floating bottom-right button that opens the checkout in a `<dialog>` (a bottom sheet on phones). Changing the cover or the background refreshes the cached page. **Creators crop the photo (1:1), cover (16:9) and Hub background (4:5) in the browser before upload** (`ImageCrop`, `src/components/ui/image-crop.tsx`); the server still checks, strips and re-encodes what arrives, and to re-crop they choose the file again (originals aren't kept). An admin removes a reported creator's background from `/admin/reports` with a reason (`clear_hub_background()`, migration `20261209100100`). One of 4 themes and 8 accents, or the creator's own four colours over the theme (since 2026-12-04: `hub_colour_background`, `_text`, `_button`, `_button_text`, all or none, migration `20261208100100`; `checkHubColours()` and `hubColourVariables()` in `src/lib/hub.ts`) (`docs/DESIGN_SYSTEM.md`, "Creator Hub"). Up to 20 links (https, one featured; `tel:`, `mailto:`, WhatsApp and phone numbers refused like campaign briefs), each with a picture when one can be found (since 2026-12-04): after a save, `refreshLinkThumbnails()` (`src/lib/link-thumbnails.ts`, run by `after()` in the editor's action) takes a YouTube video's thumbnail from its id or the picture a page names for sharing (`og:image`, then `twitter:image`; `src/lib/link-preview.ts`), fetched through `fetchPublic()` (`src/lib/link-fetch.ts`: https on 443 only, every resolved address checked against private, local and metadata ranges, redirects included, 8s and size limits), and stores our own resized WebP; `hub_link_thumbnails` records which address each picture was made for (written only by `set_hub_link_thumbnail()`, service role), so a changed link shows no picture until its new one is found, and "nothing found" is looked at again after a day (migration `20261208100000`); a marketplace platform's handle shows only if the creator ticks `show_on_hub`; other socials are `hub_social_links`. Visitors read only through `hub_page()` and `hub_supporters()`; the page shows only while `hub_published`, not hidden by an admin and not suspended (`hub_visible()`), otherwise a 404 that doesn't say whether the handle exists. Cached per handle (`hub:<handle>`), revalidated on save. Views (`hub_daily_visits`) and link clicks (`hub_link_clicks`, through `/l/<id>`) are counted once per visitor per Lagos day, bots skipped, visitors an HMAC with `CLICK_HASH_SECRET`. The report button and `profile_reports` cover the Hub; an admin's hide hides both.
- **Search and share (since 2026-12-06).** The page's description and structured data come from `src/lib/hub-seo.ts`, which describes only what the page shows: socials, links and rates follow the creator's section switches, and rates also need a marketplace listing. A creator who has turned off indexing gets `noindex` and no structured data, and is left out of the sitemap. Each page has its own share card (`src/app/hub/[handle]/opengraph-image.tsx`, the picture the page tops with, the name, bio and address), and `pitchype.me/llms.txt` describes the creator pages (`buildHubLlmsTxt()`).
- **The editor** is `/my-page` (sidebar group "Creator Hub", with `/hypes`): a form beside a live preview of the same component, the overview numbers above it. Photo, name and bio are the marketplace profile's fields.
- **Supporters:** named, paid, unreversed Hypes the creator hasn't hidden; a name and a message, never an amount or an email.

### Rate card (built 2026-12-03)

Design: `docs/superpowers/specs/2026-12-03-rate-card-design.md`; plan: `docs/superpowers/plans/2026-12-03-rate-card.md`. A third way work starts, between the two in §1: the creator publishes fixed prices, the brand picks one and **asks**, the creator answers, and only then does the brand pay.
- **The card.** `rate_card_lines`: one line per creator, platform and kind (the deliverable kinds in `deliverable_kind_allowed`), a price of ₦5,000 to ₦1,000,000 in whole naira, a turnaround of 1–30 days (default 7), an optional note of up to 120 characters (contact details refused), a position (1–12) and an `active` switch. A line's platform must be on the creator's profile. Creators edit it on **Your profile** (`/profile`, a tabbed page: Details, Rate card, Your work, Platforms, Sharing; the open tab is the URL hash, so links like `/profile#rate-card` still land on the right section), through their own session under RLS plus `move_rate_line()` for reordering. While at least one line is active a trigger keeps `influencer_profiles.starting_rate_kobo` at the cheapest active price (the About form shows it read-only); with none, the typed value is used as before. **Rates are public for creators who publish a card**: `public_rate_card(handle)` returns the active lines of a *listed* creator and an empty list for everyone else, so it never says whether a handle exists.
- **Where it shows.** A `rate_card` section on the Hub (after Links by default, orderable; `20261207102200` appends it to every existing page and adds `rateCard` to `hub_page()`; it draws only while the creator is listed on the marketplace and has an active line) and on `/creators/<handle>`, where `?line=<id>` highlights one. Each line's Request button goes to the profile with that line selected (`#request`). A card with lines on more than one platform shows one tab per platform (`PlatformTabs`), so a long card isn't one long list; the tab for the line a visitor arrived on opens first.
- **Requesting.** `send_rate_request(line, quantity 1–5, brief 20–2,000 characters)`, brands only: contact details in the brief are refused without a strike; one open request per brand per creator, at most 5 open per brand, and at most 3 sent to one creator and 10 in all in any 24 hours (`request_limit_reached`, so send-and-withdraw can't flood a creator's inbox); refused for a hidden, suspended or unlisted creator, a blocked pair, a suspended brand or one out of standing. A signed-out visitor gets sign-up and sign-in links carrying `?role=business` and a validated relative `next` (`src/lib/redirect.ts`, `src/lib/return-to.ts`: one leading `/`, never `//` or a scheme), so they land back on the same profile and line. The panel shows price × quantity, our 5% on top and the total *if accepted*; nothing is charged. Creators and admins see "Use a business account to request this."; a creator viewing their own page sees no panel.
- **Life of a request** (`rate_card_requests`, a frozen copy of the line at send time, so editing or deleting the line changes nothing already asked): `pending → accepted | declined | lapsed | withdrawn`. It lasts **5 days** (`expires_at`). `decline_rate_request()` takes an optional reason of 2–200 characters; `withdraw_rate_request()` is the brand's; `lapse_rate_requests()` runs in the daily `review-deadlines` job and is also applied when a request is read or acted on, so what people see never lags. Every function locks the request row first.
- **Accepting makes a hire, nothing else.** `accept_rate_request()` (the creator: listed, in standing, not blocked with the brand, brand not suspended, identity gates when on) creates in one transaction a hidden campaign (`campaigns.source = 'rate_card'`, status `in_progress`, one place, the request's brief, price per creator = quantity × unit price), its platform and deliverable rows, the creator's application **inserted already approved** (so `applications_notify()` stays quiet for `rate_card` campaigns) and the engagement in `awaiting_payment` with `pay_by` 48 hours out, then stores both ids on the request. **Deliver-by is fixed at acceptance**: today (Lagos) + 2 days + the line's turnaround (a creator who starts at once gets a little longer than the turnaround). No checkpoints; the first-campaign admin review is skipped because the creator has read and accepted this exact brief and nobody else sees it. The brand then pays from the hire's normal pay page, with the non-refundable-fee notice; unpaid after 48 hours the hire lapses like any other and the brand must send a new request.
- **Hidden campaigns.** A `rate_card` campaign is never `open` and no function moves it (only `transition_campaign()` changes a status, on an owner's or admin's action), so no creator browse can list it. The business's campaign list, the admin review queue and `admin_platform_overview()` count only `source = 'campaign'`; the hire itself appears everywhere hires do (home "To pay", the Hiring board, the hire page, Your work, admin money, disputes and escrow); its breadcrumbs and "back" button lead to the brand's requests, not to the hidden campaign (`businessHireLinks()`).
- **No money function changed.** `start_payment`, `record_card_payment`, `settle_money`, `settle_engagement_internal`, `approve_application` and `start_engagement` are untouched; a request, a decline, a lapse and a withdrawal never move money because none has moved yet.
- **Notifications** (§8): `rate_request_received`, `rate_request_accepted`, `rate_request_declined`, `rate_request_lapsed`.
- **Who sees what.** Creators: their card and the requests addressed to them (`/requests`, with Accept and Decline; decided ones as history). Brands: their own requests (`/business/requests`: state, Withdraw while pending, and "Pay now" with the deadline once accepted). Admins read both tables. Nobody writes the request table directly.
### Audience check (since 2026-11-27)

Piece 1 of 4 (design `docs/superpowers/specs/2026-11-27-audience-check-design.md`; migrations `20261204095900`–`20261204100500`; words and parsers in `src/lib/audience.ts`, data access in `src/lib/db/audience.ts`). An admin looks at a **verified** handle and records a check: the follower count seen and the views of up to 10 recent posts from the last 90 days, newest first, of one format per platform (TikTok videos, Instagram Reels, YouTube long videos, X posts). `audience_checks` is append-only and stores the handle, the views, their median, the source (`admin` or `connected`), who recorded it (the admin, or the creator for a connected read) and the time; the latest check on the creator's current verified handle counts, so re-verifying never sheds a flag, and a different handle starts with none. A check's follower count becomes the platform's verified count when it is newer than the verification. **The flag is decided in the database, on read** (`creator_platform_status`): fewer than 5 posts is `not_enough_posts` (never a flag), 0 followers never flags, and `low_views` is a median below the platform's cut-off in `audience_cutoffs` (basis points of followers, set only through `set_audience_cutoff()`); **no cut-off set means no flags**. The words are always "Views are low for this audience size", never "fake" or "bought". **Who sees what:** figures and flags reach businesses and admins only (`viewer_sees_creator_details()`, through `creator_platforms_json`), the creator through `own_audience()` on their profile editor; signed-out pages, share images, `llms.txt` and JSON-LD show nothing new. Businesses can hide flagged creators in Find creators (`search_creators(hide_low_views)`, refused for anyone else). **Campaign switch** `views_fit_only` ("Only creators whose views fit their audience", off by default, locked once live): `campaign_problems()` adds `low_views` only for an actual flag on a platform the campaign asks for; `none` and `not_enough_posts` qualify. **Recheck:** a creator asks from a checked platform (`request_audience_recheck()`): one open request per platform and one request per platform per 7 days (from the last request); the next check, an admin's or a connected read, answers it (`audience_recheck_requests.check_id`), and changing the handle closes it; a request made under a verification that has since ended (another account verified the handle, or it was verified again) is stale, read as closed and closed by the creator's next request (`audience_recheck_live()`, `20261204100500`). Admin tools are on `/admin/verification`: optional views on the verify form, the recheck queue, the cut-offs and every verified platform with "Add a check". Piece 2, TikTok connect, is below; pieces 3 and 4 (YouTube and Instagram connect; clicks per 1,000 followers) are in `docs/TODO.md`.

**Connected accounts** (piece 2, TikTok only, since 2026-12-11; design `docs/superpowers/specs/2026-12-11-social-connect-design.md`; migrations `20261211100000`–`20261211100500`; **nothing has run against TikTok or been seen in a browser**, `docs/TODO.md` §18). Optional, never needed to apply or hire, and offered only where `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` and `SOCIAL_TOKEN_KEY` are all set. A creator connects from the profile's Platforms tab (`/api/connect/tiktok/start` → TikTok → `/callback`; `state` and the PKCE verifier in a 10-minute cookie), only for their own **verified** TikTok handle, which the account's username must match; one account per creator and one creator per account. Four scopes: `user.info.basic`, `user.info.profile` (without it nothing is saved), `user.info.stats` and `video.list` (declining either of the last two keeps the connection, but audience figures aren't read, and without `video.list` neither are posts). **Tokens** are sealed with AES-256-GCM in `social_connections`, which no signed-in or anonymous role can read (the creator reads their status through `own_social_connections()`). They are refreshed when under 5 minutes remain; TikTok rotates refresh tokens, so a refused refresh marks `needs_reconnect` only if the stored one is still the refused one, and an outage, a rate limit or a token we can't open marks nothing. Disconnecting deletes the tokens (telling TikTok is best effort); figures already read stay. **Audience reads** happen after connecting, from "Update figures" (once a day, counted only when a check was written) and on a TikTok recheck request (at once, whatever the day's count; if it can't be read, the request stays open for an admin); there is no daily audience job. A read is the follower count and the views of up to 10 public videos from the last 90 days, written by `record_connected_audience_check()` as a check with source `connected`, so cut-offs, flags, the filter and the campaign switch apply unchanged; a read with fewer than 5 videos never replaces a `low_views` flag (`too_few_to_clear`). **Post figures:** only the TikTok links a creator submitted on a hire (submissions and checkpoint evidence), in the full `tiktok.com/@…/video/<id>` form, and only for videos TikTok returns to the creator's own token; short links and photo posts aren't read. They are read after work or a checkpoint is sent (`after()`, so a failure never fails the action) and daily by `/api/cron/social-reads` for hires `in_progress`, `submitted` or `denied`, and appended to `post_metric_snapshots` through `record_post_snapshots()`; the latest per video counts. **A post TikTok no longer returns** (deleted or made private) **stops counting:** a completed read records a miss for it (`found = false`, no counts, only where the latest row was found), `hire_post_figures()` gives only posts whose latest row is found, and a later read that finds it brings it back. Reads stop when the hire settles, so a post removed after that keeps its last figures. The two people on the hire and admins can read them (`hire_post_figures()`); they show to the business on the campaign page and, through the creator's row, in its CSV (fixed price; see "Results on a fixed-price campaign"). The creator's job page shows no figures, only a line under each link: "Read from your account · <time>", or that it isn't matched. Nothing here touches money, a hire's status or a review clock.

### Ratings (since 2026-11-28)

Design `docs/superpowers/specs/2026-11-28-hire-ratings-design.md`; migrations `20261205100000`–`20261205100800`; words and parsers in `src/lib/ratings.ts`, data access in `src/lib/db/ratings.ts`, components in `src/components/ratings/`. **What's stored:** `hire_ratings`, at most one row per side per hire (1–5 whole stars, an optional comment of 1–500 characters after trimming, the rated person's one reply, an admin's hiding); `rating_reports` for reports. No role reads or writes either table directly; everything goes through `security definer` functions. **Who can rate:** either party of a hire that **started and settled** (any outcome, refunds included) on or after the launch (`ratings_launch.launched_at`, the time the first migration ran in that environment), decided only by `hire_rateable()`. Blocks, strikes and suspension never stop rating or replying. Comments and replies with contact details are refused (`rating_contact_details`), not a strike. **Reveal (double-blind):** both ratings stay hidden from everyone but their author and admins until both sides have rated or 14 days after `settled_at` (`hire_rating_revealed()`, computed on read); rating closes at the reveal, and a rating can be changed or deleted only before it. **One voice per rater, 3 minimum:** for a rated person each rater counts once, by their latest revealed, visible rating (`rating_voices`); under 3 different raters nobody but the rated person sees stars or comments ("Not enough ratings yet"; `rating_summary()`). **Who sees what:** a creator's ratings reach businesses and admins (`viewer_sees_creator_details()`: profile, `/business/creators/[slug]`, applications); a business's ratings reach creators, admins and that business (campaign page, board cards via `campaign_card()`); the rated person sees every revealed rating they received on `/ratings` (`own_received_ratings()`, `own_rating_summary()`). Signed-out pages, share images, `llms.txt` and JSON-LD show nothing, and nothing sorts or filters by rating. Star-only ratings are listed too, so the list matches the count. **Replies, reports, hiding:** the rated person replies once to a revealed, visible rating (`reply_to_rating()`; changeable for 7 days from the first reply) and can report it (`report_rating()`: abusive, untrue, contact details, other, optional note; one open report per rating). An admin decides from `/admin/reports?about=ratings`: hide with a reason of 3–500 characters (`hide_rating()`, revealed ratings only, `rating_not_revealed` otherwise; resolves the rating's open reports, writes `moderation_events`, both people told with the reason), dismiss (`dismiss_rating_report()`, optional note, nobody told) or unhide from "Recently hidden" (`unhide_rating()`, reason required, nobody told). A hidden rating leaves every count, average and list; its rated person sees it as "Removed by Pitchype", without its stars, comment or reply. Anything a person can't act on answers P0002 (`no_such_rating`), so it reveals nothing. The daily `/api/cron/review-deadlines` also runs `run_rating_reveals()` for hires revealed by time.

### Escrow & wallet
See §6. This is the critical section.

---

## 6. Money rules (read before touching anything financial)

1. **Integer minor units only.** Store amounts as `bigint` kobo (or the currency's minor unit) with a `currency` column. **Never** use floats for money. Format only at the edge, via `lib/money.ts`.
2. **Append-only ledger.** Every movement of money writes a row to a `ledger_entries` (a.k.a. wallet transactions) table: who, engagement, type, amount, direction, reference, created_at. Balances are derived from the ledger (or cached and reconciled against it). Never `UPDATE` or `DELETE` ledger rows; correct mistakes with a reversing entry.
3. **Escrow is a ledger concept.** Paystack does not hold escrow for us. When a business pays, funds land in our Paystack balance; the ledger records them as *held for engagement X*. Our database is the source of truth for who is owed what. Reconcile ledger totals against the Paystack balance regularly.
4. **Release is atomic.** Releasing escrow (accept, auto-release, or admin resolution) must, in one DB transaction: verify the engagement is in a releasable state, compute fee and net, write ledger entries, move the engagement status, and only then enqueue notifications. A second release attempt must be a no-op, not a double payment.
5. **Webhooks are idempotent.** Verify `x-paystack-signature` (HMAC SHA512 of the raw body with the secret key) **before** parsing. Store each processed event/reference and ignore duplicates. Webhooks can arrive late, twice, or out of order.
6. **Never trust the client for amounts.** Price comes from the engagement row on the server. After a redirect/callback, **verify the transaction with Paystack server-side** before marking anything funded.
7. **Platform fee is data, not a constant.** Read fee rules from a `fee_config` table/row, snapshot the fee applied onto the engagement at funding time so later config changes don't rewrite history. The decided fee and refund policy is in §6.1–6.3.
8. **Payouts:** influencer requests a payout from wallet → we create a payout record (`requested → processing → paid | failed`) → Paystack Transfer. Enforce a minimum payout, verify bank account name resolution, and re-credit the wallet via a ledger entry if a transfer fails. **The influencer pays the transfer fee** (see §6.1); show the exact amount they will receive *before* they confirm the payout.
9. **Auto-release (7 days):**
   - Clock starts when the submission reaches `pending_review`. Store `review_deadline_at` on the submission; don't recompute it from "now".
   - A scheduled job selects engagements past the deadline that are still `submitted` and releases them via the same function as manual acceptance (rule 4).
   - Send reminders to the business before the deadline (e.g. day 3 and day 6; adjust freely).
   - If the business denies or opens a dispute before the deadline, the clock stops. A resubmission restarts it.
   - The job must be idempotent and safe to run twice or late.
10. **Test money paths with real assertions:** double-submit, double-webhook, concurrent accept + auto-release, partial failures, rounding on fee math.

### 6.1 Fees (decided)

- **Business fee: 5% of the agreed price, charged ON TOP.** The agreed price is what the influencer sees; the business pays price + fee. Example for a ₦50,000 job: business pays ₦52,500; ₦50,000 goes into escrow; ₦2,500 is recorded as platform revenue at funding time.
- **Per-click hires: the business fee is kept only on what was spent:** `least(fee paid, greatest(5% of the amount released, ₦500, Paystack's charge on the payment that funded the hire))`; the rest of the fee comes back to the business wallet with the unspent budget (`settle_money()`'s per-click branch, `clickFeeKept()` in `src/lib/fees.ts`). A business cancel before the start uses the same rule with nothing released. Because Paystack's charge is a floor, a paid per-click hire never loses money.
- **Influencer fee: 5% of the amount released to them**, deducted at release. ₦50,000 released → ₦2,500 fee → ₦47,500 to the influencer wallet. If only part of escrow is released (split dispute), the fee applies only to the part released.
- **Minimum fee ₦500 per side.** Keeps tiny jobs from costing us money.
- **Payout (transfer) fee is paid by the influencer**, passed through at cost (Paystack transfer fee + VAT + stamp duty). Show it when they request a payout. It is not a platform cost.
- **Invariant: the business fee must always exceed the Paystack charge on the business payment.** Paystack charges 1.5% + ₦100 (plus VAT, capped at ₦2,000 before VAT) on the full amount the business pays, and does **not** refund that charge on refunds. Because the business fee is always larger, keeping it means a paid engagement never loses money. Write a test that fails if `fee_config` ever breaks this.
- All numbers above live in `fee_config` and are snapshotted per engagement (rule 7).

### 6.2 Cancellations and refunds (decided)

Refunds go to the **business wallet** by default (instant, no Paystack refund delay). The business can also ask to withdraw wallet balance to its original payment method; that is a Paystack refund and takes days. There is **no fee credit**: wallet balance is plain money.

| Situation | Business gets back | Platform keeps |
|---|---|---|
| Business cancels after paying, work **not** started | agreed price (₦50,000) | business fee (₦2,500) |
| Business wants to cancel after work **started** | only by influencer agreement, or via dispute (no unilateral cancel) | business fee |
| Influencer withdraws, ghosts, or admin finds influencer at fault | agreed price **plus** business fee minus the Paystack charge on the payment (e.g. ₦50,000 + ₦1,546) | nothing (break-even) |
| Dispute, admin releases in full to influencer | nothing | both fees (normal completion) |
| Dispute, admin refunds in full to business (influencer not at fault) | agreed price | business fee |
| Dispute, split (e.g. 50/50) | refunded share of the price | business fee + influencer fee on the released share |

Rules:
- The business is told about the non-refundable fee **at checkout before paying** and again **on the cancel screen**. Store that they saw it.
- No grace period at launch (it would cost the Paystack charge each time).
- Flag and limit accounts with repeated cancellations or refunds.
- Admin resolution outcomes are: full release, full refund, or a split by amount. Every outcome writes ledger entries via the same atomic function as normal release (rule 4).

### 6.3 Business wallet

- A separate ledger account from escrow and from influencer wallets. At any time: business wallets + escrow + influencer wallets must be fully covered by the Paystack balance. Reconcile regularly.
- Funding an engagement uses wallet balance first and Paystack for any remainder. The Paystack charge applies only to the remainder.
- **Do not build wallet top-ups yet.** The wallet fills only from refunds (and from stranded payments, §6.6) until a real need appears.

### 6.4 Expected profit per ₦50,000 job (before support costs)

Completed or auto-released ₦4,046 · business cancels ₦1,546 · business wins dispute ₦1,546 · split ₦2,796 · influencer at fault ₦0. Never negative on the payment itself. These figures assume Paystack's published rates plus 7.5% VAT on its fees; the support-cost reserve used in planning (about ₦750 per job) is an unmeasured assumption, so replace it with real dispute data after the pilot. Card chargebacks raised through a business's bank (Paystack charges ₦2,500 each) fall outside our dispute process and are the one way a payment can still lose money.

> **Compliance flag (raise with the user, don't decide alone):** holding third-party funds and paying them out may carry regulatory implications in Nigeria (e.g. CBN/PSP rules). Confirm with a lawyer/Paystack how escrow-style flows should be structured before launch. Do not make legal claims in the product copy.

---

### 6.5 Enforcement and money (decided in Stage 5)

Strikes, blocks and suspensions protect people; they never take money.

- **Blocking is person to person.** It stops new messages and new hires between the two people. It freezes, cancels or settles nothing that's already agreed.
- **Strikes:** a chat message with contact details (phone number, email, link to another app) is not delivered and is a strike. 1 = warning; 2 = no new messages, applications or hires for 3 days; 3 = suspended until an admin reviews. Strikes don't expire; an admin can remove one, with a written reason. No automatic permanent ban; one appeal a day.
- **Suspension is not forfeiture.** A suspended account keeps everything it's owed: running work, escrow and payouts carry on. It loses only new activity and its listings (directory, open campaigns).
- **No fake escrow.** Never mark money "held" because of a strike. If a payment ever needs holding (Stage 6 onward), the hold is per payment, written to the ledger, with a required reason, and reviewable.
- `moderation_events` is append-only (who, what, why, when). Changes go through the database functions in `20261110100000_create_moderation.sql`, never direct writes.

### 6.6 How the ledger, escrow and payouts work (built in Stage 6)

Design and reasons: `docs/superpowers/specs/2026-11-13-stage-6-money-design.md`, including §13, "Built differently from this design". Everything below is in test mode until the compliance flag above is settled.

**The ledger** (`ledger_entries`, migration `20261113100000`)
- One row per signed amount in kobo, grouped by `group_id`: a group is one business event and sums to zero. Only `post_ledger_group()` writes, and it refuses an unbalanced group. A trigger rejects update, delete and truncate for every role; corrections are reversing groups with a `reason`.
- **Sign convention:** cash (`paystack`) and expense (`paystack_fees`) are positive; liabilities (`escrow`, `business_wallet`, `creator_wallet`, `payout_in_flight`) and revenue (`platform_revenue`) are negative. A balance is the negated sum, read through `wallet_balance()`; the screens word and sign rows through `lib/ledger-words.ts`.
- **Event types** (a check constraint; widen it in a new migration if you need another): `payment_received`, `hire_funded`, `hire_settled`, `payout_requested`, `payout_rejected`, `payout_paid`, `payout_failed`, `paystack_fee`, `correction`. Rows carry the actor (null for the system), the engagement, payment or payout, the Paystack reference and the `fee_config` id used.
- People read only their own wallet rows and the escrow rows of their own hires; admins read everything. Neither `anon`, `authenticated` nor `service_role` may write the table directly, nor call `post_ledger_group()` (the service role's grant was revoked in `20261113100600`): only the money functions post, as the function owner. The unused `save_bank_account()` lost the service role's grant in the same migration.

**Paying a hire** (`20261113100100`)
- `start_payment()` freezes the total (price plus business fee), the fee, the `fee_config` id, the wallet part and the card part on a `payments` row, and a reference `pit_<32 hex>`. The business must tick the non-refundable-fee notice; the time is stored. Wallet balance is used first; if it covers the whole total the app calls `pay_from_wallet()` instead (`wallet_covers_total`).
- **A card payment goes straight to escrow.** `record_card_payment()` (service role) stores the event key first and answers `funded`, `stranded`, `duplicate` or `unknown_reference`. Funding writes one `payment_received` group (Paystack cash in, escrow price, platform revenue fee) and a `paystack_fee` group for Paystack's actual charge from the verified transaction. **Cash in is what Paystack collected, not what we asked for** (since `20261130100000`, owner's decision 2026-11-26): more than the card part funds the hire and credits the extra to the business wallet in its own `payment_received` group (the stranded notice, marked `extra`, says the hire is paid); less never funds and is stranded whole. A differing amount also raises a database WARNING. The business wallet never shows a card payment as a balance.
- **Stranded payments.** A payment that succeeds after the approval lapsed, after a cancel, after another payment funded the hire, or when the wallet part is no longer covered, credits the business wallet and nothing else. The wallet therefore holds only refunds and stranded payments; there are no top-ups. The business is told (`payment_stranded`): an AFTER INSERT trigger on `ledger_entries` (`20261113100600`) fires on a `payment_received` row with a negative `business_wallet` amount, a shape only a stranded payment writes.
- A payment started in the last 30 minutes holds the lapse and the business's cancel. Money functions take locks in one order (the business's `users` row, then the engagement, then the payment), so two payments, or a payment and the lapse, cannot both win. The fee on the engagement (`business_fee_kobo`, `creator_fee_bps`, `creator_min_fee_kobo`, `fee_config_id`) is a snapshot from the payment's frozen config and never changes.

**Settling and cancelling** (`20261113100200`, `20261113100250`)
- Escrow leaves a hire only through `settle_money()`, one `hire_settled` group that empties the hire's escrow exactly. Outcomes: `release`, `refund`, `split` (admin-chosen whole-naira amount), `refund_creator_fault`. The creator fee applies to the part released (5%, minimum ₦500, never more than the part). Any release sets the engagement to `accepted`; a full refund sets `refunded`. `paid_out` is not used: payouts come from the wallet, not from one engagement.
- **Fault refund:** the business gets price plus business fee minus the Paystack charge of the one payment that funded the hire (wallet-only funding has none), capped so the business never gets back less than the price. A stranded late payment is not part of the hire; its charge was already absorbed.
- Who may call what: `settle_engagement()` (admin only, checked inside) is the admin tool and still settles only `funded` and `in_progress` hires: an admin can't override a business's review without a dispute. `settle_engagement_internal(engagement, outcome, release_kobo, reason, actor, release_status)` has **no grant to any role** (not `authenticated`, not `service_role`) and is called only from Stage 7's own `security definer` functions: `accept_submission()` (the business), `release_overdue_submissions()` (the cron, service role) and `decide_dispute()` (an admin). `withdraw_from_engagement()` (the creator, after starting, from `in_progress` or `denied`) calls `settle_money()` directly as `refund_creator_fault`, like `cancel_funded_engagement()`. It settles hires in `funded`, `in_progress`, `submitted`, `denied` and `disputed`; `release_status` is `accepted` (the default) or `auto_released`. `start_engagement()` (the creator) and `cancel_funded_engagement()` (the business) are the other user-callable ones. The settlement notice (`engagement_settled`) skips the person who acted and carries `settled_by` (their role, or null for the system) so the other side can be told who settled. Settling a settled hire is a no-op that writes nothing.
- **Creators see the net, never the gross, as their credit.** `engagements.released_kobo` is what left escrow, before the creator fee; the wallet credit is that minus the fee. The creator's "settled" notice carries `creator_net_kobo` and `creator_fee_kobo`, read from the settlement's own ledger group (`20261114100200`); `creator_wallet_summary()` (service role, `20261114100300`) gives the wallet page its statement (earned before our fee, the fee, payouts, left) and `wallet_summary.test.sql` holds that the parts add up to `wallet_balance()`. Each job payment in the history shows "₦25,000 earned, less our ₦1,250 fee", and a creator's top bar shows the same balance as a link to the wallet.

**Payouts** (`20261113100300`, `20261113100500`, `20261113100550`)
- A creator's bank account is saved by the server after Paystack resolves the account name and creates a transfer recipient (`save_bank_account_for()`, service role only); only the bank, the last four digits, the name and the recipient code are stored, never the full number.
- `request_payout()` checks the minimum (₦1,000, from `fee_config`) and the balance under the creator's lock, debits the wallet into `payout_in_flight`, and snapshots the destination and the transfer cost on the payout. The cost is Paystack's tier fee plus a flat ₦50 stamp duty from ₦10,000, paid by the creator and shown before they confirm.
- **Every payout is approved by an admin.** `approve_payout()` moves `requested → processing` and fixes the reference `pit_po_<32 hex>`; the server then calls Paystack Transfer with the snapshotted destination. If that call fails, the payout stays `processing` and the daily check finishes it. `reject_payout()` needs a reason and returns the amount to the wallet. `paid`, `failed` and `rejected` are final.
- `finish_payout()` (service role) stores the event key first; a repeat is `duplicate`, the same outcome again is `duplicate`, and a contradicting event after a final state (for example `failed` after `paid`) is `ignored` and moves nothing. It removes any full account number from the stored payload. Cash leaves the ledger only when Paystack confirms the transfer (`paid`), and the wallet is re-credited only after Paystack confirms a failure.

**Webhook and callback** (`src/lib/payments.ts`; routes are thin adapters)
- The signature (HMAC SHA-512 of the raw body) is checked before parsing. Only the event name and the reference are read; the payment or transfer is then verified with Paystack, and the event key is built from Paystack's verified status. Non-NGN charges are not applied. Only a trimmed copy of Paystack's answer is stored.
- The return page and the webhook call the same `confirmCardPayment()`; the stuck-payout poller and the transfer webhook call the same `confirmTransfer()`.
- **Retries:** an invalid signature is 401. If verifying fails with Paystack 400 or 404 (it does not know the reference) the event is acknowledged with 200. Any other Paystack or database error (outage, 429, 401, 403) returns 500 so Paystack retries, because nothing else polls card payments. A charge Paystack still calls pending returns 503. A transfer that Paystack cannot find is failed only once its payout has been `processing` for over 15 minutes. A `needs_review` or currency-mismatch payment is only logged for now (one `console.error` line with the event and the reference; `docs/TODO.md`). A charge Paystack reports as `reversed` is treated as failed: nothing is written and the webhook is acknowledged.

**Corrections** (built 2026-12-15; design `docs/superpowers/specs/2026-12-15-money-corrections-design.md`; migrations `20261215100000`, `20261215100100`): two typed admin-only reversing groups, never free-form. `reverse_paid_payout()` handles a transfer Paystack reversed after it was `paid` (the creator's wallet gets the whole gross debit back, cash returns, and any part Paystack kept, at most our transfer cost, is booked to `paystack_fees`; the payout row stays `paid`); `pay_out_business_wallet()` records a business wallet paid to its bank by hand (wallet and Paystack cash both go down, checked against the balance under the business's lock). Each needs a reason (10–500 characters) and an outside reference (3–100, unique per kind), posts one `correction` group and one append-only `ledger_corrections` row, tells the person (`payout_reversed`, `wallet_paid_out`, emailed `always`), and is listed on `/admin/money/corrections`. A payout is reversed at most once. No second approver yet (one admin account). Anything else that needs a correction needs a new typed function, designed and tested the same way.

**Reconciliation and the admin audit tools** (`20261113100500`)
- `/api/cron/money-checks` runs daily. It settles payouts stuck in `processing`, then records a `reconciliation_runs` row (append-only) from Paystack's balance. Expected cash is `−(escrow + business_wallet + creator_wallet + creator_wallet_held + payout_in_flight + platform_revenue) − paystack_fees − creator_debt` using the stored signs (the Hype accounts since 2026-12-02, §6.7; the note lists "Held for Hypes" and "Creator debt" on their own lines). A non-zero difference, or a ledger whose accounts do not sum to zero, shows in `note`, as a callout on `/admin/money` and as an admin alert (below). If the balance cannot be read, no row is written. The response is 500 if any step failed.
- Admin tools, one page per job: `/admin/money` (the latest reconciliation and links to the rest), `/admin/money/escrow` (hires in escrow with settle actions), `/admin/money/reconciliation` (every run, paged), `/admin/money/payouts` (waiting and decided, with **Check with Paystack** on a payout still `processing`, which runs the same `confirmTransfer()`), `/admin/money/ledger` (filters, CSV export), and `/admin/money/engagements/[id]`, a per-hire trail that must add up. Businesses and creators see their own wallet and trail without the internal accounts.

**Admin alerts** (built 2026-12-18; migration `20261218100000`, words in `src/lib/admin-alerts.ts`, data access in `src/lib/db/admin-alerts.ts`, page `/admin/alerts`, a sidebar badge and a card on the admin overview): a stored to-do list for what the server notices and an admin must look at, so it isn't left to a log line. Four kinds: `payment_needs_review` (Paystack confirmed a card payment the database refused with a `MoneyStateError`), `payment_currency_mismatch`, `hype_needs_review` and `reconciliation_difference` (the daily check found a difference or an unbalanced ledger). **An alert changes no money and no status**; the existing log lines stay beside each call as the fallback. Only the server raises one (`raise_admin_alert()`, service role); admins read the table under RLS and resolve one with a note of 3–500 characters (`resolve_admin_alert()`); rows are never deleted. One open alert per kind and reference (a partial unique index), so a webhook retried, or the webhook and the return page both seeing a payment, raise one; a resolved alert lets the same payment raise a fresh one. Raising is best effort on a payment's path: a failure is logged and never changes the payment's answer. The details are written from safe parts only (a database code, a currency code, a naira figure), never Paystack's body or a person's details. Payouts waiting for approval already have their sidebar badge and overview count, so they raise no alert. There is no email to admins yet (`docs/TODO.md`).

**Tests that protect these rules:** `supabase/tests/{ledger,funding,settlement,payouts,money_notifications,stranded_notification,audit,submissions,auto_release,disputes,engagement_creator_net,engagement_deliverables,per_click_rates,hypes,hype_fees,hype_clearing,hype_disputes,hype_receipts,hype_notifications,admin_hypes,wallet_summary,corrections,rate_card_lines,rate_card_requests,rate_card_accept,rate_card_move,rate_card_review}.test.sql` (append-only, balanced groups, funding and settling twice, wallets never negative, grants and RLS, payout state rules, the reconciliation arithmetic, the submission and dispute state rules, auto-release, the creator's net on a hire); `src/lib/*.test.ts` (fee maths, including the business fee being larger than Paystack's charge for every allowed price, and that the `fee_config` seed equals `src/lib/fees.ts`; the webhook decisions; the cron); and `scripts/money-race.mjs`, which races the money functions from separate Postgres sessions on the local database (scenarios 16–21 are the Stage 7 paths: accept against auto-release, deny against auto-release, decide dispute against accept, double submit, creator withdraw against accept, decide dispute against withdraw dispute; 23–28 are pay per click: two clicks at the cap, a click against the hire ending, the settle job twice at once, against opening a dispute, against deciding one, and a click against settlement; 29–30 are creator rates: an approval against the creator changing their rate, and an approval twice at once; 31–36 are Hypes: the same payment event five times, five event keys for one payment, the clearing job against a payout request, early release against clearing, a reversal against clearing, and paying debt against clearing; 41–43 are corrections: reversing one payout many times at once and one reference on two payouts, paying a business wallet out twice at once and one reference three times, and a wallet payout against paying a hire from the same wallet; 37–40 are the rate card: accepting a request twice at once, accepting against the brand withdrawing, accepting against the daily lapse, and one brand sending twice at once (each ends with one outcome and at most one hire); lock order for click money is users, engagement, then the tracked link; the rate approval locks the campaign, then the application, like `approve_application()`). Add a test there, not only in pgTAP, for any new money function that two callers could reach at once.

### 6.7 Hype: fans' tips on the Creator Hub (built 2026-12-02)

Design §6 of `docs/superpowers/specs/2026-12-02-creator-hub-design.md`. Fan money never touches hires: no hire function (`start_payment`, `record_card_payment`, `settle_money`, `settle_engagement_internal`) was changed, and `request_payout()` changed only to clear the creator's due Hypes first and refuse `debt_outstanding`.

- **Amounts** (`fee_config`: `hype_fee_bps` 500, `hype_min_kobo` 50,000, `hype_max_kobo` 50,000,000, `hype_hold_days` 7, `hype_early_release_bps` 300; mirrored in `src/lib/fees.ts`, frozen on each `hypes` row with its `fee_config_id`). `A` the Hype, whole naira, ₦500 to ₦500,000. `S` the card charge added for the fan, the smallest whole naira with `paystackCharge(A + S) <= S` (`hype_charge()`, `hypeCharge()`; a test checks every amount). The fan pays `G = A + S` and nothing else. Pitchype keeps `F = round(5% of A)`, **no minimum**; the creator gets `N = A − F` (₦1,000 → fan pays ₦1,017, creator ₦950). If Paystack's actual charge differs, the difference is Pitchype's; `N` never changes.
- **Paying.** No account needed. `start_hype()` (service role) freezes the amounts on a `started` row with a `pit_hy_<32 hex>` reference; the server opens Paystack's checkout for `G`. The return page and the webhook both call `confirmHype()` (`src/lib/payments.ts`), which verifies with Paystack and calls `record_hype_payment()`: it stores the event key first (a repeat is `duplicate`); exactly `G` in NGN makes the Hype `held` and posts one `hype_received` group (`paystack +G`, `creator_wallet_held −N`, `platform_revenue −(F + S)`) plus the `paystack_fee` group; anything else is `needs_review` and posts nothing. Names and messages with contact details are refused at checkout (no strike). Starting is rate-limited per IP and per email. The fan's receipt is sent once (`receipt_sent_at`), straight through `src/lib/resend.ts`. A Hype unpaid after 24 hours is `abandoned` by the daily job.
- **Hold.** Each Hype is held 7 days. `clear_due_hypes()` (the daily `/api/cron/money-checks`; for one creator, `request_payout()` and opening their wallet or Hypes page, so nobody waits for the job) moves it to `cleared` in a `hype_cleared` group, held → wallet. A Hype with an open dispute doesn't clear.
- **Early release.** `release_held_hypes_early()` releases **all** of the creator's held Hypes at once for 3% of the total held (`round(H × 300 / 10000)`), one `hype_released_early` group; due ones are cleared free first. It takes the held amount the creator was shown and refuses `amount_changed` if that's no longer what's held (migration `20261207101600`). Refused (`early_release_blocked`) when an admin has turned it off for the creator (`hype_early_release_blocked_at` and a reason, from `/admin/money/hypes`) and while they owe debt.
- **Chargebacks and debt.** New accounts: `creator_wallet_held` (a liability, stored negative) and `creator_debt` (an asset, positive = the creator owes us), both per creator. A Paystack dispute event is verified by fetching the dispute; on open the Hype gets `disputed_at` and stops clearing; won, clearing resumes; lost, `reverse_hype()` posts one `hype_reversed` group: the creator gives back what the fan was refunded, up to `N` (all of `N` on a full refund; since `20261207101600`): from held money (a held Hype's whole share leaves the hold and the part not taken back goes to the wallet), or from the wallet down to zero with the rest as `creator_debt`; whatever was refunded beyond that is reversed from Pitchype's revenue (`F + S` on a full refund) and Paystack's chargeback fee is Pitchype's cost. Debt is repaid when a Hype clears (`min(N, debt)` goes to debt first) or with "Clear it from my balance" (`pay_creator_debt()`, `hype_debt_paid`). **No withdrawal while debt is owed.** Settling hires never touches debt.
- **Ledger.** Events `hype_received`, `hype_cleared`, `hype_released_early`, `hype_reversed`, `hype_debt_paid`; rows carry `hype_id`. Every Hype function locks the creator's `users` row, then the Hype. States: `started → held → cleared | released_early`, `held | cleared | released_early → reversed`, `started → abandoned`, `needs_review`.
- **Who sees what.** The creator: the wallet (Available, On hold with each release date, You owe), `/hypes` (each Hype, never the fan's email; hide one from supporters) and `creator_wallet_summary()`. Admins: `/admin/money/hypes` under "Fan payments" on `/admin/money` (totals for a period, a filtered list with CSV, a per-Hype trail that must add up, creators with debt, the early-release switch), and the ledger's Hype filter. Each future fan product gets its own sibling page, not a generic framework.
- **Not yet confirmed:** Paystack's dispute event payloads and where its chargeback fee appears (`docs/TODO.md` §20). Same compliance flag as §6.4.

---

## 7. Security & data access

- **RLS on every table, from the first migration.** Default deny. Write policies for each role explicitly (business sees own campaigns/applications on them; influencer sees own applications/engagements; admin via a separate controlled path).
- The **service-role key is server-only.** Never import the admin Supabase client into anything that can reach the browser. Keep it in one file (`lib/supabase/admin.ts`) so it's greppable.
- Validate all inputs on the server (Zod is acceptable if already in the project; otherwise plain checks). Don't rely on client-side validation.
- Server Actions and route handlers always: authenticate → authorize (role + ownership) → validate → act.
- File uploads: private buckets by default, signed URLs, size and type limits.
- Chat: users can only read threads they belong to. **Discourage and, where possible, detect off-platform payment solicitation** (bypassing escrow is the biggest leakage risk for marketplaces); see §10.
- Rate-limit auth, application submission, messaging and payout requests.
- Never log secrets, full tokens, or full bank details. Mask account numbers in logs and UI.
- **Identity data:** never store, log, return or put in a notification a full NIN, a selfie, an ID image or its URL, Dojah's full record or a phone number. We keep the legal name on record, the last 3 digits, the date of birth (for screening), a keyed HMAC fingerprint (`IDENTITY_FINGERPRINT_KEY`) and a trimmed copy of the provider's answer. Error messages mask runs of 9 or more digits.
- Secrets live in env vars only. `.env*` is git-ignored; keep `.env.example` current with names (not values).

---

## 8. Notifications

Notification events (each = in-app via Supabase Realtime + email via Resend, unless noted):

- Business: new application, influencer submitted completion, review deadline approaching, auto-release occurred, new message.
- Influencer: application approved/rejected, engagement funded, submission accepted/denied (with reasons), auto-release triggered, payout status, new message, new matching campaign (digest/alert; see §10).

Built so far (2026-11-11): the in-app side. Database triggers write `notifications` rows (kind + facts) wherever an application, hire, message, campaign review, verification, profile visibility or appeal changes; the words and links live in `src/lib/notifications.ts`; the bell in the portal top bar shows them live. Messages are one entry per conversation, cleared when the thread is read. Stage 6 added the money kinds (hire funded, work started, a paid hire cancelled, escrow settled, payout paid, failed or rejected; trigger functions in `20261113100400_money_notifications.sql`) and the stranded-payment notice to the business (`payment_stranded`, a trigger on `ledger_entries` in `20261113100600_stranded_payment_and_hardening.sql`). Stage 7 added `work_submitted` (to the business), `submission_denied` (to the creator, with the reasons), `review_reminder` (to the business once 3 days or less and once 2 days or less are left, the second worded "1 day left"), `dispute_opened`, `dispute_statement` and `dispute_withdrawn` (to the other side), and the auto-release notice, which reuses `engagement_settled` (`status: auto_released`, `settled_by` null); triggers are in `20261117100300_stage7_notifications.sql`. Email for all of them is built; see the next paragraph.

The creator portfolio added `portfolio_sample_hidden` and `cover_removed` (to the creator, with the admin's reason; sent from `hide_portfolio_sample()` and `clear_cover()`, migration `20261127100400`), both emailed `always`. The Hub background added `hub_background_removed` the same way (from `clear_hub_background()`, migrations `20261209100000`, `20261209100100`).

Identity added `identity_verified`, `identity_failed` (with the reason, in words that say what to fix) and `identity_needs_review` (neutral: "closer look", never why), all emailed `always`; `finish_identity_check()` and the admin review functions send them (never to the admin who acted).

Checkpoints added `kickoff_done`, `checkpoint_done` and `checkpoint_late` (to the business when the creator's evidence arrives; sent from the evidence function, never to the person who acted) and `checkpoint_reminder`, `checkpoint_overdue`, `checkpoint_warning` and `checkpoint_dispute_available` (sent by the daily checkpoint step; the reminder and warning to the creator, the overdue notice to both, "dispute available" to the business). The reminder, overdue, warning and dispute-available kinds are emailed `always`; the other three belong to the switchable "applications" group (migrations `20261125100050`, `20261125100250`).

Campaign attachments added `campaign_attachment_removed` (to the business, with the admin's reason; sent from `remove_campaign_attachment()`), emailed `always` (migrations `20261206100200`, `20261206100300`).

The Creator Hub added `hype_received` (to the creator when a Hype is paid, under a fourth email switch, `email_hypes`, "Hypes", on by default), `hype_reversed` (what was taken back and what they owe) and `hype_debt_cleared`, both emailed `always`; all three are sent by triggers (migration `20261207101300`). The fan isn't a user: their one receipt goes straight through `src/lib/resend.ts`, not through `notifications`.

The rate card added `rate_request_received` (to the creator, with the line, quantity and total), `rate_request_accepted` (to the brand, with the hire to pay for), `rate_request_declined` (to the brand, with the creator's reason if given) and `rate_request_lapsed` (to the brand), all emailed `always` because each is time-sensitive and ends in money; sent by the request functions, never to the person who acted, and the creator isn't told of a withdrawal or a lapse beyond the request leaving their list (migration `20261207101900`). The hire notices (`hire_lapsed`, `funded_hire_cancelled`, the creator-fault settlement) carry `rate_card` (migration `20261207102400`), so their words say "send a new request" instead of "the place is open again" or "your applicants are still there".

Pay per click added `click_cap_reached` (to the creator, once, when their link reaches its cap; sent from `record_click()`) and `click_hold_started` (to both, once, when the click window ends; sent by the daily settle job), both emailed `always` (migration `20261120100000`). Settlement reuses `engagement_settled`.

Feedback added `feedback_shipped` (to the sender of a request, and of every request merged into it, once, when an admin ships it; sent from `ship_feedback()` through `set_feedback_status()` or `mark_feedback_duplicate()`, guarded by `feedback_requests.shipped_at`), emailed `always` because sending the request is asking to be told (migrations `20261202100000`, `20261202100100`, `20261202100200`; design `docs/superpowers/specs/2026-11-27-contact-and-feedback-design.md`). Requests are private to their sender and admins; `planned` and `not_planned` show on the sender's page but don't notify. Undoing a merge puts a shipped request back to `received` with `shipped_at` cleared, so its sender is told when it really ships.

The audience check added `audience_flagged` (with the figures), `audience_cleared` (with `state`, `fits` or `not_enough_posts`) and `audience_recheck_done` (to the creator: when a flag on a platform appears or clears, from a check or a cut-off change, and when a recheck they asked for is answered without a flag change; never to the admin who acted, nothing to businesses), all emailed `always` because a flag changes which campaigns they can apply to (sent from `write_audience_check()` and `set_audience_cutoff()`, migrations `20261204100100`, `20261204100200`, `20261204100500`). A flag or clearing notice caused by a cut-off change carries `reason: 'cutoff'` and never says we looked at the posts again; all three link to `/profile#audience-<platform>`.

Connected accounts added `social_needs_reconnect` (to the creator, once, when TikTok refuses to refresh their connection or the refresh token has expired; sent by `mark_social_needs_reconnect()`, migrations `20261211100300`, `20261211100400`), emailed `always` because their figures stop updating until they act. A connected audience read also sends the audience notices to the creator although their own action caused it: only the notice tells them the outcome.

Ratings added `rating_requested` (to both, once, when a started hire settles on or after the launch; the facts name the other side), `rating_revealed` (to each rated person, once: from `rate_hire()` to the first rater when the second rating reveals the hire, or from the daily `run_rating_reveals()` when 14 days pass; a hidden rating is never announced) and `rating_reply` (to the rater, on the first reply only, naming the replier), all three in the switchable "applications" email group, and `rating_hidden` (to both people on the hire, with the admin's reason; never says whose rating it was), emailed `always` (migrations `20261205100400`, `20261205100500`). Each links to the reader's own page for the hire (a business's hire, a creator's job, and the words say which); its revealed view links to `/ratings` for replying and reporting. Never to the person who acted: not the second rater, not the replier, not the admin.

Email built (2026-11-18, Stage 8): `notifications` has the queue columns `email_due_at`, `emailed_at` and `email_attempts` (migration `20261118100000`, chat timing and defaults changed in `20261124100000`; `notify()` sets the due time: now for most kinds, 6 hours later for chat, and a chat thread gets at most one email in 6 hours; chat email is off by default for people with no saved preferences, and a chat email is skipped if the thread was read first). `sendDueEmails()` in `src/lib/send-emails.ts` claims the due rows, renders and sends them, and marks them done or leaves them for a retry. It is called right after the action or webhook that caused the notification (`sendEmailsAfterResponse()` in `src/lib/email-after.ts`, so a failure never fails the action), at the end of each daily job, and from `/api/cron/send-emails`, which Supabase `pg_cron` calls every minute (a backstop for the chat delay and retries; migration `20261118100100`, URL and secret in Vault) and Vercel Cron daily. People choose three switches in `notification_preferences` (applications, campaigns, messages); every kind in `EMAIL_POLICY` marked `always` in `src/lib/notification-email.ts` (all the money, work, dispute, verification and standing kinds, except `work_started` and `hire_cancelled`, which belong to the switchable applications group) sends regardless. Resend is called only from `src/lib/resend.ts`. **Email words are their own layer (since 2026-11-27):** `describeEmail()` in `src/lib/notification-email-copy.ts` writes each kind's subject, paragraphs, quotes (an admin's note, a message preview), lists ("What happens next") and button label; the link always comes from `describeNotification`, whose short words stay the bell's. `renderEmail()` (`src/lib/email-template.ts`) greets by name (a business's contact first name, a creator's display name, from `claim_due_emails()`, migration `20261203100000`), signs off from the team, and its footer lists `SOCIAL_PROFILES` and `CONTACT_EMAIL` from `src/lib/site.ts` and says an `always` email can't be switched off. A new emailed kind needs a case in both files (a test fails otherwise). Tone: upbeat on good news, plain on bad news, no emoji (design `docs/superpowers/specs/2026-11-27-richer-notification-emails-design.md`).

Rules: one `notifications` table is the source of truth; email is a delivery channel off it, not a parallel system. Add new events as triggers (or in the one function that makes the change) plus a case in `describeNotification`; never notify someone of their own action (a deliberate exception is a connected audience read, above). Emails are transactional templates in code; keep them plain and testable. Respect user notification preferences, except for money-critical messages which always send.

---

## 9. Development workflow

### Before coding
1. Read the relevant section(s) of this file and the code around the change.
2. For anything touching money, state transitions or RLS: write down the invariants being protected, in a comment or PR description.
3. If a requirement is ambiguous in a way that changes behaviour, ask. If it only changes naming or layout, pick the simplest option and mention it.

### While coding
- Small, focused changes. One concern per PR/commit.
- TypeScript strict; no `any` without a comment explaining why. Prefer generated Supabase types over hand-written DB types.
- Schema changes **only** through new migration files in `supabase/migrations/`. Never edit an applied migration; never change schema by clicking in the dashboard without capturing a migration.
- Name things after the domain (`campaign`, `application`, `engagement`, `submission`, `payout`), not after patterns.
- Comments explain *why*, not *what*. Delete commented-out code.
- Keep components small, but don't split a component just to hit a line count (§2).
- Accessibility basics: labels, focus states, keyboard navigation, sufficient contrast, and nothing that only works with motion on (`prefers-reduced-motion`). This audience is mobile-first: **design for small screens and slow networks first**.

### Testing
- Unit-test pure logic: fee math, eligibility checks, status transitions, deadline calculations.
- Integration-test the money paths against a local Supabase (webhook → funded → accept → wallet credit → payout), including the failure and duplicate cases from §6.
- Add a regression test with every bug fix.
- Don't chase coverage percentages; cover what would hurt if it broke.

### Before declaring a task done
- `npm run lint`, type-check, and tests pass.
- Migrations apply cleanly from scratch (`supabase db reset`).
- You exercised the changed flow (or say clearly that you couldn't).
- No stray `console.log`, TODOs without owner/context, or unused code you introduced.

### Commits & PRs
- Imperative, specific messages (`Release escrow atomically on accept`), not `fixes`.
- PR description: what changed, why, how it was tested, and any money/RLS/migration risk.

---

## 10. Business model notes that affect code

The user's revenue ideas are still being designed; these are the ones the codebase should be ready for. Don't build any until asked, and keep each simple.

- **Platform fee** (core revenue): 5% from each side, business on top, influencer deducted at release. Decided; see §6.1. Stored in `fee_config`, snapshotted per engagement. Launch at roughly 10% total and only raise it once repeat usage proves people stay on the platform.
- **Paid influencer visibility** (featured / boosted ranking): must be **explicitly labelled** ("Featured") and capped (e.g. limited featured slots per category) so paid placement can't bury quality. Never let payment silently override relevance.
- **Paid campaign-alert emails for influencers:** alerts match on stored preferences (niche, platform, min budget, location). Needs a subscription/entitlement check, and a digest/rate cap to avoid spam.
- **Anti-leakage:** the main threat to marketplace revenue is parties taking the deal off-platform. Product should make staying on-platform the better deal (escrow protection, dispute help, reputation, wallet), not just forbid leaving.

Entitlements (who has paid for what) live in one `subscriptions`/`entitlements` table checked in one helper. Don't scatter plan checks through the codebase.

---

## 11. Troubleshooting playbook

**General approach:** reproduce → find the smallest failing case → read the actual error/log → form one hypothesis → verify → fix the cause, not the symptom → add a regression test. Don't change several things at once.

| Symptom | Check first |
|---|---|
| Query returns empty / "no rows" for a user who should see data | **RLS.** Test the query with that user's JWT, not the service role. Check the policy for the exact role and ownership column. |
| Works with service role, fails in app | Almost always RLS or using the wrong Supabase client (browser vs server vs admin). |
| User logged out unexpectedly / session missing on server | Cookie handling in the Supabase server client, middleware refreshing the session, mismatched `NEXT_PUBLIC_SUPABASE_URL`/anon key between environments. |
| Paystack payment succeeded but engagement not `funded` | Webhook delivery (Paystack dashboard → logs), signature verification failing (raw body vs parsed body), idempotency table rejecting a reference, wrong webhook URL/secret for the environment. Verify via Paystack's verify-transaction endpoint and reconcile. |
| Duplicate credits / double release | Missing transaction or missing status guard in the release function; webhook processed twice; auto-release job and manual accept racing. Use row locks (`select … for update`) and status checks. |
| Auto-release didn't fire | Cron not running in this environment, job query filtering wrong status, `review_deadline_at` null or in wrong timezone (store UTC `timestamptz`). Check job logs first. |
| Payout stuck in `processing` | Paystack transfer webhook missed; transfer needs OTP/approval setting; insufficient Paystack balance. Check transfer status via API. |
| Realtime not updating | Table not in the Realtime publication, RLS blocking the subscription, channel not unsubscribed/duplicated on re-render. |
| Hydration mismatch / date shown differently | Formatting dates/currency differently on server vs client. Use a fixed locale and timezone strategy (store UTC, display in user's zone on the client). |
| Slow campaign browsing | Missing indexes on filter columns (status, niche, platform, price, created_at), unbounded list queries, N+1 in components. Add pagination first, then indexes, check `explain analyze`. |
| Type errors after schema change | Regenerate Supabase types; confirm the migration actually applied locally. |
| Email not arriving | Resend domain verification (SPF/DKIM), from-address, spam folder, sandbox vs production key. |

**Debugging etiquette:** reproduce locally against local Supabase before touching production. Never "fix" production data by hand without a written record of what was changed and why. Money discrepancies get a ledger-based explanation or a reversing entry, never a silent edit.

---

## 12. Open decisions (do not decide silently; ask the user)

Decided (see §6): fee split and structure, cancellation and refund rules, business wallet, payout fee paid by the influencer, definition of "work started".

Decided in Stage 2 (2026-11-09):
- **One role per account.** An account is a business or an influencer, fixed at sign-up. Someone who is both signs up twice with different emails. Admins are made by hand in SQL, never through sign-up.
- **Sign-in is email + password only** at first (no Google, magic links or phone codes yet).
- ~~Sign-up and login stay unlinked until launch~~ Changed 2026-11-10: **there is no waitlist any more.** The site links straight to `/signup` and `/login` (header, hero, the creator and business sections, the directory). The landing page's "I'm a business / creator" links preselect the account type with `?role=`. The `waitlist` table and its emails are kept; nothing writes to it.
- **Auth emails go through Resend** (custom SMTP in Supabase). The templates live in `supabase/templates/`.

Decided in Stage 3 (2026-11-09; details in `docs/BUILD_PROMPT.md`, Stage 3, and `docs/creator-directory-decisions.md`):
- **Follower counts are self-reported ranges at launch**, labelled as such. Creators upgrade to **Verified** by putting a single-use Pitchype code in their bio; an admin confirms it and records the follower count seen, or rejects it with a reason of 3–300 characters that the creator reads on their profile and in the notice (since 2026-12-07, migration `20261210100000`). One verified account per handle; conflicts go to admin review. Automate later only through official platform APIs, never scraping.
- **The creator directory is public**, with less detail signed out: handles, links to sample posts, starting rate and the price filter are for signed-in businesses (and admins) only, enforced in the database. Profiles are drafts until published; creators can opt out of search indexing.
- **Creator portfolio (decided 2026-11-23; `docs/superpowers/specs/2026-11-23-creator-portfolio-design.md`):** the bio is public; a cover and up to 6 work samples (caption, platform, post link; the link for businesses only), admin takedown with a reason (the creator is notified); pictures stored under a random `media_key` folder, never the user id; a public track record (paid jobs, hidden at zero; member since); sorting (newest, most followers, verified first); @handle search for businesses and admins only. Details in `docs/creator-directory-decisions.md` §5.

Decided while planning Stage 4 (2026-11-09; details in `docs/campaign-spec-decisions.md`):
- **Campaigns are visible only to signed-in influencers, admins and the owning business.**
- **Business requirements:** platforms, niches, states or anywhere in Nigeria, a minimum follower range per platform, and an optional "verified creators only" switch (default off). No engagement-rate requirement.
- **Deliverables are structured** (platform, type, quantity, optional posting window) plus free-text notes.
- **Fixed price per creator, whole naira, minimum ₦5,000.** Fees follow §6.1. Nothing is escrowed at publish; escrow happens per engagement (§5, §6).
- **Campaigns publish without review, except a business's first campaign**, which an admin approves. Report button and admin takedown apply. Briefs are checked for phone numbers and WhatsApp links.
- **Editing after publish:** wording, deadline, extra places and closing early are allowed. Price, requirements, deliverables and the destination link are locked. Accepted creators keep a snapshot of the terms they agreed to.
- **Pay per click is decided but built after Stage 6.** One short tracked link per creator per campaign (never the destination in the URL), a click budget escrowed at go-live, only billable clicks paid, payouts in batches after a hold. Stage 4 only stores `payment_model`.
- **No campaign images for now** (see `docs/TODO.md`).

Decided in Stage 5 (2026-11-10; details in `docs/superpowers/specs/2026-11-10-stage-5-applications-chat-design.md`):
- **Approval creates an `awaiting_payment` engagement** and sends the business straight to pay. Nothing starts until it's paid. **48 hours to pay**, then it lapses (§5).
- **A creator's proposed price:** whole naira, minimum ₦5,000, no ceiling. The business approves the price it saw; if the creator changed it since, approval is refused.
- **The business messages first.** Creators reply in threads a business started.
- **Contact details in chat** aren't delivered and count as strikes; blocking, strikes and suspension work as in §6.5.

Decided in Stage 6 (2026-11-13; design in `docs/superpowers/specs/2026-11-13-stage-6-money-design.md`; how it works in §6.6):
- **Minimum payout ₦1,000**, on request, no schedule; stored in `fee_config`.
- **Every payout is approved by an admin** before any transfer is sent. The admin approves or rejects (with a written reason) from `/admin/money`.
- **Card payments go straight to escrow.** A payment that succeeds after the approval lapsed (or the hire was cancelled) is not refunded to the card: it lands in the business wallet. The wallet holds only refunds and such stranded payments; there are no top-ups.
- **An admin releases, refunds or splits escrow**, with a written reason. Stage 7's accept, auto-release and disputes call the same function (`settle_engagement_internal`, §6.6).
- **The creator pays the transfer cost**: Paystack's tier fee plus the ₦50 stamp duty from ₦10,000, shown before they confirm.
- **The payout destination is snapshotted** on the payout when it is requested; changing the bank account later cannot redirect it.
- **Suspended accounts are still paid out** (§6.5); Stage 6 has no payment holds.
- **Business wallet withdrawal to a bank is still not built** (open item 9 stays open); an admin refunds by hand on request.

Decided in Stage 7 (2026-11-17; design in `docs/superpowers/specs/2026-11-17-stage-7-submissions-disputes-design.md`; how it works in §5 and §6.6):
- **At most 3 resubmissions** after denials, so up to 4 rounds per hire.
- **Either side can open a dispute after a denial** (any denial, not only the last). The business can also open one on non-delivery once the deliver-by date and 7 days after the start have both passed. There is no dispute from `submitted`: the business denies first.
- **An admin decides every dispute** from `/admin/disputes`, with a written reason and the same four outcomes as the Stage 6 escrow tool. The other side is asked to respond within 3 days and an admin aims to decide within 5 working days; both are shown, not enforced.
- **Review window 7 days** from each submission, reminders once 3 days or less and once 2 days or less are left, worded "1 day left" (only the later one if both are due at the first run), auto-release after that. Emailed since Stage 8.
- **Creator withdrawal after starting** is allowed and settles as creator at fault (§6.2).
- **`paid_out` stays in the enum**, unused.

Decided on 2026-11-22 (design `docs/superpowers/specs/2026-11-22-identity-verification-design.md`; how it works in §5 "Identity"):
- **Director check, registered businesses only:** a director verifies with Dojah and must be a CAC director (identity only; bank transfers are not part of this build).
- **Gates:** applying, hiring, submitting a campaign for listing and requesting a payout need a verified identity, existing accounts included; nothing already agreed is taken away.
- **A duplicate RC/BN number goes to an admin**; CAC-only verification plus the first-campaign review is the accepted mitigation for "someone claims a company that isn't theirs".
- **Open:** the retention schedule for `identity_checks` and `screenings`, legal review of the privacy copy and Dojah's processing terms (`docs/TODO.md` §14).
- **Switched off for the MVP (2026-11-25):** until the idea is validated and the money is there for Dojah's minimum deposit, Pitchype runs end to end with no identity checks or screening (§5 "Identity"). Turning them on later is one admin switch, plus telling existing users (email or a portal prompt; not built yet).

Decided 2026-11-22 (campaign timelines and checkpoints; design `docs/superpowers/specs/2026-11-22-campaign-checkpoints-design.md`; how it works in §5 and §8):
- **Every campaign shows a start, a final-delivery cutoff and an end,** with a progress bar. Checkpoints are optional, fixed for the whole campaign, every 3, 7, 14 or a custom 2–30 days, with the same evidence at each. A kickoff confirmation comes 2 days after "Start work". A checkpoint applies only if it falls at least 3 days after the creator's start.
- **A checkpoint opens for evidence the day before it's due** (decided 2026-11-27): one due on 30 Nov takes evidence from 29 Nov, Lagos time; later checkpoints stay locked until then. The kickoff is open from the start.
- **Evidence only, never approval.** The business does not approve or deny checkpoint evidence (concerns go to chat or a dispute); late evidence is always accepted and recorded as late; a missed checkpoint never forfeits, holds or moves money, and never removes auto-release.
- **Final submission requirements** (links, publication screenshots, analytics with figures and a capture day, a written report) are the business's choice, independent of checkpoints, and apply to resubmissions too. The final submission is eligible once every checkpoint whose time has passed has evidence (late is fine); checkpoints still to come are closed by it. Then the normal 7-day countdown starts.
- **Escalation:** creators are reminded and warned first; a checkpoint more than 3 days overdue, warned at least 24 hours earlier, lets the business open the existing non-delivery dispute early. An admin decides as always.
- Per-click campaigns get checkpoints as information only and no final requirements. A campaign's checkpoint dates do not change after go-live.

Decided 2026-12-02 (Creator Hub and Hype; design `docs/superpowers/specs/2026-12-02-creator-hub-design.md`; how it works in §5 and §6.7):
- **A public page per creator on `pitchype.me/<handle>`**, same app and database. Creators pick the handle at sign-up; existing creators get one free change. Themes: 4 presets plus 8 accents. ~~No free colour picker (option A).~~ Changed 2026-12-04 (owner's decision): **creators may also pick their own four colours** (background, text, buttons, button text) over their theme, which still sets the shape; text and button text must reach 4.5:1 (the action refuses less, the editor offers white or black instead).
- **Hype:** ₦500 minimum (₦500,000 maximum), the fan pays the amount plus Paystack's charge only, Pitchype keeps 5% with no minimum, a 7-day hold, early release for 3% of what's held.
- **Chargebacks:** the creator's share comes out of their balance down to zero; Pitchype covers the rest and the creator owes it as debt, repaid from future Hypes or their balance; no withdrawal while it's owed. Paystack's chargeback fee is Pitchype's cost. An admin can turn early release off for a creator (or hide their page, which stops new Hypes).
- **Finance sees fan money on its own page** (`/admin/money/hypes`), and each future fan product gets its own.

Decided 2026-12-03 (rate card; design `docs/superpowers/specs/2026-12-03-rate-card-design.md`; how it works in §5 and §8):
- **A creator's prices are public when they publish a card**, on the Hub and `/creators/<handle>`, overriding the rule that signed-out visitors don't see rates (`docs/creator-directory-decisions.md` §2). The starting rate follows the cheapest active line while a card exists.
- **Ask first, pay after.** A brand's request is free and lasts 5 days; the creator accepts or declines; only an accepted request becomes a hire waiting for payment (48 hours), after which everything is the normal escrow flow.
- **Limits:** line price ₦5,000–₦1,000,000, at most one line per platform and kind (7 in all), quantity 1–5, brief 20–2,000 characters, one open request per brand per creator and 5 open per brand.
- **Deliver-by is fixed when the creator accepts** (today + 2 days + the line's turnaround), because a campaign's dates lock once it exists.
Decided 2026-11-27 (audience check; design `docs/superpowers/specs/2026-11-27-audience-check-design.md`; how it works in §5 "Audience check"; reasons in `docs/creator-directory-decisions.md` §6):
- **Four pieces:** admin-recorded checks now; TikTok connect, then YouTube and Instagram connect (our own integrations, not a creator-data service); later, clicks per 1,000 followers. All feed the same figures and flag.
- **Views only, facts plus a flag:** the median views of recent posts against followers, one format per platform; no likes, engagement rate, score or grade. The wording never says "fake" or "bought", and the flag is never public.
- **Cut-offs are per platform and set by an admin from real checks;** until one is set nothing on that platform is flagged.
- **A check's follower count updates the verified count**, even if that lowers a creator's range.
- **The campaign switch is offered, off by default,** and only an actual flag blocks; a business wanting checked creators only also turns on "Verified creators only".
- **Recheck:** one open request per platform, one per 7 days; flag changes and answered rechecks always email the creator.

Decided 2026-11-28 (hire ratings; design `docs/superpowers/specs/2026-11-28-hire-ratings-design.md`; how it works in §5 "Ratings" and §8):
- **Both sides rate each other** after a hire that started and settled: 1–5 stars and an optional comment. Only hires settled on or after the launch can be rated.
- **Double-blind:** hidden until both have rated or 14 days after settlement; editable until then, fixed after, and rating closes at the reveal.
- **Creator ratings are for businesses and admins; business ratings for creators, admins and that business.** Nothing public; no sorting or filtering by rating.
- **One voice per counterpart, nothing shown until 3 different raters.** The rated person sees every revealed rating they received.
- **Blocks, strikes and suspension don't stop rating or replying.** Contact details in a comment or reply are refused, not a strike.
- **One reply per rating, changeable for 7 days; the rated person can report; an admin hides (revealed ratings only) or unhides, with a reason.** Both people are told about a hiding, with the reason.
- **One reminder per side** when a hire becomes rateable; no dismiss control for the rate offer for now (`docs/TODO.md`).

Still open:
1. ~~Can one account be both a business and an influencer?~~ Decided above: no.
2. ~~Deadline to fund after approval before the approval expires.~~ Decided above (Stage 5): 48 hours.
3. ~~Maximum resubmission rounds after a denial, and the dispute process.~~ Decided above (Stage 7): 3 resubmissions; either side can dispute after a denial, the business also on non-delivery; an admin decides; the other side is asked to respond within 3 days and an admin aims to decide within 5 working days (shown as expectations, not enforced).
4. ~~Minimum payout amount and payout schedule.~~ Decided above (Stage 6): ₦1,000, on request, no schedule.
5. Whether negotiated prices can be changed after funding (default: no; cancel per §6.2, then re-engage).
6. ~~Influencer verification~~ Decided above (Stage 3): self-reported ranges plus bio-code verification by an admin.
7. Launch markets/currencies (NGN first? others later?).
8. Legal/regulatory structure for holding funds in escrow and in business wallets (see §6 flag).
9. Whether businesses can withdraw wallet balance to their bank (recommended: yes, on request).
10. Whether gambling/betting campaigns are allowed, and the full banned-categories list for the terms.
11. ~~Pay-per-click numbers.~~ (Rate proposals by creators were added 2026-11-22; see §5.) Decided 2026-11-18 (design `docs/superpowers/specs/2026-11-18-pay-per-click-design.md` §3): ₦50 minimum per click; ₦5,000 minimum budget per creator, each creator's share funded per hire; a 72-hour hold after the click window, then one settlement per hire (no weekly batches, no separate click payout minimum); the business fee is charged only on what was spent, never less than ₦500 or Paystack's charge on that payment.

---

## 13. Working agreement with Claude

- Show the plan briefly for non-trivial work; then build it. Don't over-explain trivial changes.
- Match the existing code style; don't reformat unrelated files.
- If you notice a bug or risk outside the task, report it; don't fix it unasked unless it's a one-line obvious fix, and say so.
- Say what you verified and what you didn't. Never claim a flow works if you didn't run it.
- When unsure whether something is over-engineering, it probably is: choose the simpler version and mention the trade-off.
- When you defer something (a dashboard step, polish, a known gap), add it to `docs/TODO.md`; tick items off there when they're done.
