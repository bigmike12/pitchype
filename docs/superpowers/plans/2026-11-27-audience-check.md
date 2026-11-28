# Audience Check (piece 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins record follower counts and recent-post views for verified creator platforms; businesses see the figures and a neutral "Views are low for this audience size" flag, can filter flagged creators out and can require "views fit the audience" on a campaign; creators see their own flag and can ask for a recheck.

**Architecture:** Append-only `audience_checks` rows per (creator, platform, handle); the flag is computed on read in the database from the latest check on the current verified handle and a per-platform cut-off in `audience_cutoffs`. Everything reaches the app through the existing details-gated read path (`creator_platform_status` → `creator_platforms_json`, `search_creators`, `campaign_problems`). The app only words and formats it.

**Tech Stack:** Supabase Postgres (plpgsql, RLS, pgTAP), Next.js App Router Server Components and Server Actions, TypeScript strict, `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-27-audience-check-design.md` (read it first; this plan argues from it).

## Global Constraints

- Work on a new branch `audience-check` (via superpowers:using-git-worktrees); `main` has the owner's uncommitted changes, leave them alone.
- Schema changes only as new migrations, timestamps `20261204100000` onward, one per DB task. Never edit an applied migration. When replacing a function or view, start from its **latest** definition (named in each task).
- Every new table: RLS on, default deny; no role may insert/update/delete directly; writes only through `security definer` functions with `set search_path = ''`.
- Refusals raise `errcode 'P0001'` with the code as the message and are added to `src/lib/refusals.ts` with words; permission failures raise `'42501'`; bad arguments `'22023'`.
- Wording never says "fake", "bought" or "fraud". The flag line is exactly **"Views are low for this audience size"**.
- Figures and flags only reach businesses and admins (`viewer_sees_creator_details()`), and the creator themself through `own_audience()`. Signed-out pages, share images, `llms.txt` and JSON-LD gain nothing new.
- Thresholds from the spec: up to **10** posts from the last **90** days; fewer than **5** posts is `not_enough_posts`; follower count 0 never flags; no cut-off set means no flags; recheck: one open per platform and one request per platform per **7 days**.
- Counted format per platform (shown on the admin form): TikTok "videos", Instagram "Reels", YouTube "long videos (not Shorts)", X "posts".
- Design system tokens and components only (`docs/DESIGN_SYSTEM.md`); the flag is a neutral callout, not alarm red; check every changed page at 390px.
- pgTAP runs on a throwaway Supabase instance, not the owner's local DB (memory note: copy `supabase/` to the scratchpad, `project_id = "pitchype-check"`, ports 5432x → 5532x, Homebrew `supabase` v2.65.5, `supabase test db`, then `supabase stop --no-backup`). Never `supabase db reset` the owner's DB.
- Node tests and typecheck with `/opt/homebrew/bin` first on PATH (`npm test`, `npm run typecheck`, `npm run lint`). Regenerate types with `npm run db:types` against the throwaway instance's URL after each DB task that the app uses.
- Commit messages imperative and specific, ending with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Admin types views with commas** ("250, 300, 1,200"): must parse to `[250, 300, 1200]`, never silently to `250300`; anything ambiguous is refused with a message. Pinned in Task 6.
2. **Re-verification without views after an older check**: the newer follower count wins (the verification's), while the views flag still comes from the latest check. Pinned in Task 1.
3. **A handle changed and changed back**: the old check (and flag) applies again; an open recheck request was closed on the change. Pinned in Tasks 1 and 3.
4. **Cut-off lowered or cleared**: creators whose flag clears are told; creators unaffected get nothing. Pinned in Task 2.
5. **Creator with a check but not enough posts applying to a "views fit" campaign**: qualifies. Pinned in Task 5.

---

### Task 1: Audience checks, the state rule and the effective follower count

**Files:**
- Create: `supabase/migrations/20261204100000_audience_checks.sql`
- Test: `supabase/tests/audience_checks.test.sql`

**Interfaces:**
- Produces:
  - table `public.audience_checks (id uuid pk, user_id uuid → influencer_profiles on delete cascade, platform social_platform, handle text, follower_count integer ≥ 0, recent_views integer[] (0–10 items, each ≥ 0), median_views integer null (null when empty), source text check (source = 'admin'), checked_by uuid → users, created_at timestamptz default now())`; index on `(user_id, platform, handle, created_at desc)`. Append-only: a trigger rejects update/delete/truncate (copy the `ledger_entries` pattern).
  - table `public.audience_cutoffs (platform social_platform pk, min_views_bps integer null check 1–10000, updated_by uuid null, updated_at timestamptz)`, seeded with one row per platform, all `min_views_bps` null.
  - `public.median_views(views integer[]) returns integer` (immutable): null for empty; odd count the middle; even count `floor` of the mean of the middle two.
  - `public.audience_state(follower_count integer, views integer[], cutoff_bps integer) returns text` (immutable): `'not_enough_posts'` if fewer than 5 views; else `'fits'` if follower_count = 0 or cutoff null; else `'low_views'` when `median × 10000 < cutoff_bps × follower_count` (bigint maths); else `'fits'`.
  - view `public.creator_audience` (internal, `security_invoker`): for each `influencer_platforms` row whose current handle has a `verified` verification, the latest check on `(user_id, platform, handle)`: `user_id, platform, handle, check_id, follower_count, median_views, post_count, checked_at, state` (`'none'` when no check).
  - `public.creator_platform_status` replaced with `create or replace view` from `20261109133549`, same columns in the same order, then appended: `audience_state text, median_views integer, audience_post_count integer, audience_follower_count integer, audience_checked_at timestamptz`. `verified_follower_count`/`verified_at`/`effective_range` now come from whichever is newer: the latest applicable check (`created_at`) or the verification (`reviewed_at`).
  - `public.write_audience_check(creator uuid, on_platform social_platform, follower_count integer, recent_views integer[], actor uuid) returns uuid`: internal, **no grant to any role**; inserts the row with the current verified handle and computed median. Tasks 2 and 3 replace its body.
  - `public.record_audience_check(creator uuid, on_platform social_platform, follower_count integer, recent_views integer[]) returns uuid`: admin only (`42501`); refuses `not_verified` (P0001) unless the platform's current handle is verified; `22023` for more than 10 views, a negative view or count; calls `write_audience_check`.
  - `public.review_handle_verification(request_id uuid, approve boolean, follower_count integer default null, recent_views integer[] default null)`: drop the 3-arg version (latest in `20261109133549`) and recreate; on approve with `recent_views` not null, call `write_audience_check` with the same follower count after verifying.
  - RLS: admins select all `audience_checks` and `audience_cutoffs`; a creator selects their own checks.

- [ ] **Step 1: Write the failing pgTAP test** `audience_checks.test.sql`, with a business, two creators (Bayo verified on TikTok as `bayocooks` with 7394 followers, Chidi unverified) and an admin, asserting:
  - `median_views('{}')` is null; `median_views('{300,250,200}')` = 250; `median_views('{200,250,300,301}')` = 275.
  - `audience_state(7394, '{250,300,200,280}', 300)` = `'not_enough_posts'`; `audience_state(7394, '{250,300,200,280,260}', 400)` = `'low_views'` (260×10000 < 400×7394; at 300 it is `'fits'`); `audience_state(7394, '{250,300,200,280,260}', null)` = `'fits'`; `audience_state(0, '{1,1,1,1,1}', 300)` = `'fits'`; `audience_state(1000, '{30,30,30,30,30}', 300)` = `'fits'` (exactly at the cut-off).
  - As the admin, `record_audience_check(bayo, 'tiktok', 7000, '{250,300,200,280,260}')` succeeds and `creator_platform_status.verified_follower_count` for Bayo's TikTok is 7000, `audience_state` `'fits'` (no cut-off yet).
  - Recording for Chidi throws `P0001` `not_verified`; 11 views throws `22023`; as Bayo throws `42501`.
  - Re-verifying Bayo's handle later with 8000 followers and no views: `verified_follower_count` = 8000 while `median_views` still = 260.
  - Changing Bayo's TikTok handle: `audience_state` = `'none'`; changing it back and re-verifying: the old check applies again (`median_views` = 260).
  - `update public.audience_checks …` and `delete …` as the owner both throw.
  - As Bayo: sees his own check rows; as the business: `select from audience_checks` returns 0 rows or throws `42501`.
  - Approving a verification with `recent_views => '{1,2,3,4,5}'` writes one check with follower count equal to `follower_count`.

- [ ] **Step 2: Run it on the throwaway instance** — `supabase test db` — expect FAIL (functions don't exist).
- [ ] **Step 3: Write the migration** with the interfaces above. Comment the "newer of check and verification" rule and why a check belongs to (user, platform, handle).
- [ ] **Step 4: Run `supabase test db`** — expect all suites PASS (the existing `creator_directory_rls` and campaign suites must still pass: the view kept its columns).
- [ ] **Step 5: Commit** — `Add audience checks and the views state rule`.

### Task 2: Cut-offs and flag notifications

**Files:**
- Create: `supabase/migrations/20261204100100_audience_cutoffs_and_notices.sql`
- Test: `supabase/tests/audience_cutoffs.test.sql`

**Interfaces:**
- Consumes: Task 1's `audience_state`, `creator_audience`, `write_audience_check`.
- Produces:
  - `alter type public.notification_kind add value` for `'audience_flagged'`, `'audience_cleared'`, `'audience_recheck_done'` (the last is used in Task 3).
  - facts: `audience_flagged` `{platform, median_views, follower_count}`; `audience_cleared` `{platform}`.
  - `write_audience_check` replaced: computes the creator's state on that platform before and after the insert; notifies `audience_flagged` when it becomes `low_views`, `audience_cleared` when it stops being `low_views`. Never notifies the actor.
  - `public.set_audience_cutoff(on_platform social_platform, min_views_bps integer) returns void`: admin only; null allowed (turns flagging off for that platform); `22023` outside 1–10000. For every `creator_audience` row on that platform it compares `audience_state(…, old)` with `audience_state(…, new)` and sends `audience_flagged`/`audience_cleared` on a change only.
- [ ] **Step 1: Write the failing test** asserting: with Bayo's check (median 260, 7394 followers… use a fresh check with follower count 7394), setting TikTok's cut-off to 400 writes exactly one `audience_flagged` for Bayo with facts `platform = 'tiktok'`, `median_views = 260`; setting it again to 400 writes nothing; setting it to 200 writes one `audience_cleared`; setting it to null when Bayo is flagged writes one `audience_cleared`; a creator with `not_enough_posts` gets nothing; a non-admin call throws `42501`; 0 and 10001 throw `22023`; a new check that flags Bayo while the cut-off is 400 writes one `audience_flagged`, and a following check that still flags writes nothing.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Write the migration.** (The enum values must be added in a migration of their own, committed before use, if Postgres refuses using them in the same transaction: split into `…100100_audience_notification_kinds.sql` and `…100150_…` as `20261202100000` did for `feedback_shipped`.)
- [ ] **Step 4: Run** — expect PASS, plus `notifications.test.sql` and `email_queue.test.sql` still passing.
- [ ] **Step 5: Commit** — `Flag low views against per-platform cut-offs`.

### Task 3: Recheck requests

**Files:**
- Create: `supabase/migrations/20261204100200_audience_rechecks.sql`
- Test: `supabase/tests/audience_rechecks.test.sql`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - table `public.audience_recheck_requests (id uuid pk, user_id, platform, handle, status text check in ('open','done','closed'), check_id uuid null → audience_checks, created_at, finished_at)`; unique `(user_id, platform) where status = 'open'`. RLS: creator selects own, admin selects all.
  - `public.request_audience_recheck(on_platform social_platform) returns uuid` (creators): refuses P0001 `not_checked` (state `none`), `recheck_open`, `recheck_too_soon` (any request on that platform with `created_at > now() - interval '7 days'`).
  - `write_audience_check` replaced again: marks the open request on (user, platform, handle) `done` with `check_id`; when it answered a request and the flag didn't change, notifies `audience_recheck_done` `{platform, state}` (so exactly one notice per answered recheck).
  - trigger on `influencer_platforms` after handle update or delete: open requests for the old handle become `closed`.
  - `public.own_audience() returns table (platform social_platform, handle text, state text, median_views integer, post_count integer, follower_count integer, checked_at timestamptz, recheck_open boolean, recheck_available_at timestamptz)` for the calling creator (`recheck_available_at` = last request + 7 days, or null).
  - `public.list_audience_rechecks() returns table (request_id uuid, requested_at timestamptz, user_id uuid, display_name text, slug text, platform social_platform, handle text, follower_count integer, median_views integer, post_count integer, checked_at timestamptz)`: admin only, open requests oldest first.
  - `public.list_verified_platforms(page_size integer default 50, page_offset integer default 0) returns table (user_id uuid, display_name text, slug text, platform social_platform, handle text, verified_follower_count integer, state text, median_views integer, checked_at timestamptz, total_count bigint)`: admin only, never-checked first, then oldest check first.
- [ ] **Step 1: Write the failing test** asserting: Bayo with no check → `not_checked`; after a check → request succeeds; a second → `recheck_open`; after the admin records a check that keeps the state → request `done`, one `audience_recheck_done` with `state`; a new request the same day → `recheck_too_soon`; an answered recheck that flips the flag writes one `audience_flagged` and no `audience_recheck_done`; changing the handle closes an open request; `own_audience()` as Bayo returns only Bayo's rows; as the business `list_audience_rechecks()` throws `42501`; `list_verified_platforms()` lists a never-checked verified platform before a checked one.
- [ ] **Step 2: Run** — expect FAIL. **Step 3: Write the migration.** **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** — `Let creators ask for a recheck of their views`.

### Task 4: Figures for businesses and the directory filter

**Files:**
- Create: `supabase/migrations/20261204100300_audience_in_directory.sql`
- Test: `supabase/tests/audience_directory.test.sql`

**Interfaces:**
- Consumes: `creator_platform_status` audience columns (Task 1).
- Produces:
  - `creator_platforms_json(creator, with_handles)` (latest in `20261109133549`) gains `'audience'`: when `with_handles`, `{state, median_views, post_count, follower_count, checked_at}` (only `state` when `none`); otherwise JSON null.
  - `search_creators(..., sort text default 'newest', hide_low_views boolean default false)`: drop the 9-arg version (latest in `20261127100200_media_keys.sql`) and recreate with the new last parameter; raises `42501` `'only businesses can filter by views'` when `hide_low_views` and the viewer can't see details; hides creators with any `low_views` platform, or only the `on_platform` one when given.
- [ ] **Step 1: Write the failing test**: as anon and as a creator, the `audience` key is null in `search_creators` and `get_listed_creator`; as the business it has `state = 'low_views'` and `median_views = 260` for flagged Bayo; `hide_low_views => true` as the business drops Bayo, keeps Chidi (state `none`); with `on_platform => 'instagram'` keeps Bayo; as anon `hide_low_views => true` throws `42501`.
- [ ] **Step 2–4:** run (FAIL), write the migration, run (PASS, including `creator_directory_rls` and `creator_portfolio`).
- [ ] **Step 5: Commit** — `Show view figures to businesses and filter low views`.

### Task 5: The campaign requirement in the database

**Files:**
- Create: `supabase/migrations/20261204100400_campaign_views_fit_only.sql`
- Test: `supabase/tests/campaign_views_fit.test.sql`

**Interfaces:**
- Produces:
  - `campaigns.views_fit_only boolean not null default false`; add it to the column grants for insert and update that `verified_only` has (`20261109162551` lines ~810–813).
  - `campaigns_before_write()` replaced from `20261125100000_campaign_timeline.sql`, with `views_fit_only` added to the locked tuple beside `verified_only`.
  - `save_campaign_draft(..., final_requirements text[] default '{}', views_fit_only boolean default false)`: drop the `20261125100000` signature and recreate with the new last parameter, writing it on insert and update.
  - `campaign_card()` (latest `20261125100000`) emits `'views_fit_only'`.
  - `campaign_problems()` (latest `20261109162551`) gains a `union all` branch: `{code: 'low_views', platform}` per campaign platform when `k.views_fit_only` and the creator's `creator_platform_status.audience_state = 'low_views'`.
- [ ] **Step 1: Write the failing test**: a draft saved with `views_fit_only => true` stores it; after go-live changing it throws (same error as changing `verified_only`); flagged Bayo gets `[{"code":"low_views","platform":"tiktok"}]` and `apply_to_campaign` refuses him; a creator in `not_enough_posts` and one in `none` get `[]`; with the switch off Bayo gets `[]`; `count_qualifying_creators` excludes Bayo when on.
- [ ] **Step 2–4:** run (FAIL), write, run (PASS, plus `campaigns_rls`, `campaign_timeline`, `per_click_campaigns`, `applications_rls`).
- [ ] **Step 5:** `npm run db:types` against the throwaway instance; commit migration, test and `src/types/database.ts` — `Let a campaign require views that fit the audience`.

### Task 6: App-side words, parsing and types

**Files:**
- Create: `src/lib/audience.ts`, `src/lib/audience.test.ts`, `src/lib/db/audience.ts`
- Modify: `src/lib/creator-profile.ts` (`PlatformListing`), `src/lib/db/creators.ts` (`toPlatformListings`), `src/lib/refusals.ts`, `src/lib/notifications.ts`, `src/lib/notification-email.ts`, `src/lib/notification-email-copy.ts`, their tests

**Interfaces:**
- Produces in `src/lib/audience.ts`:
  - `type AudienceState = "none" | "not_enough_posts" | "fits" | "low_views"`
  - `type AudienceFigures = { state: AudienceState; medianViews: number | null; postCount: number | null; followerCount: number | null; checkedAt: string | null }`
  - `AUDIENCE_LOW_TEXT = "Views are low for this audience size"`, `AUDIENCE_NOT_ENOUGH_TEXT = "Not enough recent posts to check views"`, `AUDIENCE_NONE_TEXT = "No view figures yet"`
  - `AUDIENCE_POST_FORMAT: Record<Platform, string>` = `{ tiktok: "videos", instagram: "Reels", youtube: "long videos (not Shorts)", x: "posts" }`
  - `viewsShareText(medianViews: number, followerCount: number): string | null`
  - `audienceText(a: AudienceFigures): string | null` → `"≈250 views per post · 3% of 7,394 followers"`
  - `audienceSourceText(a: AudienceFigures): string | null` → `"Checked by Pitchype on 14 Nov 2026"` (existing `formatDate`)
  - `ownAudienceReason(a: AudienceFigures): string | null` → `"Your recent posts got a median of 250 views, which is low for 7,394 followers."` (only for `low_views`)
  - `parseRecentViews(text: string): number[] | { error: string }`
  - `percentToBps(text: string): number | null | { error: string }`
- `PlatformListing` gains `audience: AudienceFigures | null`; `toPlatformListings` reads it (anything malformed → null).
- `src/lib/db/audience.ts`: `recordAudienceCheck(creatorId, platform, followerCount, views)`, `setAudienceCutoff(platform, bps | null)`, `listAudienceCutoffs()`, `requestAudienceRecheck(platform): Promise<Result<string>>`, `listOwnAudience()`, `listAudienceRechecks()`, `listVerifiedPlatforms(page)`; extend `reviewVerification` in `src/lib/db/verification.ts` with optional `recentViews?: number[]`.
- Refusals: `not_checked` "We haven't checked this account's views yet.", `recheck_open` "You've already asked for a recheck. We'll let you know when it's done.", `recheck_too_soon` "You can ask for another recheck a week after the last one.", `not_verified` "Verify this account first." (add to `REFUSAL_TEXT`; it isn't there today).
- [ ] **Step 1: Write failing tests** in `src/lib/audience.test.ts`:
  - `viewsShareText(250, 7394)` = `"3%"`; `(30, 7394)` = `"0.4%"`; `(74, 7394)` = `"1%"`; `(0, 7394)` = `"0%"`; `(9000, 7394)` = `"122%"`; `(250, 0)` = `null`.
  - `audienceText({state:"fits", medianViews:250, postCount:10, followerCount:7394, checkedAt:"2026-11-14T10:00:00Z"})` = `"≈250 views per post · 3% of 7,394 followers"`; with `followerCount: 0` = `"≈250 views per post"`; `state: "none"` = `null`.
  - `parseRecentViews("250\n1,200\n300")` = `[250, 1200, 300]`; `("250, 300, 1,200")` = `[250, 300, 1200]`; `("250 300;400")` = `[250, 300, 400]`; `("")` = `[]`; `("250,30")` → `{error}` (a comma between digits must be a thousands separator); `("-5")`, `("abc")` and 11 numbers → `{error}`.
  - `percentToBps("3")` = 300; `("0.5")` = 50; `("")` = null; `("101")`, `("0")`, `("1.234")` → `{error}`.
  - In `notifications.test.ts` and `notification-email.test.ts`: the three kinds are in the lists; `audience_flagged` for TikTok words as title `"Views on your TikTok posts look low for your audience size"`, body `"Your recent posts got a median of 260 views for 7,394 followers. If that's changed, ask for a recheck on your profile."`, href `"/profile"`; `audience_cleared` title `"Your TikTok views now fit your audience size"`; `audience_recheck_done` title `"We've rechecked your TikTok views"` with body per state: `low_views` "They're still low for your audience size.", `fits` "They fit your audience size.", `not_enough_posts` "There weren't enough recent posts to check." All three are `"always"` in `EMAIL_POLICY`.
- [ ] **Step 2: Run** `npm test` — expect FAIL. **Step 3: Implement.** **Step 4: Run** `npm test && npm run typecheck && npm run lint` — expect PASS.
- [ ] **Step 5: Commit** — `Word and parse audience figures in the app`.

### Task 7: Businesses see figures and can filter

**Files:**
- Modify: `src/components/creators/platform-list.tsx` (`PlatformSummary`, `PlatformDetails`), `src/lib/creator-profile.ts` (`DirectoryFilters`, `parseDirectoryFilters`, `directoryQuery`), `src/lib/creator-profile.test.ts`, `src/lib/db/creators.ts` (`searchCreators`), `src/components/creators/directory-filters.tsx`, `src/app/(portal)/(business)/business/creators/page.tsx`
- Check: `src/app/(portal)/(business)/business/campaigns/[id]/applications/page.tsx` and `src/components/creators/creator-profile-view.tsx` render through these components (they do today; confirm).

**Interfaces:**
- Consumes: `AudienceFigures`, `audienceText`, `audienceSourceText`, `AUDIENCE_*_TEXT` (Task 6).
- `DirectoryFilters` gains `hideLowViews?: boolean`; `parseDirectoryFilters(params, slugs, { canFilterByRate, canFilterByViews })` reads `views=fit` only when `canFilterByViews`; `directoryQuery` writes `views=fit`.
- [ ] **Step 1: Failing tests** in `creator-profile.test.ts`: `parseDirectoryFilters({views: "fit"}, [], {canFilterByRate: true, canFilterByViews: true}).hideLowViews` = true; with `canFilterByViews: false` it is `undefined`; `directoryQuery({sort:"newest", page:1, hideLowViews:true})` = `"views=fit"`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement**: `PlatformSummary` (cards) adds one compact line per platform under the count when `audience` is present and not `none`: the flag text for `low_views`, else `≈{median} views/post`. `PlatformDetails` shows `audienceText`, `audienceSourceText` and, for `low_views`, a neutral callout with `AUDIENCE_LOW_TEXT`; `AUDIENCE_NONE_TEXT` when `state` is `none`; nothing at all when `audience` is null (signed-out). The business Find creators filters get a switch "Hide creators whose views are low for their audience size"; pass `hide_low_views` in `searchCreators`.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run lint`; start the app against the throwaway DB (`next start -p 3100` with local env overrides, per memory) and check `/business/creators`, a creator's page signed in as a business and signed out, and an applications page, at 390px and desktop.
- [ ] **Step 5: Commit** — `Show view figures to businesses and add the low-views filter`.

### Task 8: The campaign switch in the app

**Files:**
- Modify: `src/app/(portal)/(business)/business/campaigns/campaign-form.tsx` (beside `verifiedOnly`, ~line 517), `src/lib/campaign.ts` (form type ~509, parser ~824, `Problem` and `problemText` ~927), `src/lib/db/campaigns.ts` (select ~108, mapping ~124, save ~190, card ~588, problems ~646), `src/components/campaigns/campaign-facts.tsx` (~164–190), the campaign eligibility UI that renders `problemText`, `src/lib/campaign.test.ts`

**Interfaces:**
- `viewsFitOnly: boolean` next to `verifiedOnly` everywhere it appears; `Problem` gains `{ code: "low_views"; platform: Platform }`.
- [ ] **Step 1: Failing tests**: the form parser reads `viewsFitOnly` from `"on"`; `problemText({code:"low_views", platform:"tiktok"}, …)` = `"Your recent TikTok views are low for your audience size."`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement**: checkbox "Only creators whose views fit their audience", hint "Creators we've checked whose recent posts get low views for their follower count can't apply. Creators we haven't checked yet still can." Locked like `verifiedOnly` once live. Facts: the followers fact gets `", views fit audience"` appended when on. Where problems are listed for a creator, a `low_views` problem also shows a "Request a recheck" link to `/profile`.
- [ ] **Step 4: Run** tests/typecheck/lint; create a draft with the switch on, publish it (admin approval for a first campaign), view it as flagged Bayo and as Chidi.
- [ ] **Step 5: Commit** — `Add the views-fit requirement to the campaign form`.

### Task 9: The creator's own figures and recheck

**Files:**
- Modify: `src/app/(portal)/(influencer)/profile/platform-card.tsx`, `src/app/(portal)/(influencer)/profile/actions.ts`, the profile page that loads platforms (pass `listOwnAudience()` results by platform)

**Interfaces:**
- Consumes: `listOwnAudience()`, `requestAudienceRecheck()`, `ownAudienceReason`, `audienceText`, `audienceSourceText` (Task 6).
- Produces: `requestAudienceRecheckAction(form: FormData)` (authenticate → creator role → validate platform → call → revalidate `/profile`).
- [ ] **Step 1:** On a verified platform card: figures and source when checked; for `low_views` a neutral callout with `ownAudienceReason`; "Request recheck" when `state` isn't `none`, disabled with "Recheck requested" when open, or "You can ask again on {date}" before `recheck_available_at`; refusal words from `refusals.ts` on failure.
- [ ] **Step 2: Verify** typecheck/lint and in the browser as Bayo: request, see the open state, the admin answers (Task 10 or SQL), the notification arrives in the bell.
- [ ] **Step 3: Commit** — `Show creators their view figures and let them ask for a recheck`.

### Task 10: Admin tools and the docs

**Files:**
- Modify: `src/app/(portal)/(admin)/admin/verification/page.tsx`, `src/app/(portal)/(admin)/admin/review-form.tsx` (or wherever the verify form lives), `src/app/(portal)/(admin)/admin/actions.ts` (`reviewVerificationAction`)
- Create: `src/app/(portal)/(admin)/admin/verification/audience.tsx` (sections), skeleton additions in the page's `PageLoading`
- Docs: `CLAUDE.md` (§5 a short "Audience check" paragraph under Campaign/creator rules, §8 the three notification kinds, §12 decided 2026-11-27), `docs/creator-directory-decisions.md` (new §6), `docs/TODO.md` (pieces 2–4: start the TikTok app review; TikTok connect; YouTube then Instagram; clicks per 1,000 followers; set the first cut-offs from real checks)

**Interfaces:**
- Consumes: Task 6's db functions and parsers.
- Produces: `recordAudienceCheckAction`, `setAudienceCutoffAction` server actions (authenticate → admin → validate with `parseRecentViews`/`percentToBps` → call).
- [ ] **Step 1:** Verify form: optional "Views on recent {format}" textarea, hint "Up to 10 most recent {format} from the last 90 days, newest first. One number per line or separated by commas." using `AUDIENCE_POST_FORMAT`; parse errors shown inline.
- [ ] **Step 2:** Sections on `/admin/verification`: "Recheck requests" (oldest first, last figures, an add-check form per row), "Verified platforms" (`listVerifiedPlatforms`, paged, never-checked first, add-check form), "Cut-offs" (one row per platform, percent input, blank = no flags; previewing how many creators a value would flag is out of scope).
- [ ] **Step 3: Verify** typecheck/lint/tests; in the browser as the admin: approve a verification with views, add a check from the list, answer a recheck, set and clear a cut-off; confirm the creator's bell notices; check at 390px.
- [ ] **Step 4:** Write the docs changes.
- [ ] **Step 5:** Full run: `supabase test db` (all suites), `npm test`, `npm run typecheck`, `npm run lint`, `next build` with local overrides. Commit — `Add admin audience tools and document the audience check`.
