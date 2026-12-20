# Rehire Offers ("Work with them again") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A business can offer a creator it already worked with a new, editable fixed-price job from a settled hire; accepting makes a normal hire waiting for payment.

**Architecture:** A new `rehire_offers` table and a handful of `security definer` functions copy the rate card's direct-ask pattern (`supabase/migrations/20261207102000_rate_card_requests.sql`, `20261207102100_accept_rate_request.sql`). Accepting creates a hidden campaign (`source = 'rehire'`), the creator's already-approved application, the usage agreement (UGC only) and an `awaiting_payment` engagement; the existing pay, escrow, review, dispute and rating flow takes over unchanged. No money function changes.

**Tech Stack:** Next.js App Router, Supabase Postgres (pgTAP), `node:test`, existing notification and email layers.

**Spec:** `docs/superpowers/specs/2026-12-20-rehire-offers-design.md` (owner-approved 2026-12-20). Read it and CLAUDE.md §2, §5 (Campaign, UGC campaigns, Rate card), §6, §7, §8 first. Start from `main` after PR #68 (UGC campaigns) is merged; branch name `rehire-offers`.

## Global Constraints

- Offer state `pending | accepted | declined | lapsed | withdrawn`; lasts **5 days** (`expires_at`); one open offer per business and creator; at most 5 open per business; at most 3 sent to one creator and 10 in all in any 24 hours (`offer_limit_reached`).
- Price: whole naira, **at least ₦5,000** (500,000 kobo); brief 20–2,000 characters; note 0–500 characters; contact details refused in brief and note, **no strike** (reuse the rate card's contact check). Decline reason 2–200 characters, optional.
- Eligible source hire: caller is the hire's business; `engagements.status in ('accepted','auto_released')` **and** `released_kobo = agreed_price_kobo` (a full release, the same rule as the UGC licence); campaign `payment_model = 'fixed'`; no per-click. Refused for a creator who is hidden, suspended or blocked with the business, a suspended business or one out of standing (`check_standing`); identity gate when on (`identity_verified`).
- The creator needs **no marketplace listing** (the prior hire is the relationship).
- Delivery date: at send, `deliver_by` must be at least **8 days** after today (Lagos); at accept it must still be at least **3 days** out, else `offer_dates_passed`. Accepting sets `pay_by` = now + 48 hours, `post_from` = today, `ends_on = deliver_by`, `applications_close_on` = today.
- Accepting is one transaction and locks the offer row first; everything it writes is new. A second accept, an accept after expiry, withdraw, decline or lapse is a clean refusal (`offer_closed`), never a double hire.
- UGC offers carry a frozen copy of the rights terms (`to_jsonb(ugc_campaign_terms)` shape). Accepting inserts the hidden campaign's `ugc_campaign_terms` row and the `usage_agreements` row (terms = that same jsonb, `accepted_at = now()`) in the same transaction, so the deferred `applications_ugc_agreement_required` trigger and `campaigns_ugc_shape_check` hold unchanged. A UGC hidden campaign has **no** `campaign_platforms` or `campaign_deliverables` rows (the shape triggers refuse them).
- `campaigns.source` becomes `check (source in ('campaign','rate_card','rehire'))`. A hidden campaign is `status = 'in_progress'`, never `open`, one place.
- Do **not** change `start_payment`, `record_card_payment`, `settle_money`, `settle_engagement_internal`, `approve_application`, `start_engagement`, `submit_work`, `apply_to_campaign`, `apply_to_ugc_campaign`, `transition_campaign`, `list_open_campaigns`, `open_campaign_count`.
- Notifications (all emailed `always`, never to the person who acted): `rehire_offer_received` (creator), `rehire_offer_accepted` (business, with the hire to pay for), `rehire_offer_declined` (business, with the reason if given), `rehire_offer_lapsed` (business). Each needs a case in `describeNotification` and `describeEmail` (a test fails otherwise).
- Migrations are additive and numbered from `20261221100000`; never edit an applied migration. pgTAP files use `begin; … rollback;`. Data access only in `src/lib/db/rehire.ts`. Refusal words in `src/lib/refusals.ts`. New pages get a skeleton in `loading.tsx` and are checked at 390px. Tokens only; no legal claims in copy.

## Review Focus

- A creator accepts after being suspended, or after the pair is blocked, or the business is suspended mid-offer: refused, nothing created (Task 4).
- An offer whose UGC rights terms break a table rule (no usage right ticked, 5 languages exceeded, unknown territory): refused at send, never discovered at accept (Task 3).
- The same business sends twice at once, or accept races withdraw or the daily lapse: exactly one outcome, at most one hire (Task 4, Task 8).
- The business edits the brief or note to carry a phone number, email or WhatsApp link: refused with the existing words, no strike (Task 3).
- An accepted offer's hire lapses unpaid after 48 hours: the business can send a **new** offer (the one-open-offer index must not block it) and the creator cannot re-accept the old one (Task 4).
- A hire that ended in a split, refund or creator fault shows no "Work with them again" and the function refuses it (Task 3, Task 6).

---

### Task 1: Table, source value and notice flags

**Files:**
- Create: `supabase/migrations/20261221100000_rehire_offers.sql`
- Create: `supabase/tests/rehire_offers_table.test.sql`

**Interfaces:**
- Produces: table `public.rehire_offers` (columns below), enum `public.rehire_offer_status`, `campaigns.source` allowing `'rehire'`, notification kinds `rehire_offer_received|accepted|declined|lapsed` added to `public.notification_kind`.
- Columns: `id uuid pk default gen_random_uuid()`, `business_id`, `creator_id` (users, on delete restrict, `business_id <> creator_id`), `source_engagement_id uuid references engagements on delete restrict`, `campaign_type text check in ('influencer','ugc')`, `title text` (3–120), `brief text`, `deliverables jsonb not null default '[]'` (influencer only: `[{platform, kind, quantity}]`), `terms jsonb` (UGC only), `price_kobo bigint check >= 500000`, `deliver_by date`, `note text null`, `status` (default `pending`), `decline_reason text null`, `expires_at timestamptz`, `decided_at`, `campaign_id`, `engagement_id` (nullable, set on accept), `created_at`, `updated_at`. Checks: brief/note/reason lengths as in Global Constraints; `(status = 'accepted') = (engagement_id is not null)`; `(campaign_type = 'ugc') = (terms is not null)`.
- Index: unique partial `rehire_offers_one_pending on (business_id, creator_id) where status = 'pending'`; indexes on `(creator_id, status)`, `(business_id, status)`, and `(expires_at) where status = 'pending'`.
- RLS on, `revoke all … from anon, authenticated`, `grant select` to authenticated with a policy: a person sees offers they sent or received, admins see all (copy the rate card policy).

- [ ] **Step 1: Write `rehire_offers_table.test.sql`** (plan(n)): table and enum exist; RLS enabled; `authenticated` cannot insert, update or delete; the unique partial index refuses a second pending offer for one pair but allows one after the first is `declined`; `(status='accepted') = (engagement_id is not null)` refused otherwise; `campaigns.source = 'rehire'` accepted and `'other'` refused; business sees its own offer and a stranger sees none (set role + `request.jwt.claims` with the **auth** id, as `supabase/tests/rate_card_requests.test.sql` does).
- [ ] **Step 2: Run it, expect FAIL** (`supabase test db supabase/tests/rehire_offers_table.test.sql` on a throwaway stack; never reset the owner's local database).
- [ ] **Step 3: Write the migration.** Widen the source check. Re-create `applications_notify()` from its **latest** definition (`supabase/migrations/20261207102100_accept_rate_request.sql` lines 24–74, unless a later migration redefined it: search `create or replace function public.applications_notify`) changing only `k.source = 'rate_card'` to `k.source <> 'campaign'`. Re-create `engagements_notify()` and `engagements_money_notify()` from `20261207102400_rate_card_review_fixes.sql` (check for later redefinitions) changing only `k.source = 'rate_card'` to `k.source <> 'campaign'` (the fact keeps its name `rate_card`; it now means "came from a direct offer or request"). Add the four notification kinds (`alter type public.notification_kind add value if not exists …`, in the style of `supabase/migrations/20261207101900_*`).
- [ ] **Step 4: Run the test and the existing `rate_card_*` and `engagement_*` pgTAP files, expect PASS.**
- [ ] **Step 5: Commit** `Add rehire offers table and widen the hidden campaign source`.

### Task 2: Offer rules and words (pure TypeScript)

**Files:**
- Create: `src/lib/rehire.ts`, `src/lib/rehire.test.ts`
- Modify: `src/lib/refusals.ts`

**Interfaces:**
- Consumes: `parseUgcForm`-style helpers in `src/lib/ugc.ts` for the UGC terms (reuse, do not re-implement), `contactDetailsProblem`-style check used by `src/lib/rate-card.ts` for the brief and note, `feeBreakdown`-style functions in `src/lib/fees.ts` for the preview, `lagosToday` helper if one exists in `src/lib/`.
- Produces (exact names):
  - `checkRehireOffer(input: RehireOfferInput, today: string): { ok: true; offer: CheckedRehireOffer } | { ok: false; field: string; message: string }` where `RehireOfferInput = { campaignType: "influencer" | "ugc"; title: string; brief: string; priceNaira: string; deliverBy: string; note: string; deliverables: {platform: string; kind: string; quantity: string}[]; terms: Record<string, unknown> | null }`.
  - `rehireOfferWords(state, expiresAt, now): string` (the state line shown to both people, like `requestStateWords` in `src/lib/rate-card.ts`).
  - `rehireFeePreview(priceKobo: number): { priceKobo; businessFeeKobo; businessPaysKobo }` (price plus 5%, minimum ₦500, from `fees.ts`).
  - `REHIRE_LIMITS` constant object: `{ minPriceKobo: 500000, briefMin: 20, briefMax: 2000, noteMax: 500, reasonMin: 2, reasonMax: 200, offerDays: 5, minDaysAhead: 8 }`.
- Refusal words added for the DB codes: `offer_closed`, `offer_limit_reached`, `offer_dates_passed`, `offer_not_allowed`, `hire_not_rehireable`, `open_offer_exists`, `no_such_offer` (plain, in the existing tone, naming what to do next).

- [ ] **Step 1: Write failing tests** in `src/lib/rehire.test.ts` (`node:test`): price below ₦5,000 and a non-whole-naira value refused; `deliverBy` less than 8 days ahead refused, exactly 8 accepted; brief of 19 characters and 2,001 refused; note of 501 refused; a phone number, an email and a `wa.me` link in brief or note refused with the same words as the rate card; a UGC offer with no usage right ticked is refused by reusing the UGC parser's message; an influencer offer needs 1–6 deliverables from the allowed kinds; an influencer offer with `terms` set, and a UGC offer with deliverables, are refused; the preview for ₦40,000 is ₦42,000; the state words for each state and a countdown under a day.
- [ ] **Step 2: Run, expect FAIL.** `node --experimental-strip-types --test src/lib/rehire.test.ts`
- [ ] **Step 3: Implement** the signatures above in `src/lib/rehire.ts`; add the refusal words.
- [ ] **Step 4: Run, expect PASS; run typecheck and lint.**
- [ ] **Step 5: Commit** `Add the rehire offer rules and words`.

### Task 3: Prefill, send, withdraw, decline, lapse and list

**Files:**
- Create: `supabase/migrations/20261221100100_rehire_offer_functions.sql`
- Create: `supabase/tests/rehire_offers_send.test.sql`

**Interfaces:**
- Produces (all `security definer`, `set search_path = ''`, `revoke all … from public, anon`, then the grants shown; each locks the offer row first):
  - `rehire_prefill(engagement uuid) returns jsonb` (business, `authenticated`): `{ campaign_type, title, brief, price_kobo, deliverables, terms, creator_name, engagement_id }` from the settled hire's campaign (terms = `to_jsonb(ugc_campaign_terms)` minus `campaign_id`; deliverables from `campaign_deliverables`); raises `hire_not_rehireable` unless the eligibility in Global Constraints holds, `no_such_engagement` for any hire that isn't the caller's.
  - `send_rehire_offer(source_engagement uuid, offer_title text, offer_brief text, offer_price_kobo bigint, offer_deliver_by date, offer_note text, offer_deliverables jsonb, offer_terms jsonb) returns uuid` (`authenticated`): re-checks eligibility, standing, blocks, suspension and identity; applies the limits (`open_offer_exists`, `offer_limit_reached`); refuses contact details in brief and note (`contact_details`, no strike; copy `send_rate_request()`'s call, see `20261207102400`); validates deliverables against the allowed platform/kind pairs (`deliverable_kind_allowed`) for an influencer offer; for UGC validates the terms by building a `public.ugc_campaign_terms` value with `jsonb_populate_record` and checking the same table rules in a block that raises `offer_terms_invalid` on `check_violation` (use a savepoint-style `begin … exception when check_violation` around a trial insert into a **temporary** table `create temp table … (like public.ugc_campaign_terms including constraints)` or an equivalent that runs the real CHECK constraints; the builder picks the simplest approach that enforces the real constraints and says which); sets `expires_at = now() + interval '5 days'`; notifies the creator (`rehire_offer_received`, facts: offer id, business name, title, price, deliver_by).
  - `decline_rehire_offer(offer uuid, reason text default null)` (creator), `withdraw_rehire_offer(offer uuid)` (business, pending only), `lapse_due_rehire_offers(who uuid default null)` (internal, applied on read and by `lapse_rehire_offers()`), `lapse_rehire_offers()` (`service_role`, for the daily job; notifies the business once per lapsed offer, `rehire_offer_lapsed`), `my_rehire_offers()` (both roles, same shape idea as `my_rate_requests()`: the caller's offers with the other person's name, state, price, dates, and for the creator the terms jsonb).
- Consumes: `public.check_standing`, `public.identity_verified`, `public.is_blocked_between`, `public.is_suspended`, `public.lagos_today`, `public.display_name_of`, `public.notify`.

- [ ] **Step 1: Write `rehire_offers_send.test.sql`**: prefill works for the owner of a full-release UGC hire and a fixed influencer hire; refused (`hire_not_rehireable`) for a split, a refund, a creator-fault refund, a per-click hire, an unsettled hire and another business's hire; send creates one `pending` offer and one `rehire_offer_received` notification; second send to the same creator is `open_offer_exists`; the 4th send to one creator in 24 hours and the 11th overall are `offer_limit_reached`; the 6th open offer is refused; contact details in brief and in note refused and **no strike row** written; a UGC offer with no usage right ticked refused (`offer_terms_invalid`); deliver_by 7 days out refused, 8 accepted; blocked pair, suspended creator and suspended business refused; decline with and without a reason (reason of 1 and 201 characters refused), notification to the business; withdraw (pending only) and no notification to the creator; lapse after `expires_at` moves state and notifies once, a second run notifies nobody; `my_rehire_offers()` shows each side only its own; grants (anon and the wrong role refused).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Write the migration** (functions above).
- [ ] **Step 4: Run the new file and `rate_card_requests.test.sql`, `ugc_*.test.sql`; expect PASS.**
- [ ] **Step 5: Commit** `Add the rehire offer send, decline, withdraw and lapse functions`.

### Task 4: Accepting an offer

**Files:**
- Create: `supabase/migrations/20261221100200_accept_rehire_offer.sql`
- Create: `supabase/tests/rehire_offers_accept.test.sql`

**Interfaces:**
- Produces: `accept_rehire_offer(offer uuid, accept_usage_terms boolean default false) returns uuid` (creator, `authenticated`; returns the engagement id). Mirrors `accept_rate_request()` (read `20261207102100_accept_rate_request.sql` lines 105–208): lock the offer, `offer_closed` unless `pending` and not expired, `check_standing`, `identity_required`, blocks and suspension (`offer_not_allowed`), `offer_dates_passed` unless `deliver_by >= lagos_today() + 3`. A UGC offer needs `accept_usage_terms = true` (`usage_terms_not_accepted`, same code as applying). Inserts: the hidden campaign (`business_id`, `status 'in_progress'`, title, brief, `payment_model 'fixed'`, `price_kobo`, `places 1`, `applications_close_on` today, `post_from` today, `deliver_by`, `ends_on = deliver_by`, `published_at now()`, `source 'rehire'`, `campaign_type`), for influencer offers its `campaign_platforms` (distinct platforms) and `campaign_deliverables` rows from the offer, for UGC offers its `ugc_campaign_terms` row from the frozen terms (`jsonb_populate_record` with `campaign_id` replaced), the application (`status 'approved'`), for UGC the `usage_agreements` row (`terms` = the frozen jsonb, `on conflict do nothing`), the engagement (`agreed_price_kobo = price_kobo`, `pay_by = now() + interval '48 hours'`); then sets the offer `accepted`, `decided_at`, `campaign_id`, `engagement_id`; notifies the business (`rehire_offer_accepted`, facts: offer id, creator name, title, total price, `engagement_id`). Insert order matters: the campaign must exist as `ugc` with terms before the application insert commits (the deferred trigger checks at commit).
- If inserting the UGC terms raises `check_violation`, raise `offer_terms_invalid` (defence in depth; send already validated).

- [ ] **Step 1: Write `rehire_offers_accept.test.sql`**: accepting an influencer offer creates exactly one hidden campaign (`source 'rehire'`, `in_progress`, one place), its platform and deliverable rows, an approved application, an `awaiting_payment` engagement at the offered price with `pay_by` ~48 hours out, no `application_received` notification to the business, and an `rehire_offer_accepted` one; accepting a UGC offer additionally creates the terms row and the `usage_agreements` row whose terms equal the offer's, with no platform or deliverable rows, and the deferred trigger is satisfied at commit; UGC without `accept_usage_terms` is refused; a second accept is `offer_closed`; accept after `expires_at`, after withdraw, after decline and after lapse is `offer_closed`; refused when the pair is blocked, the creator or business is suspended, the creator is out of standing, or `deliver_by` is under 3 days away (`offer_dates_passed`); the hidden campaign does not appear in `list_open_campaigns()`, `open_campaign_count()`, `open_ugc_campaign_count()`, the business's own campaign list (`source = 'campaign'` filter), `admin_platform_overview()` counts or the admin review queue; the source hire, source campaign and ledger are untouched (counts of `ledger_entries` equal before and after); the new hire can be paid through `start_payment()` + `record_card_payment()` and settles normally (one happy path to `accepted` with the licence window for a UGC hire via `hire_usage_agreement()`); when the new hire lapses unpaid (`expire_unpaid_engagements()`), the business can send a **new** offer and the creator cannot accept the old one.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run the new file, `funding.test.sql`, `settlement.test.sql`, `rate_card_accept.test.sql`, `ugc_agreements.test.sql`, `ugc_shape.test.sql`; expect PASS.**
- [ ] **Step 5: Commit** `Add accepting a rehire offer`.

### Task 5: Data access and server actions

**Files:**
- Create: `src/lib/db/rehire.ts`, `src/app/(portal)/(business)/business/engagements/[id]/rehire/actions.ts`
- Modify: `src/app/(portal)/(influencer)/requests/actions.ts`, `src/app/(portal)/(business)/business/requests/actions.ts`, `src/lib/db/rate-card.ts` (`isRateCardOrder` widened to `source <> 'campaign'`, comment updated), `src/types/database.ts` (regenerate)

**Interfaces:**
- Produces in `src/lib/db/rehire.ts` (plain functions, the only code calling the rehire RPCs): `getRehirePrefill(engagementId)`, `sendRehireOffer(input: CheckedRehireOffer & { engagementId: string })`, `acceptRehireOffer(offerId, acceptUsageTerms)`, `declineRehireOffer(offerId, reason?)`, `withdrawRehireOffer(offerId)`, `myRehireOffers()`; each throws `new Error(\`… failed (${error.code})\`)` and maps the DB's refusal messages through `src/lib/refusals.ts` the way `src/lib/db/rate-card.ts` does.
- Actions follow authenticate → authorize → validate (`checkRehireOffer`) → act, and refresh the pages they change; the send action redirects to `/business/requests#offers` on success.

- [ ] **Step 1: Write failing tests** for the refusal mapping (every new DB code has words; a test iterates the code list from Task 2) and for the action input parsing (form data to `RehireOfferInput`) in `src/lib/rehire.test.ts` or a sibling test file next to the action parser if one exists.
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: `npm run typecheck`, lint, tests PASS.**
- [ ] **Step 5: Commit** `Add rehire offer data access and actions`.

### Task 6: Business screens

**Files:**
- Create: `src/app/(portal)/(business)/business/engagements/[id]/rehire/page.tsx`, `loading.tsx`, `rehire-form.tsx`
- Modify: `src/app/(portal)/(business)/business/engagements/[id]/page.tsx` (button), `src/app/(portal)/(business)/business/requests/page.tsx` (offers section next to requests; Withdraw while pending; "Pay now" with the deadline once accepted), its `loading.tsx` if shaped differently

**Interfaces:**
- Consumes: `getRehirePrefill`, `checkRehireOffer`, `rehireOfferWords`, `rehireFeePreview`, the UGC `RightsFields` and `UgcTermsCard` components (reuse for UGC offers; do not copy them), `businessHireLinks` (offer pages' crumbs lead to Requests).
- The "Work with them again" button appears on the hire page only when the DB says the hire is rehireable (call `getRehirePrefill` in a try and treat `hire_not_rehireable` as "no button"; no client-side guessing). The form is pre-filled and fully editable (title, brief, price, delivery date, note; UGC: the same rights fields as the campaign form; influencer: the deliverables list); it shows the fee preview ("You pay ₦X: ₦Y to the creator plus our 5%") and the line that nothing is charged until the creator accepts.

- [ ] **Step 1:** Write unit tests for any new pure view helper (button visibility mapping, offer row words) next to it; run FAIL.
- [ ] **Step 2: Implement** the pages, form and list sections; skeletons from `src/components/ui/skeleton.tsx` wrapped in `PageLoading`; design tokens only; `docs/DESIGN_SYSTEM.md` extended if a new pattern appears.
- [ ] **Step 3:** Run typecheck, lint, tests; headless-Chrome check at 1280px and 390px against a throwaway stack with seeded users (see `.superpowers` history in the UGC work for the pattern; never copy `.env.local`, blank live third-party keys): button on an eligible hire, none on a refunded one; form pre-filled; send; offer shows Pending with Withdraw; withdraw works. Record what was and was not checked.
- [ ] **Step 4: Commit** `Add the Work with them again screens for businesses`.

### Task 7: Creator screens and notices

**Files:**
- Modify: `src/app/(portal)/(influencer)/requests/page.tsx` (offers beside rate-card requests; decided ones as history), `answer-form.tsx` or a new `offer-answer.tsx` (Accept with the UGC terms card and agreement tick; Decline with an optional reason), `loading.tsx`
- Modify: `src/lib/notifications.ts`, `src/lib/notification-email-copy.ts`, `src/lib/notification-email.ts` (`EMAIL_POLICY`: all four `always`), their tests; the hire-notice wording where `d.rate_card === true` (three places in `notification-email-copy.ts` and one in `notifications.ts`): neutral words so they read correctly for a request and an offer ("send a new request or offer instead of 'send a new request'")

**Interfaces:**
- A UGC offer shows the same `UgcTermsCard` (viewer `creator`) and the agreement box as the apply screen, before the Accept button at every width; an influencer offer shows the deliverables list and price; both show deliver-by, the 5-day answer window and what the creator earns net of the 5% creator fee (`creatorNet` helper in `fees.ts`).
- Notification words: received ("{business} offered you {title}: ₦X by {date}"), accepted ("{creator} accepted. Pay within 48 hours"), declined (with reason when present), lapsed; links go to `/requests` (creator) and `/business/requests` or the hire's pay page (business). Emails via `describeEmail` in the existing tone (upbeat on good news, plain on bad, no emoji).

- [ ] **Step 1:** Failing tests: every new kind has bell words and email copy (the repo's existing coverage test fails otherwise), the `rate_card` flag wording is neutral and still passes the existing rate-card copy tests; run FAIL.
- [ ] **Step 2: Implement.** **Step 3:** typecheck, lint, full `npm test`; browser check at 1280px and 390px: creator sees the offer, UGC terms and agreement before Accept, accepts, lands on the job awaiting payment; business gets the notice and pays through the normal pay page (fund through the real DB functions as the UGC work did; Paystack checkout is not exercised, say so).
- [ ] **Step 4: Commit** `Add the Work with them again screens and notices for creators`.

### Task 8: Daily lapse, race scenarios, docs

**Files:**
- Modify: `src/app/api/cron/review-deadlines/route.ts` (call `lapse_rehire_offers()` beside `lapse_rate_requests()`, report `rehireOffersLapsed`), its test; `scripts/money-race.mjs` (and `scripts/money-race-lib.mjs` if helpers are needed)
- Modify: `CLAUDE.md` (§5: a "Rehire offers" paragraph after the Rate card section: flow, limits, source value, no money function changed, migrations list; §8: the four notification kinds; §4 layout lines), `docs/TODO.md` (new section: what was not covered; invite-only campaigns and offers to several creators stay open), `docs/campaign-spec-decisions.md` (a short note), `docs/DESIGN_SYSTEM.md` if a pattern was added; copy the approved design to `docs/superpowers/specs/2026-12-20-rehire-offers-design.md` and this plan to `docs/superpowers/plans/2026-12-20-rehire-offers.md` and set the design's status line to implemented

**Interfaces:**
- New money-race scenarios (next free numbers after the current last in `scripts/money-race.mjs`, which main's PR #67 extended; check the file): accept the same offer five times at once (one hire); accept against withdraw (one outcome, at most one hire); accept against `lapse_rehire_offers()`; the same business sending two offers to one creator at once (one pending). Each ends with one outcome and at most one hire, like scenarios 37–40.

- [ ] **Step 1:** Add the cron call and a failing test for its response shape; implement; PASS.
- [ ] **Step 2:** Add the four race scenarios; run `scripts/money-race.mjs` against a throwaway database (never the owner's local one); all scenarios pass, including the existing ones; record the counts.
- [ ] **Step 3:** Write the docs; run `npm run lint`, typecheck, `npm test`, and the full pgTAP suite on a rebuilt throwaway stack; record totals.
- [ ] **Step 4: Commit** `Lapse rehire offers daily, add race tests and document the feature`.
