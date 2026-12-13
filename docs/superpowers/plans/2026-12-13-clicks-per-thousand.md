# Clicks per 1,000 followers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show businesses and admins how many billable clicks a creator's audience produces per 1,000 verified followers, across their settled pay-per-click hires.

**Architecture:** One read-only database function computes the figure on read (no stored table) and gates it to businesses and admins; a pure words module and one data-access file carry it to the pages that already show a creator's ratings and audience figures. Nothing touches money, a hire, or a review clock.

**Tech Stack:** Postgres (security definer function, pgTAP), Next.js 16 App Router, TypeScript strict, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-13-clicks-per-thousand-design.md`

## Global Constraints

- Visible to signed-in businesses and admins only, enforced in the database with `public.viewer_sees_creator_details()` (no arguments; it is true for roles `business` and `admin`). Signed-out pages, the Hub, `llms.txt`, JSON-LD and share images never call it. The creator never sees it. Nothing sorts or filters by it.
- Clicks: `tracked_links.billable_clicks` of a hire whose `engagements.settled_at is not null` and whose campaign has `payment_model = 'per_click'`. A `tracked_links` row exists only for a hire that started, so a never-started (refunded at the hold) hire is not counted. (Plan's call: the counter equals the billable `link_clicks` rows by the table's own invariant 4, so no join to `link_clicks`.)
- Followers: the sum of `creator_platform_status.verified_follower_count` over the creator's rows where `verified` is true. Self-reported ranges never count.
- Minimum: at least 3 settled per-click hires and at least 1,000 followers; otherwise no rate (the row still returns the sample counts).
- Rate: integer math only, in tenths of a click per 1,000 followers, rounded half up: `(clicks * 10000 * 2 + followers) / (2 * followers)` on `bigint`.
- Words: a plain number, never "good", "fake" or "bought". Below the minimum: "Not enough hires yet".
- Migrations are new files only; never edit an applied one. `search_path = ''` and schema-qualified names in functions. Grant `execute` to `authenticated` only.
- Run pgTAP on the throwaway database with `/private/tmp/claude-502/s/788560504238/scratchpad/pgtap.sh <test file>` (if the file is gone, ask the controller); never `supabase db reset` the dev database. Unit tests: `npm test`. Types: `npx tsc --noEmit`.

## Review Focus

- A creator who has a started per-click hire that was withdrawn or settled with zero clicks: it counts as a settled hire with 0 clicks (it lowers the rate honestly), and a never-started refunded hire does not count. Pinned in Task 1.
- A creator verified on two platforms: followers are summed, not the larger one. Pinned in Task 1.
- A creator whose verified handle changed or whose verification ended: only a currently verified row counts (the view already handles this). Pinned in Task 1.
- A caller who is a creator, signed out, or `service_role`: empty result, never an error that says whether the creator exists. Pinned in Task 1.
- A huge click count (integer overflow): the arithmetic is `bigint`. Pinned in Task 1.

---

### Task 1: The database function

**Files:**
- Create: `supabase/migrations/20261213100000_creator_click_rates.sql`
- Create: `supabase/tests/creator_click_rates.test.sql`
- Modify: `src/types/database.ts` (regenerate with `npm run db:types` against the throwaway DB if the project's helper supports it; otherwise add the function's types by hand to match the signature below and say so in the report)

**Interfaces:**
- Produces: `public.creator_click_rates(creators uuid[])` returning a table `(user_id uuid, clicks bigint, hires bigint, followers bigint, rate_tenths bigint)`. One row per creator id passed that has at least one settled per-click hire; `rate_tenths` is null unless `hires >= 3 and followers >= 1000`; empty result unless `public.viewer_sees_creator_details()`. `language sql`, `stable`, `security definer`, `set search_path = ''`.

- [ ] **Step 1: Write the failing pgTAP test** `supabase/tests/creator_click_rates.test.sql`, in the style of `hire_rating_reads.test.sql` (begin; pgtap; plan(n); owner-written setup rows; roles switched with the file's existing helper for setting the JWT). Fixture: businesses Ada and Kemi, an admin, creators Bayo (3 started settled per-click hires with 100, 40 and 0 billable clicks, verified on TikTok at 5,000 and YouTube at 5,000), Dayo (2 settled hires, verified 20,000), Funmi (3 settled hires but only a self-reported range, no verified row), Gina (3 settled hires, one extra hire settled but never started so no tracked link, verified 10,000, clicks 300/0/0 on the started three). Assertions, with these exact expectations:
  - Bayo as a business: `clicks = 140`, `hires = 3`, `followers = 10000`, `rate_tenths = 140` (14.0 per 1,000).
  - Dayo: row present, `hires = 2`, `rate_tenths is null`.
  - Funmi: `followers = 0` (or no verified row) and `rate_tenths is null`.
  - Gina: `hires = 3` (the never-started hire not counted), `clicks = 300`, `rate_tenths = 300`.
  - Rounding: a creator with 1 click on 7,000 followers and 3 hires (counts 1,0,0) has `rate_tenths = 1` (1*10000/7000 = 1.43 rounds to 1), and one with 3 clicks on 4,000 followers `rate_tenths = 8` (7.5 rounds half up to 8).
  - An unsettled per-click hire and a fixed-price hire are never counted.
  - Callers: signed-out (`anon`), a creator, and `service_role` each get zero rows; business and admin get rows; the function is not executable by `anon`.
  - Overflow: a creator row with `billable_clicks = 2000000000` on 3 hires and 1,000 verified followers returns a rate (no error).
  - Run: `pgtap.sh supabase/tests/creator_click_rates.test.sql`. Expected: FAIL (function missing).

- [ ] **Step 2: Implement the migration.** Header comment states the invariants (read-only; gate is `viewer_sees_creator_details()`; settled and started per-click hires only; verified followers only). Function body: a CTE of settled hires per creator (`join public.tracked_links t on t.creator_id = ...`, `join public.engagements e on e.id = t.engagement_id and e.settled_at is not null`, `join public.campaigns c on c.id = t.campaign_id and c.payment_model = 'per_click'`, `where t.creator_id = any(creators)`), a CTE summing `verified_follower_count` from `public.creator_platform_status where verified`, then the rate expression from Global Constraints with the minimum as `case when hires >= 3 and followers >= 1000`. Start the body with the gate: `where public.viewer_sees_creator_details()`. `revoke all ... from public, anon; grant execute ... to authenticated;`.

- [ ] **Step 3: Run the test** — Expected: PASS, all assertions. Also run `supabase/tests/audience_directory.test.sql` and `hire_rating_reads.test.sql` to confirm nothing else moved.

- [ ] **Step 4: Regenerate or add types, run `npx tsc --noEmit`** — Expected: clean.

- [ ] **Step 5: Commit** — `git add supabase/migrations/20261213100000_creator_click_rates.sql supabase/tests/creator_click_rates.test.sql src/types/database.ts && git commit -m "Compute clicks per 1,000 followers in the database"` (end with the attribution line the controller gives).

### Task 2: The words

**Files:**
- Create: `src/lib/click-rate.ts`
- Create: `src/lib/click-rate.test.ts`

**Interfaces:**
- Produces: `type ClickRate = { clicks: number; hires: number; followers: number; rateTenths: number | null }`; `clickRateText(rate: ClickRate): string`; `clickRateLabel(rate: ClickRate): string`; `clickRateNote(rate: ClickRate): string`; `CLICK_RATE_MIN_HIRES = 3`, `CLICK_RATE_MIN_FOLLOWERS = 1000` (mirrors the migration; comment says so). No framework imports.

- [ ] **Step 1: Write the failing tests** in `src/lib/click-rate.test.ts` (`node:test`, like `ratings.test.ts`):
  - `clickRateText({clicks:140,hires:3,followers:10000,rateTenths:140})` is `"14.0 clicks per 1,000 followers"`.
  - `rateTenths: 5` gives `"0.5 clicks per 1,000 followers"`; `rateTenths: 10` gives `"1.0 clicks per 1,000 followers"` (always plural "clicks").
  - `rateTenths: null` gives `"Not enough hires yet"`.
  - `clickRateNote` says `"From 3 settled pay-per-click hires"` for hires 3, `"From 1 settled pay-per-click hire"` for 1, and the followers count with thousands separators (`"en-NG"`): `"10,000 verified followers"` is included for a figure.
  - `clickRateLabel` has no "·" or "★" and reads naturally.
  - Run: `npm test -- src/lib/click-rate.test.ts` (or `node --test src/lib/click-rate.test.ts`) — Expected: FAIL.

- [ ] **Step 2: Implement** the three functions and constants. Format `rateTenths / 10` with `toFixed(1)` after turning the integer into `Math.trunc(t / 10)` and `t % 10` to avoid float noise. `clickRateNote` for a null rate says how many hires and that three are needed.

- [ ] **Step 3: Run the tests** — Expected: PASS; `npx tsc --noEmit` clean.

- [ ] **Step 4: Commit** — `git commit -m "Add the words for clicks per 1,000 followers"`.

### Task 3: Data access

**Files:**
- Create: `src/lib/db/click-rate.ts`
- Test: none (a thin wrapper over one call, like `creatorRatingSummaries`; the function itself is pgTAP-tested)

**Interfaces:**
- Consumes: `public.creator_click_rates` (Task 1), `ClickRate` (Task 2), `createSessionClient` from `@/lib/supabase/server`.
- Produces: `creatorClickRates(creatorIds: string[]): Promise<Map<string, ClickRate>>` — empty input returns an empty map without calling the database; an error throws `Error("creator click rates failed (<code>)")`; creators with no row are absent from the map. Header comment: businesses and admins only; anyone else gets an empty map (the function's own gate), and the only caller of the function (CLAUDE.md §2a).

- [ ] **Step 1: Implement** the function by mirroring `creatorRatingSummaries` in `src/lib/db/ratings.ts` (rpc call, loop over rows, map `rate_tenths` null to null, bigint fields via `Number`).
- [ ] **Step 2: `npx tsc --noEmit`** — Expected: clean.
- [ ] **Step 3: Commit** — `git commit -m "Read clicks per 1,000 followers through one data-access function"`.

### Task 4: Business and admin views

**Files:**
- Create: `src/components/creators/click-rate.tsx` (a small component rendering `clickRateText`, with `clickRateLabel` as the `aria-label` on the number only, and `clickRateNote` as muted text; null-safe)
- Modify: `src/components/creators/creator-profile-view.tsx` (new optional prop `clickRate?: ClickRate`, drawn in the section next to Ratings; passed only by pages for businesses and admins, like `ratings`)
- Modify: `src/app/(portal)/(business)/business/creators/[slug]/page.tsx` (fetch `creatorClickRates([creatorId])` beside `getCreatorRatings`; pass the entry)
- Modify: `src/app/(portal)/(business)/business/campaigns/[id]/applications/page.tsx` (one batched `creatorClickRates` call for the applicants beside `creatorRatingSummaries`; draw the figure on each card next to the rating, only when a row exists)
- Modify: `src/app/(portal)/(admin)/admin/verification/audience.tsx` (admin's list of verified platforms: add the figure under each creator, one batched call in the page that renders it)

**Interfaces:**
- Consumes: `creatorClickRates` (Task 3), `ClickRate`, `clickRateText`, `clickRateLabel`, `clickRateNote` (Task 2).

- [ ] **Step 1: Build the component and wire the three pages.** Show nothing when the creator has no settled per-click hire (no row); show "Not enough hires yet" with the sample note when the row exists but the rate is null. Keep the existing skeleton and Suspense patterns. No sort or filter control anywhere.
- [ ] **Step 2: `npx tsc --noEmit`, `npm test`, `npm run lint` on the changed files** — Expected: clean, tests pass.
- [ ] **Step 3: Visual check is the owner's** (the creator page at 390px, the applications card, the admin list): list it in the report as not done; do not mint sessions or open a browser.
- [ ] **Step 4: Commit** — `git commit -m "Show clicks per 1,000 followers to businesses and admins"`.

### Task 5: Docs

**Files:**
- Modify: `CLAUDE.md` (§5 "Audience check": replace "piece 4 (clicks per 1,000 followers) are in `docs/TODO.md`" with a short sentence and add one short paragraph under pay per click or the audience check saying: the figure, who sees it, the minimum, verified followers only, settled and started hires only, computed on read by `creator_click_rates()`, never public, never sorted or filtered)
- Modify: `docs/TODO.md` (tick the §18 "Piece 4" line; add one line: browser check of the figure on the three pages; add a line for the minimum constants living in both the migration and `src/lib/click-rate.ts`)
- Modify: `docs/superpowers/specs/2026-12-13-clicks-per-thousand-design.md` (status line: built; the spec's gate wording `viewer_sees_creator_details(creator)` is the no-argument function, and clicks come from `tracked_links.billable_clicks`)

- [ ] **Step 1: Make the edits.** Keep each to a few lines; follow the doc's existing tone.
- [ ] **Step 2: `npx prettier --check` on the three files** — Expected: the files this task touched pass (other files may already fail; do not reformat them).
- [ ] **Step 3: Commit** — `git commit -m "Document clicks per 1,000 followers"`.

---

## Self-review (spec coverage)

- Intent, definitions, minimum sample, where it shows, how it is enforced: Tasks 1–4. Files list: matches. Tests that matter: Task 1 covers 2 vs 3 hires, unsettled and non-billable clicks (the counter counts only billable), self-reported only, and every caller class; Task 2 covers the words. Non-goals (no public figure, no sort, no money): Global Constraints, no task touches those.
- Spec deviation recorded in Task 5: the no-argument gate and the `billable_clicks` counter.
- Type consistency: `ClickRate` fields (`clicks`, `hires`, `followers`, `rateTenths`) are used the same way in Tasks 2, 3 and 4.
