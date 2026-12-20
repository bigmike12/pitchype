# UGC Campaigns (Project 1: fixed-price UGC) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A business can create, list and hire creators for a fixed-price UGC campaign with recorded usage rights, and creators can find, apply to, deliver and be paid for it, on the existing hire and escrow flow.

**Architecture:** `campaigns.campaign_type` (`influencer` | `ugc`) is independent of `payment_model`. UGC terms and rights live in side tables; the creator's acceptance is frozen into `usage_agreements` in the same transaction as the application (a deferred trigger refuses an application without one). No money function changes. Delivery is by allow-listed links, scanned on submit.

**Tech Stack:** Next.js App Router + TypeScript strict, Supabase Postgres (SQL migrations, pgTAP), `node:test` for unit tests, Tailwind + existing `src/components/ui`.

**Spec:** `docs/superpowers/specs/2026-12-19-ugc-campaigns-design.md` (read it first; section numbers below refer to it).

## Global Constraints

- Schema changes only as new migrations `supabase/migrations/2026122xxxxxxx_*.sql` (timestamps after `20261219100100`); never edit an applied migration; additive only, nothing dropped except the one `list_open_campaigns` signature replaced in Task 3.
- **Do not change** `start_payment`, `record_card_payment`, `settle_money`, `settle_engagement_internal`, `approve_application`, `apply_to_campaign`, `start_engagement`, `submit_work`, `accept_submission`, `decide_dispute`. Existing influencer campaigns must behave exactly as before (CLAUDE.md §2, spec §2 anti-goals).
- UGC is fixed-price only: `price_kobo` whole naira, minimum ₦5,000 (`MIN_PRICE_NAIRA`), places 1–500; fees stay 5% + 5% (min ₦500).
- RLS default deny on every new table; every function authenticates, authorises role and ownership, validates, then acts; `security definer` functions set `search_path = ''`.
- All free text goes through the existing contact-details check (`src/lib/contact-details.ts`); no new dependencies; no new storage bucket; no hosted video.
- Product copy makes no legal claim about the licence; it says what was ticked and when each side accepted (CLAUDE.md §6.4).
- Every new page gets a skeleton fallback built from `src/components/ui/skeleton.tsx` wrapped in `PageLoading`, and is checked at 390px. Tokens only; no new hex values.
- Local testing: use Homebrew node first on PATH (`/opt/homebrew/bin`); run pgTAP on a **throwaway** Supabase stack (copy `supabase/` to the scratchpad, `project_id = "pitchype-check"`, shifted ports, Homebrew `supabase` v2.65.5), never `supabase db reset` the owner's local DB; regenerate `src/types/database.ts` from that throwaway stack; do not kill the owner's dev server (port 3030).
- Never push migrations to the hosted Supabase project; the owner approves that separately after a dry run. Work on a branch `ugc-campaigns`. Commit steps below run only once the owner has said commits are wanted; end commit messages with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Tests: pure logic in `src/lib/*.test.ts` (`node:test`, `node:assert/strict`); database rules in `supabase/tests/*.test.sql` (pgTAP, `begin; … rollback;` with its own fixtures). Run `npm run typecheck`, `npm run lint`, `npm test` before each stage's last task.

## Review Focus

1. A UGC campaign showing up in influencer browse, counts or creator-facing lists, or an influencer campaign in UGC browse (pinned in Task 3).
2. A creator applying to a UGC campaign through plain `apply_to_campaign()` and skipping the agreement (pinned in Task 4).
3. A business changing rights, terms or type after submit (pinned in Task 1).
4. A delivered link on a disallowed host, an unsafe link, or fewer links than deliverables (pinned in Task 10).
5. Who can read the agreement and the sample links: strangers and other creators must get nothing; licence state for refunds and splits is `none` (pinned in Task 4).

---

## Stage 1: Database foundation

### Task 1: Campaign type and UGC terms

**Files:**
- Create: `supabase/migrations/20261220100000_ugc_campaign_terms.sql`
- Test: `supabase/tests/ugc_campaigns.test.sql`

**Interfaces:**
- Produces: `campaigns.campaign_type text not null default 'influencer'`; table `public.ugc_campaign_terms`; constraint `campaigns_ugc_fixed_check`. Later tasks read these exact column names.

- [ ] **Step 1: Write the failing pgTAP file `ugc_campaigns.test.sql`** (fixtures: one business, one creator, one admin, as in `hub_work.test.sql`). Assertions: new campaigns default to `influencer`; `campaign_type` outside the two values is refused; a `ugc` campaign with `payment_model = 'per_click'` is refused; a `ugc_campaign_terms` row with no usage right ticked is refused; `rights_months = 5` refused; `rights_months is null` accepted; `deliverables_per_creator = 11` refused; `script_mode = 'provided'` with a null `script` refused; changing `campaign_type` on a non-draft campaign raises; updating any terms column after the campaign leaves `draft` raises (SQLSTATE `42501`); RLS is on for the new table and `authenticated` has no direct insert/update/select grant on it.
- [ ] **Step 2: Run it on the throwaway stack and confirm it fails** (`supabase test db`; expect missing column/table).
- [ ] **Step 3: Write the migration.**
  - `alter table public.campaigns add column campaign_type text not null default 'influencer' check (campaign_type in ('influencer','ugc'))` plus `campaigns_ugc_fixed_check check (campaign_type <> 'ugc' or payment_model = 'fixed')`.
  - A guard trigger `campaigns_type_guard` (before update, security invoker, like `campaigns_content_style_guard` in `20261216100300`) that refuses a change of `campaign_type` once `old.status <> 'draft'`. Do **not** grant `authenticated` insert or update on `campaign_type`; only the definer function in Task 2 sets it.
  - `public.ugc_campaign_terms` (`campaign_id uuid primary key references campaigns on delete cascade`) with columns and checks exactly as spec §5.2: `product` (2–200), `objective` (1–300), `content_format` in (`video`,`image`,`carousel`,`mixed`), `usage_platforms text[]` (max 6), `max_video_seconds smallint` (null or 5–600), `deliverables_per_creator smallint` (1–10), `talking_points`, `dos`, `donts` as `text[]` (each max 8 items, each item 1–200 characters), `script_mode` in (`provided`,`optional`,`creator_writes`), `script` (null unless `provided`, then 1–2000 characters), `languages text[]` (max 5), `equipment_note` (null or 1–300), `samples_required boolean not null default true`, `rights_organic_social`, `rights_paid_ads`, `rights_website`, `rights_product_pages`, `rights_email`, `rights_repost_by_others` (all `boolean not null default false`), `rights_portfolio boolean not null default true`, `rights_months smallint` (null or in 3, 6, 12, 24), `rights_territory` in (`nigeria`,`africa`,`worldwide`) not null, check at least one of the five usage ticks is true. Enable RLS, add no policies, `revoke all … from anon, authenticated`.
  - A before-update trigger refusing any change to a terms row whose campaign is not a draft (`42501`, message "UGC terms are locked once a campaign is submitted").
  - Index: none beyond the primary key.
- [ ] **Step 4: Re-run the file; expect all assertions pass.**
- [ ] **Step 5: Commit** (`Add UGC campaign type and terms tables`).

### Task 2: Saving a UGC draft and submitting it

**Files:**
- Create: `supabase/migrations/20261220100100_ugc_save_and_submit.sql`
- Test: `supabase/tests/ugc_campaigns.test.sql` (extend; raise `plan()`)

**Interfaces:**
- Consumes: Task 1 tables; latest `transition_campaign(uuid, text, text)` from `20261219100100_platform_domains_and_link_scans.sql`; `save_campaign_draft(...)` from `20261216100300`.
- Produces: `public.save_ugc_campaign_draft(campaign_id uuid, shared jsonb, terms jsonb) returns uuid`; `transition_campaign()` with a UGC branch. `shared` keys: `title, brief, guidelines, niches (text[]), states (text[]), price_kobo, places, applications_close_on, deliver_by, content_style`. `terms` keys are the Task 1 column names.

- [ ] **Step 1: Extend the tests.** (a) A business creates a UGC draft through `save_ugc_campaign_draft(null, …)`: the campaign has `campaign_type = 'ugc'`, no `campaign_platforms` or `campaign_deliverables` rows, a terms row. (b) Updating the draft with the same id changes the shared fields and terms. (c) Calling it with an influencer campaign's id raises `wrong_campaign_type` (P0001); another business's id raises `no_such_campaign` (P0002 pattern of `save_campaign_draft`); a creator calling it is refused; a non-draft id is refused. (d) `submit` on a complete UGC draft with no platforms succeeds: status `pending_review` for a business with no approved campaign, `open` for a trusted business with no attachments, `pending_review` when an attachment link exists. (e) `submit` with the terms row missing raises `ugc_terms_incomplete` (P0001) (delete the row in the test fixture to simulate). (f) **Regression:** an influencer campaign with no deliverables still raises `every platform needs at least one deliverable`, and one without `post_from` still raises `timeline_required`. (g) `approve` on a UGC campaign in `pending_review` with null `post_from` succeeds.
- [ ] **Step 2: Run and confirm failures.**
- [ ] **Step 3: Implement `save_ugc_campaign_draft`** as `security definer`, `set search_path = ''`: check caller is a business (`current_user_role()`), owns the campaign if an id is given, and it is a draft of type `ugc`; for a new one call `save_campaign_draft()` with `payment_model 'fixed'`, `platforms '[]'`, `deliverables '[]'`, null `post_from`/`ends_on`, then `update campaigns set campaign_type = 'ugc'`; upsert the terms row. One atomic call. Contact-details checks stay in TypeScript, as for influencer campaigns (they are not in `save_campaign_draft` either).
- [ ] **Step 4: Re-create `transition_campaign()`** by copying `20261219100100`'s full body and changing only `submit`: when `c.campaign_type = 'ugc'`, require a terms row (else `ugc_terms_incomplete`), skip the platform/deliverable check, skip the `timeline_required`/`timeline_in_past` and `generate_campaign_checkpoints` block, and keep the deadline check, link-unsafe check, link-scan state and the trusted-business rule unchanged. Keep `revoke`/`grant` lines identical.
- [ ] **Step 5: Re-run the whole file and also `supabase/tests/campaign*`, `transition*`, `identity_gates*` suites that touch `transition_campaign`; expect all pass.**
- [ ] **Step 6: Commit** (`Save and submit UGC campaigns`).

### Task 3: Keep UGC and influencer campaigns apart in lists

**Files:**
- Create: `supabase/migrations/20261220100200_ugc_browse.sql`
- Test: `supabase/tests/ugc_browse.test.sql`

**Interfaces:**
- Consumes: `campaign_card` from `20261216100400`; `list_open_campaigns` (7 arguments) from `20261216100500`; `open_campaign_count` from `20261110100100`.
- Produces: `list_open_campaigns(..., campaign_type_filter text default 'influencer')` (8 arguments); `open_ugc_campaign_count() returns integer`; `campaign_card()` with keys `campaign_type` and `ugc` (object for UGC, JSON null otherwise). The `ugc` object has the terms columns except `campaign_id`.

- [ ] **Step 1: Write `ugc_browse.test.sql`.** Fixtures: one open influencer campaign and one open UGC campaign, a creator, a business, an admin. Assertions: `list_open_campaigns()` with defaults returns the influencer one only; with `campaign_type_filter => 'ugc'` returns the UGC one only; `open_campaign_count()` counts influencer only and `open_ugc_campaign_count()` UGC only; the UGC card has `ugc.deliverables_per_creator` and `campaign_type = 'ugc'`, the influencer card has `ugc` null; `get_campaign()` for the creator returns the UGC `ugc` object; a suspended business's UGC campaign is not listed; `campaign_problems()` for a creator with no platform matching returns `[]` on a UGC campaign and still returns `niche` when niches don't match; a draft UGC campaign is not visible to a creator.
- [ ] **Step 2: Run, confirm failure.**
- [ ] **Step 3: Write the migration.** `drop function public.list_open_campaigns(text, public.social_platform, boolean, integer, integer, text, text);` then create the 8-argument version (a copy of the body in `20261216100500`, adding `and k.campaign_type = campaign_type_filter`), with the same `revoke`/`grant`. Re-create `open_campaign_count()` to add `and k.campaign_type = 'influencer'`, and add `open_ugc_campaign_count()` with the same grants as its sibling. Re-create `campaign_card()` as a copy of `20261216100400` plus the two keys.
- [ ] **Step 4: Find every other creator-facing reader of campaigns.** Run `grep -rn "campaigns" src/lib/db/*.ts supabase/migrations/*.sql | grep -i "open"` and read each hit (home page "matching campaigns", `countQualifyingCreators`, marketing counts). Any creator-facing list that should show only influencer campaigns gets `campaign_type = 'influencer'` in a new migration function re-creation or in its query, with an assertion added to `ugc_browse.test.sql`. List what you changed in the commit message.
- [ ] **Step 5: Run `ugc_browse`, `ugc_campaigns`, and the existing campaign and application suites; expect pass.**
- [ ] **Step 6: Commit** (`Keep UGC campaigns out of influencer browse`).

### Task 4: Applications, samples and the usage agreement

**Files:**
- Create: `supabase/migrations/20261220100300_ugc_applications.sql`
- Test: `supabase/tests/ugc_agreements.test.sql`
- Modify: `src/types/database.ts` (regenerate from the throwaway stack with `npm run db:types`)

**Interfaces:**
- Consumes: `apply_to_campaign(uuid, bigint, text) returns uuid` (application id); `engagements` columns `released_kobo`, `settled_at`, `status`, `agreed_price_kobo`, `approved_at`.
- Produces: tables `application_samples`, `usage_agreements`; `apply_to_ugc_campaign(campaign uuid, proposed_price_kobo bigint, note text, sample_links jsonb, accept boolean) returns uuid`; `hire_usage_agreement(engagement uuid) returns jsonb` with keys `terms`, `creator_accepted_at`, `business_approved_at`, `licence` = `{state: 'pending'|'active'|'ended'|'none', starts_at, ends_at}`; refusal codes `usage_terms_not_accepted`, `samples_required`, `samples_invalid`, `no_such_engagement`, `wrong_campaign_type` (all P0001).

- [ ] **Step 1: Write `ugc_agreements.test.sql`.** (a) `apply_to_ugc_campaign(..., accept := false)` raises `usage_terms_not_accepted`. (b) With `accept := true` and two sample links: one `applications` row, two `application_samples` rows (positions 1, 2), one `usage_agreements` row whose `terms` equals the campaign's terms at that moment. (c) A campaign with `samples_required` and zero links raises `samples_required`. (d) Four links or a non-https link raises `samples_invalid` (P0001). (e) **Bypass:** a creator calls plain `apply_to_campaign()` on a UGC campaign: with `set constraints all immediate` the transaction raises `usage_terms_not_accepted`; the same call on an influencer campaign still succeeds. (f) Re-applying after a lapse through `apply_to_ugc_campaign` keeps the first `accepted_at`. (g) RLS: neither a stranger creator nor another business can read `application_samples` or call `hire_usage_agreement` for someone else's hire (raises `no_such_engagement`); the hire's two parties and an admin can. (h) Licence state: unsettled hire `pending`; released in full with `released_kobo = agreed_price_kobo` is `active` with `ends_at = settled_at + rights_months months` (null `ends_at` when `rights_months` is null); a `refunded` hire and a split (`released_kobo < agreed_price_kobo`) are `none`; an `active` hire past its end is `ended`.
- [ ] **Step 2: Run, confirm failure.**
- [ ] **Step 3: Write the migration.** `application_samples(application_id references applications on delete cascade, position smallint 1–3, url text 1–500 starting with 'https://', caption text null or 1–100, primary key (application_id, position))`; `usage_agreements(application_id primary key references applications on delete cascade, campaign_id references campaigns, creator_id references users, terms jsonb not null, accepted_at timestamptz not null default now())`; RLS on both with no policies and no grants to `anon`/`authenticated`. `apply_to_ugc_campaign` is `security definer`: refuse non-UGC campaigns (`wrong_campaign_type`), `accept` false, missing samples when required; call `public.apply_to_campaign(...)`; replace the application's samples; `insert … on conflict do nothing` into `usage_agreements` with `terms = to_jsonb(ugc_campaign_terms row)`. A deferred constraint trigger `applications_ugc_agreement_required` (`after insert on applications`, `deferrable initially deferred`, `for each row`) raises `usage_terms_not_accepted` when the campaign is `ugc` and no agreement row exists for the application at commit. `hire_usage_agreement` is `security definer`, readable by the engagement's business, creator and admins only. Grants as sibling functions (`revoke … from public, anon; grant … to authenticated`).
- [ ] **Step 4: Re-run `ugc_agreements`, plus the existing application and identity-gate suites; expect pass.**
- [ ] **Step 5: Regenerate types** (`npm run db:types` against the throwaway stack) and run `npm run typecheck`.
- [ ] **Step 6: Commit** (`Record usage agreements when applying to UGC campaigns`).

---

## Stage 2: Business side

### Task 5: UGC rules in one pure module

**Files:**
- Create: `src/lib/ugc.ts`
- Test: `src/lib/ugc.test.ts`

**Interfaces:**
- Consumes: `checkContactDetails` (or the equivalent exported by `src/lib/contact-details.ts`), `parsePrice`, `MIN_PRICE_NAIRA`, `CONTENT_STYLES`, `ATTACHMENT_LINK_HOSTS` from `src/lib/campaign.ts`.
- Produces (exact names, used by Tasks 6–12):
  - constants `UGC_CONTENT_FORMATS`, `UGC_SCRIPT_MODES`, `UGC_RIGHTS` (the five usage keys with labels), `UGC_RIGHTS_MONTHS = [3, 6, 12, 24]`, `UGC_TERRITORIES`, `UGC_LANGUAGES`, `UGC_DELIVERABLE_HOSTS` (drive.google.com, dropbox.com, onedrive.live.com, 1drv.ms, sharepoint.com, icloud.com, wetransfer.com, we.tl, youtube.com, youtu.be, vimeo.com);
  - `type UgcTerms`, `type UgcCampaignInput` (shared fields + terms);
  - `parseUgcForm(form: FormData, today: string): { ok: true; value: UgcCampaignInput } | { ok: false; errors: Record<string, string> }`;
  - `rightsSummary(terms: Pick<UgcTerms, rights fields>): string[]` (one plain sentence per ticked right, then duration and territory, e.g. "Paid ads", "For 12 months", "No end date", "Nigeria");
  - `checkDeliverableLinks(raw: string[], expected: number): { ok: true; links: string[] } | { ok: false; message: string }`;
  - `licenceWindow(state, startsAt, endsAt)` words for the licence state;
  - `perDeliverableKobo(priceKobo: number, deliverables: number): number` (floor to whole naira).

- [ ] **Step 1: Write failing tests** with these assertions: price below ₦5,000 rejected with the existing price message; `rights_months` 12 accepted, 5 rejected, "none" accepted as `null`; no right ticked is an error on `rights`; `rightsSummary` for organic + paid ads + 12 months + Nigeria returns exactly `["Organic social posts", "Paid ads", "For 12 months", "Nigeria"]` (pin the labels in the code and assert them); with `rights_months: null` returns "No end date"; a phone number in `talking_points` is rejected; `script_mode 'provided'` with empty script is an error; more than 5 languages rejected; `checkDeliverableLinks(["https://youtu.be/x","https://drive.google.com/file/d/1"], 2)` ok; one link when 2 expected fails with a message naming the count; `https://instagram.com/…` fails (not a deliverable host); `http://` fails; `https://evil.example/` fails; `perDeliverableKobo(4_500_000, 3)` is `1_500_000` and `perDeliverableKobo(1_000_000, 3)` is `333_300`.
- [ ] **Step 2: Run `npm test -- src/lib/ugc.test.ts` style single-file run (`node --test src/lib/ugc.test.ts`) with Homebrew node; expect failure.**
- [ ] **Step 3: Implement the module** to those signatures. Reuse existing parse helpers rather than re-writing date and price parsing.
- [ ] **Step 4: Re-run the file; expect pass. Then `npm run typecheck`.**
- [ ] **Step 5: Commit** (`Add UGC campaign rules`).

### Task 6: Data access and save action

**Files:**
- Create: `src/lib/db/ugc.ts`, `src/app/(portal)/(business)/business/campaigns/ugc-actions.ts`
- Modify: `src/lib/db/campaigns.ts` (add `campaignType` to `OwnCampaignSummary` and `listOwnCampaigns`; add `campaignType` filter param, default `"influencer"`, to `listOpenCampaigns`; add `openUgcCampaignCount`), `src/lib/db/refusal.ts` words for `usage_terms_not_accepted`, `samples_required`, `samples_invalid`, `ugc_terms_incomplete`, `wrong_campaign_type` (follow how `engagement_locked` is worded)

**Interfaces:**
- Consumes: Task 2 `save_ugc_campaign_draft`, Task 5 `UgcCampaignInput`.
- Produces: `saveUgcDraft(input: UgcCampaignInput, campaignId: string | null): Promise<Result<string>>`; `getOwnUgcCampaign(id): Promise<(UgcCampaignInput & { status: CampaignStatus }) | null>`; `saveUgcCampaignAction(prev, form): Promise<UgcFormState>` (authenticate with `requireRole("business")`, parse with `parseUgcForm`, call `saveUgcDraft`, redirect to the campaign page like `saveCampaignAction`).

- [ ] **Step 1: Write the failing test** for any pure piece added (none expected; skip if none). Otherwise state "no new pure logic".
- [ ] **Step 2: Implement `src/lib/db/ugc.ts`** (the only caller of the Task 2 function; follows `saveCampaignDraft` in `campaigns.ts`) and the action beside `actions.ts`.
- [ ] **Step 3: `listOpenCampaigns` passes `campaign_type_filter`; confirm the influencer browse call site is unchanged and still lists only influencer campaigns (default).**
- [ ] **Step 4: Run `npm run typecheck && npm run lint`; expect clean.**
- [ ] **Step 5: Commit** (`Add UGC data access and save action`).

### Task 7: Type picker and UGC form

**Files:**
- Create: `src/app/(portal)/(business)/business/campaigns/ugc-campaign-form.tsx`, `src/components/ugc/rights-fields.tsx`, `src/components/ugc/rights-summary.tsx`
- Modify: `src/app/(portal)/(business)/business/campaigns/new/page.tsx` (read `?type=ugc|influencer`; with none, show two cards "Influencer campaign" and "UGC campaign" with one sentence each; skeleton updated), `…/campaigns/[id]/edit` page (branch on `campaignType`)

**Interfaces:**
- Consumes: Tasks 5–6. Produces: `<UgcCampaignForm niches today trusted initial? />` with the four steps from spec §6 (Brief, Creators, The work, Usage rights) as sections of one form on desktop and stacked sections at 390px; `<RightsSummary terms />` rendering `rightsSummary()` as a list, used by Tasks 8–11.

- [ ] **Step 1: Build `RightsSummary` and `RightsFields`** (ticks, duration select default 12 months with option "No end date", territory select, the sentence from spec §6: "You get a licence for what is ticked once payment is released; the creator keeps the copyright").
- [ ] **Step 2: Build the form** reusing existing field components (`src/components/ui/field`); price uses the existing naira field; shows `perDeliverableKobo` as "about ₦X each" beside the price.
- [ ] **Step 3: Wire the picker and edit branch;** the influencer path renders exactly the current `CampaignForm`.
- [ ] **Step 4: Verify.** `npm run typecheck && npm run lint`; then start a build against the throwaway stack (see Global Constraints) and in a browser at 390px and desktop: pick UGC, fill the form, save a draft, reload and see values kept, pick Influencer and confirm the old form is unchanged. Record what was and wasn't checked.
- [ ] **Step 5: Commit** (`Add UGC campaign form`).

### Task 8: Campaign page, list badge and admin review

**Files:**
- Create: `src/components/ugc/ugc-terms-card.tsx`
- Modify: `src/app/(portal)/(business)/business/campaigns/[id]/page.tsx`, `src/app/(portal)/(business)/business/campaigns/page.tsx` and `src/components/campaigns/campaign-table.tsx` (a "UGC" badge), the admin campaign review page under `src/app/(portal)/(admin)/admin/campaigns/` (show terms and rights for UGC)

**Interfaces:**
- Consumes: `campaign_card().ugc` / `getOwnUgcCampaign`; Produces: `<UgcTermsCard terms />` (brief, deliverables, creator needs, `RightsSummary`), reused by Tasks 9 and 10.

- [ ] **Step 1: Implement the card and use it** on the business campaign page (UGC branch hides the platform, checkpoint, clicks and results sections that don't apply), the table badge and the admin queue.
- [ ] **Step 2: Verify** typecheck, lint, and in the browser: a UGC draft shows its terms; submitting goes to `pending_review` for a new business; an influencer campaign page is unchanged.
- [ ] **Step 3: Commit** (`Show UGC terms to businesses and admins`).

---

## Stage 3: Creator side

### Task 9: UGC jobs page and campaign page

**Files:**
- Create: `src/app/(portal)/(influencer)/ugc/page.tsx`, `src/app/(portal)/(influencer)/ugc/ugc-card.tsx`
- Modify: `src/lib/portal.ts` (a creator nav item "UGC jobs", `href: "/ugc"`, no badge), `src/app/(portal)/(influencer)/campaigns/[id]/page.tsx` (UGC branch: terms card and rights block above the apply panel)

**Interfaces:**
- Consumes: `listOpenCampaigns({ campaignType: "ugc", … })`, `UgcTermsCard`. Produces: `/ugc` with filters for niche, language, content format and content style, search, paging like `/campaigns`.

- [ ] **Step 1: Build the page** modelled on `campaigns/page.tsx` (same filter bar, pagination, skeleton); cards show budget, deliverable count and format, deadline, a one-line rights summary.
- [ ] **Step 2: Campaign page branch:** for a UGC campaign show the terms card and rights block before the apply controls and keep the existing "why you can't apply" text.
- [ ] **Step 3: Verify** typecheck, lint, browser at 390px: UGC job visible only on `/ugc`, an influencer campaign only on `/campaigns`.
- [ ] **Step 4: Commit** (`Add the UGC jobs page for creators`).

### Task 10: Applying with the agreement

**Files:**
- Create: `src/app/(portal)/(influencer)/campaigns/[id]/apply-ugc-form.tsx`
- Modify: `src/app/(portal)/(influencer)/campaigns/[id]/actions.ts` (add `applyUgcAction`), `src/lib/db/applications.ts` (add `applyToUgcCampaign`, and sample links on the business's applications list), the business applications screen under `…/campaigns/[id]/applications/`

**Interfaces:**
- Consumes: Task 4 `apply_to_ugc_campaign`; Task 5 `UGC_DELIVERABLE_HOSTS` (sample links may be any `ATTACHMENT_LINK_HOSTS` host).
- Produces: `applyUgcAction(prev, form)`: authenticate `influencer`, validate up to 3 sample links (https, allowed host, ≤500 characters), caption and pitch through the contact-details check, require the agreement tick, call the database function.

- [ ] **Step 1: Failing test** for sample-link parsing added to `src/lib/ugc.test.ts` (`parseSampleLinks`: empty allowed when not required; 4 rejected; disallowed host rejected), then implement it in `ugc.ts`.
- [ ] **Step 2: Build the form** (links, optional rate with the existing price field, pitch, a required checkbox "I agree to the usage terms above" with the rights summary beside it) and action.
- [ ] **Step 3: Business applications screen:** for UGC campaigns show each applicant's sample links, proposed rate and rating; no follower column.
- [ ] **Step 4: Verify** typecheck, lint, unit tests, and in the browser: apply without the tick fails with words; apply with it succeeds; approve; the pay page works unchanged.
- [ ] **Step 5: Commit** (`Apply to UGC campaigns with a recorded agreement`).

---

## Stage 4: Delivery and review

### Task 11: Delivering by link, previews, revisions and the agreement view

**Files:**
- Create: `src/components/ugc/deliverable-links.tsx` (preview/open list), `src/components/ugc/agreement-card.tsx`
- Modify: `src/app/(portal)/(influencer)/jobs/[id]/actions.ts` (`submitWorkAction` UGC branch), `…/jobs/[id]/submit-form.tsx` and `page.tsx` (one link field per deliverable for UGC; show `AgreementCard`), `src/app/(portal)/(business)/business/engagements/[id]/page.tsx` and `review-form.tsx` (list deliverables, previews, the download reminder, `AgreementCard`), `src/lib/db/link-scans.ts` (add `scanSubmittedLinks(urls: string[]): Promise<{ unsafe: string[]; unscanned: string[] }>` using `scanUrl` and `record_link_scan`), `src/lib/db/ugc.ts` (add `getUsageAgreement(engagementId)`), the admin dispute page (show the agreement)

**Interfaces:**
- Consumes: `checkDeliverableLinks`, `scanSubmittedLinks`, `hire_usage_agreement`, existing `submitWork(engagement, note, links, fileIds)`.
- Produces: for a UGC hire, `submitWorkAction` validates links with `checkDeliverableLinks(links, deliverablesPerCreator)` **before** calling `submitWork`, refuses unsafe links with words that don't repeat the link, and passes unscanned links through; `submit_work` itself is not changed.

- [ ] **Step 1: Failing tests.** Add to `ugc.test.ts`: `deliverablePreview(url)` returns `{ kind: "embed", src }` for YouTube/Vimeo/Drive file links (`drive.google.com/file/d/ID/view` becomes `…/preview`) and `{ kind: "link" }` for Dropbox, WeTransfer, OneDrive, iCloud; an unparseable URL returns `{ kind: "link" }`. Implement `deliverablePreview` in `ugc.ts`.
- [ ] **Step 2: Implement scanning helper and action branch;** confirm an influencer submission goes through the unchanged path (diff shows the UGC branch is the only addition).
- [ ] **Step 3: Build the creator and business views.** The business sees deliverables with inline embeds where `kind: "embed"`, "Open link" otherwise, a "not scanned" note where applicable, and the line "Download your copy now; Pitchype doesn't store the video." Revision flow is the existing deny form; add the one-line notice "Feedback must match the brief." Embeds use `loading="lazy"`, `sandbox`, and a title.
- [ ] **Step 4: `AgreementCard`** shows each side's acceptance time, the rights summary and the licence state words from `licenceWindow`; no claim about legal effect.
- [ ] **Step 5: Verify** typecheck, lint, unit tests, and in the browser at 390px: deliver one link per deliverable, a disallowed host is refused, a deny and resubmit round works, accept releases and the creator's page then shows the licence window; a refund shows no licence.
- [ ] **Step 6: Commit** (`Deliver, review and record rights on UGC hires`).

---

## Stage 5: Analytics and documentation

### Task 12: UGC results panel

**Files:**
- Create: `supabase/migrations/20261220100400_ugc_summary.sql`, `supabase/tests/ugc_summary.test.sql`, `src/components/ugc/ugc-results.tsx`
- Modify: `src/lib/db/ugc.ts`, the business campaign page (UGC branch)

**Interfaces:**
- Produces: `campaign_ugc_summary(campaign uuid) returns jsonb` with keys `hired` (engagements not cancelled or refunded), `paid` (funded or later), `deliverables_expected` (`paid × deliverables_per_creator`), `submitted` (hires with at least one submission), `approved` (`accepted` or `auto_released`), `submissions`, `denials`, `revision_rate` (`denials / submissions`, null when no submissions), `avg_delivery_days` (first submission minus the time the creator started work, rounded to 0.1, null when none), `spent_kobo` (sum of `released_kobo`), `cost_per_deliverable_kobo` (`spent_kobo / (approved × deliverables_per_creator)`, null when none approved); owner and admins only (`no_such_campaign` otherwise).

- [ ] **Step 1: Write `ugc_summary.test.sql`** with three hires (one accepted after one denial, one auto-released, one cancelled unpaid): assert each key; a stranger business and a creator get `no_such_campaign`. Find the "started work" timestamp column on `engagements` first (`grep -n "started_at" supabase/migrations/20261119100100_tracked_links.sql`) and use it; if none exists, use `funded_at` and say so in the test comment.
- [ ] **Step 2: Run, confirm failure; write the migration; re-run, expect pass.**
- [ ] **Step 3: Build `UgcResults`** (counts and a per-creator table with rating, no reach figures) and mount it on the UGC branch of the business campaign page; skeleton included.
- [ ] **Step 4: Verify** typecheck, lint, pgTAP, browser at 390px.
- [ ] **Step 5: Commit** (`Add UGC results for businesses`).

### Task 13: Documentation and full verification

**Files:**
- Modify: `CLAUDE.md` (§4 layout lines for `src/lib/ugc.ts`, `src/lib/db/ugc.ts`, `src/components/ugc/`, `/ugc`; §5 a "UGC campaigns" paragraph under Campaign; §8 nothing new), `docs/campaign-spec-decisions.md`, `docs/DESIGN_SYSTEM.md` (the UGC components), `docs/TODO.md` (§22 UGC item ticked with what was and wasn't checked; new items: legal review list from spec §11, Phase 2 items, hosted migration push, Web Risk key), `docs/superpowers/specs/2026-12-19-ugc-campaigns-design.md` (status line)
- Do not touch the audience pages or the home page (`docs/TODO.md`: mention UGC there only once it ships to production).

- [ ] **Step 1: Write the documentation changes** above in the same wording style as neighbouring entries.
- [ ] **Step 2: Run everything:** `npm run typecheck && npm run lint && npm test`; `supabase test db` on the throwaway stack (full suite, expect only the two known midnight-Lagos `clicks.test.sql` failures if they occur); `node scripts/money-race.mjs` against the throwaway stack (no money function changed, so expect the same results as before the branch).
- [ ] **Step 3: Browser pass at 390px and desktop** of the whole journey on the throwaway stack: business creates and submits a UGC campaign; admin approves; creator finds it only on `/ugc`, applies with the agreement; business approves and pays (test mode); creator starts and delivers links; business requests a revision, creator resubmits, business accepts; wallet credited; both see the agreement and licence; influencer browse and an influencer campaign end to end are unchanged.
- [ ] **Step 4: Report** what passed, what failed, and what was not checked (TikTok, Web Risk and DNS are not part of this work; link scanning without a key shows "not scanned").
- [ ] **Step 5: Commit** (`Document UGC campaigns`); leave pushing and the hosted migration push to the owner.
