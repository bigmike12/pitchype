# Hire Ratings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After a started hire settles, the business and the creator can each rate the other (1–5 stars, optional comment), double-blind until both rate or 14 days pass; ratings show to the counterpart's side and admins only, one voice per rater, nothing until 3 different raters; the rated person can reply once and report; admins can hide.

**Architecture:** One `hire_ratings` table (at most one row per side per hire) with the reply and admin-hide fields on the same row. The rateable rule, the reveal rule and the "latest per rater, 3 raters minimum" summary each live in one database function; every read goes through details-gated `security definer` functions. The app formats and words.

**Tech Stack:** Supabase Postgres (plpgsql, RLS, pgTAP), Next.js App Router Server Components and Server Actions, TypeScript strict, `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-28-hire-ratings-design.md` (read it first; it is the binding authority).

## Global Constraints

- Build **after the audience check is finished**, on a branch `hire-ratings` created from the audience-check branch head (it replaces `campaign_card()`, whose latest definition is in `20261204100400_campaign_views_fit_only.sql`); rebase onto `main` once the audience check merges.
- Migrations: new files from `20261205100000` onward, one per DB task; never edit an applied migration; replace functions from their **latest** definition.
- New tables: RLS on, default deny, no direct writes by any role; writes only through `security definer` functions with `set search_path = ''`.
- Refusals: `errcode 'P0001'` with the code as message, words in `src/lib/refusals.ts`; permission `'42501'`; bad arguments `'22023'`.
- Values from the spec: stars integer 1–5; comment optional, 1–500 chars after trim; reply 1–500 chars, one per rating, editable for 7 days from first reply; reveal = both rated OR `settled_at + 14 days`; rating closes at the reveal; rateable only when `started_at` and `settled_at` are set and `settled_at >= ` the ratings launch time; minimum **3 different raters** before anyone but the rated person sees stars or comments; one voice per rater = their latest revealed, visible rating; report reasons `abusive`, `untrue`, `contact_details`, `other` with an optional note ≤ 500.
- Comments and replies refused with P0001 `rating_contact_details` when `contact_detail_kind()` finds contact details; **not** a strike. Blocks, strikes and suspension never stop rating or replying.
- Visibility: creator ratings → businesses and admins (`viewer_sees_creator_details()`); business ratings → creators, admins and that business; the rated person sees all revealed ratings they received; signed-out pages, share images, `llms.txt`, JSON-LD gain nothing. No sorting or filtering by rating.
- Copy: neutral; curly apostrophe ’; stars drawn with Lucide `Star`; design-system tokens only; check 390px; new loading sections get skeletons.
- pgTAP only on the throwaway instance (same procedure as the audience check: rsync `supabase/` excluding `config.toml` and `.temp`, `supabase db reset`, `supabase test db`, Homebrew supabase v2.65.5); never the owner's local DB. Node tooling with `/opt/homebrew/bin` first on PATH.
- Commit trailer: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A business rates, reads nothing, then the 14 days pass and the creator tries to rate**: refused (`rating_closed`), because the business's rating is now visible. Pinned in Task 1.
2. **The same business rates the same creator on three hires**: the creator still shows "Not enough ratings yet" to other businesses; one voice counted. Pinned in Task 2.
3. **An unrevealed rating leaks through a list or summary function** (to the other side, a third business, a creator, anon): never. Pinned in Task 2.
4. **The daily reveal job runs twice or late**: each rated person told once. Pinned in Task 4.
5. **A rating hidden by an admin after it reached 3 raters**: the count drops below 3 and stars/comments disappear for others. Pinned in Task 3.

---

### Task 1: Ratings table, the rateable rule and the reveal rule

**Files:**
- Create: `supabase/migrations/20261205100000_hire_ratings.sql`
- Test: `supabase/tests/hire_ratings.test.sql`

**Interfaces:**
- Produces:
  - table `public.ratings_launch (id boolean primary key default true check (id), launched_at timestamptz not null default now())` with one row inserted by the migration (the launch time is when the migration ran in that environment).
  - table `public.hire_ratings (id uuid pk, engagement_id uuid → engagements on delete cascade, rater_id uuid → users, rated_id uuid → users, rater_role user_role check in ('business','influencer'), stars smallint check 1–5, comment text null check trimmed 1–500, created_at, updated_at, reply text null check trimmed 1–500, replied_at timestamptz null, hidden_at, hidden_by, hidden_reason, reveal_notified_at timestamptz null)`; unique `(engagement_id, rater_id)`; index `(rated_id)`.
  - `public.hire_rating_revealed(engagement uuid) returns boolean` (stable): true when two ratings exist for it, or `now() >= settled_at + interval '14 days'`.
  - `public.hire_rateable(engagement uuid, person uuid) returns text` (stable, internal): null when `person` may rate now, else a refusal code: `not_party`, `not_rateable` (not started, not settled, or settled before launch), `rating_closed` (revealed).
  - `public.rate_hire(engagement uuid, stars integer, comment text default null) returns uuid`: the caller rates the other side; insert or update their own row while `hire_rateable` is null; trims comment, empty → null; refuses `rating_contact_details`; `22023` for stars outside 1–5 or comment over 500.
  - `public.delete_hire_rating(engagement uuid) returns void`: the caller removes their own unrevealed rating; `rating_closed` after the reveal.
  - `public.hire_rating_state(engagement uuid) returns jsonb` for a party: `{rateable: bool, closes_at, mine: {stars, comment} | null, theirs: {stars, comment, reply} | null (only when revealed and not hidden)}`; `not_party` refusal otherwise; admins get both.
  - RLS: no role selects `hire_ratings` directly (reads only through functions); `ratings_launch` readable by nobody but functions.
- [ ] **Step 1: Write the failing test** with a business Ada, creator Bayo, a second business Kemi, an admin; engagements created as the owner in states: started+settled after launch; not started+settled; started+settled before launch (set `ratings_launch.launched_at` later than its `settled_at` for that row only by inserting the engagement with an earlier `settled_at`); asserting: Ada rates Bayo 4 with "Great work" → ok, `hire_rating_state` as Bayo shows `theirs` null; Ada edits to 5 → ok; Bayo rates Ada 3 → both revealed, Ada's state shows Bayo's 3; Ada editing now → `rating_closed`; on a second hire Ada rates, then `settled_at` is moved 15 days back as the owner → Bayo's `rate_hire` → `rating_closed`; Kemi rating Ada's hire → `not_party`; unstarted or pre-launch hire → `not_rateable`; stars 0 and 6 → `22023`; comment "call 08012345678" → `rating_contact_details`; whitespace comment stored as null; a block between Ada and Bayo (insert as owner, see existing block table) doesn't stop rating; `select from hire_ratings` as authenticated → 0 rows or `42501`; delete while hidden works, after reveal `rating_closed`.
- [ ] **Step 2: Run** on the throwaway instance — FAIL.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** the new file and the full suite — PASS.
- [ ] **Step 5: Commit** — `Add hire ratings with a double-blind reveal`.

### Task 2: Summaries and lists (one voice per rater, 3-rater minimum)

**Files:**
- Create: `supabase/migrations/20261205100100_hire_rating_reads.sql`
- Test: `supabase/tests/hire_rating_reads.test.sql`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - internal view `public.rating_voices`: for each `(rated_id, rater_id)`, the latest (`created_at`) rating that is revealed and not hidden.
  - `public.rating_summary(rated uuid) returns jsonb` (internal): `{raters: int, average: numeric(2,1) | null}`; `average` null when `raters < 3`.
  - `public.creator_rating_summaries(creators uuid[]) returns table (user_id uuid, raters integer, average numeric)`: businesses and admins only (else `42501`); for directory profiles and applications.
  - `public.list_creator_ratings(creator uuid) returns table (rating_id uuid, stars smallint, comment text, rater_name text, rated_month date, reply text)`: businesses and admins; empty when fewer than 3 raters; one row per rater (their latest), newest first. `rater_name` = business name.
  - `public.list_business_ratings(business uuid)` with the same shape, for creators, admins and that business; `rater_name` = creator display name.
  - `campaign_card(k, viewer)` (latest in `20261204100400_campaign_views_fit_only.sql`) gains `'business_rating'`: `{raters, average}` from `rating_summary(k.business_id)` for creators, admins and the owner; JSON null for anyone else.
  - `public.own_received_ratings() returns table (rating_id uuid, engagement_id uuid, stars smallint, comment text, rater_name text, rated_month date, reply text, replied_at timestamptz, reply_editable boolean, hidden boolean)`: every revealed rating the caller received, all of them (not one per rater), newest first; hidden ones listed with `hidden = true` and no comment.
- [ ] **Step 1: Failing test**: three businesses each rate Bayo once (revealed) → summary `{raters:3, average}` correct to one decimal and `list_creator_ratings` 3 rows; one business rating Bayo on three hires → `raters = 1`, list empty for Kemi, `own_received_ratings` as Bayo shows 3; an unrevealed rating never appears in any function for Bayo, Kemi, another creator or anon; `creator_rating_summaries` as anon or a creator → `42501`; `list_business_ratings` as a business other than the owner → `42501`; `campaign_card` as a creator includes `business_rating`, as anon null.
- [ ] **Step 2–4:** run (FAIL), write, run (PASS incl. campaign suites); regenerate `src/types/database.ts`.
- [ ] **Step 5: Commit** — `Summarise ratings with one voice per rater`.

### Task 3: Replies, reports and admin hiding

**Files:**
- Create: `supabase/migrations/20261205100200_rating_moderation_kinds.sql` (enum values only), `supabase/migrations/20261205100300_rating_replies_and_reports.sql`
- Test: `supabase/tests/hire_rating_moderation.test.sql`

**Interfaces:**
- Produces:
  - `moderation_event_kind` gains `'rating_hidden'`, `'rating_unhidden'`; new enum `public.rating_report_reason ('abusive','untrue','contact_details','other')`.
  - `public.reply_to_rating(rating uuid, body text) returns void`: the rated person, revealed and not hidden ratings only; first reply sets `replied_at`; edits allowed until `replied_at + 7 days`, then `reply_closed`; `rating_contact_details`; `22023` outside 1–500.
  - table `public.rating_reports (id, rating_id, reporter_id, reason rating_report_reason, note text null ≤500, created_at, resolved_by, resolved_at)`; one open report per (rating, reporter).
  - `public.report_rating(rating uuid, reason rating_report_reason, note text default null) returns uuid`: the rated person only, revealed ratings only; `report_open` if they have one open.
  - `public.hide_rating(rating uuid, reason text) returns void` / `public.unhide_rating(rating uuid, reason text)`: admins; reason required (trimmed, 3–500, else `22023`); write `moderation_events`; resolve open reports on hide.
  - `public.list_rating_reports() returns table (...)`: admins, open reports oldest first, with the rating, both names and the hire id.
- [ ] **Step 1: Failing test**: reply works once revealed, edit within 7 days, `reply_closed` after (move `replied_at` back as owner), contact details refused, rater can't reply; report by the rated person, second open report → `report_open`; non-admin hide → `42501`; hide with no reason → `22023`; after hide the creator with exactly 3 raters drops to `raters = 2` and `list_creator_ratings` is empty for businesses; unhide restores; `moderation_events` rows written.
- [ ] **Step 2–4:** run, write, run; regenerate types.
- [ ] **Step 5: Commit** — `Let people reply to and report ratings, and admins hide them`.

### Task 4: Notifications and the daily reveal step

**Files:**
- Create: `supabase/migrations/20261205100400_rating_notification_kinds.sql` (enum values), `supabase/migrations/20261205100500_rating_notifications.sql`
- Modify: `src/lib/review-deadlines.ts` (+ test) to call the new step
- Test: `supabase/tests/hire_rating_notifications.test.sql`

**Interfaces:**
- Produces:
  - kinds `rating_requested` {engagement_id, role}, `rating_revealed` {engagement_id}, `rating_reply` {engagement_id}, `rating_hidden` {engagement_id, reason}.
  - trigger on `engagements` after update of `settled_at`: when it becomes set, `started_at` is set and `settled_at >= launched_at`, notify both parties `rating_requested` once.
  - `rate_hire` (replaced): when the call reveals the hire because both have now rated, notify the other party (the first rater, who is rated by this new rating) `rating_revealed` and mark both rows `reveal_notified_at`; never the caller.
  - `public.run_rating_reveals() returns integer` (service role): for hires revealed by time with any rating whose `reveal_notified_at` is null, notify each rated person once and set `reveal_notified_at`; safe twice.
  - `reply_to_rating` notifies the rater `rating_reply` on the first reply only; `hide_rating` notifies both parties `rating_hidden` (never the admin).
  - `src/lib/review-deadlines.ts`: a `runRatingReveals` dep and step, reported in the result like `checkpointNotices`.
- [ ] **Step 1: Failing tests**: settling a started post-launch hire writes two `rating_requested`; a pre-launch or unstarted one writes none; second rater → one `rating_revealed` to the first rater, none to the caller; `run_rating_reveals()` twice after moving `settled_at` back writes one notice per rated person; reply → one `rating_reply`, edit → none; hide → two `rating_hidden`. Node: `runReviewDeadlines` calls the step and a failure in it is reported like the others.
- [ ] **Step 2–4:** run, write, run (pgTAP + `npm test`).
- [ ] **Step 5: Commit** — `Tell people when ratings open, reveal and change`.

### Task 5: App words, formatting and data functions

**Files:**
- Create: `src/lib/ratings.ts`, `src/lib/ratings.test.ts`, `src/lib/db/ratings.ts`
- Modify: `src/lib/refusals.ts`, `src/lib/notifications.ts`, `src/lib/notification-email.ts`, `src/lib/notification-email-copy.ts`, their tests

**Interfaces:**
- `src/lib/ratings.ts`: `type RatingSummary = { raters: number; average: number | null }`; `ratingSummaryText(s): string` → `"★ 4.6 · 12 ratings"`, `"★ 5.0 · 3 ratings"`, and `"Not enough ratings yet"` when `average` is null; `ratedMonthText(date)` → `"Nov 2026"` (Lagos time); `RATING_COMMENT_MAX = 500`; `RATING_REPORT_REASONS` with labels "Abusive", "Not true", "Contact details", "Something else".
- `src/lib/db/ratings.ts`: one function per DB function from Tasks 1–3 (`rateHire`, `deleteHireRating`, `hireRatingState`, `creatorRatingSummaries`, `listCreatorRatings`, `listBusinessRatings`, `ownReceivedRatings`, `replyToRating`, `reportRating`, `hideRating`, `unhideRating`, `listRatingReports`), refusals through `refused()`.
- Refusals: `not_party` "This isn’t your hire.", `not_rateable` "This hire can’t be rated.", `rating_closed` "Ratings for this hire are closed.", `rating_contact_details` "Keep contact details out of ratings.", `reply_closed` "Replies can be changed for 7 days.", `report_open` "You’ve already reported this rating."
- Notifications (in-app, href to the hire page for the reader's role): `rating_requested` "Rate your work with {name}" / "Rate {business}"; `rating_revealed` "You have a new rating"; `rating_reply` "{name} replied to your rating"; `rating_hidden` "A rating was removed" with the reason as body. Email: the first three in the `"applications"` group, `rating_hidden` `"always"`; email copy for each.
- [ ] **Step 1: Failing tests** for the formats above (incl. `raters: 1, average: null`) and notification wording.
- [ ] **Step 2–4:** RED, implement, `npm test && npm run typecheck && npm run lint`.
- [ ] **Step 5: Commit** — `Word and format ratings in the app`.

### Task 6: Rating a hire (both sides)

**Files:**
- Create: `src/components/ratings/rate-hire-form.tsx`, `src/components/ratings/stars.tsx`
- Modify: `src/app/(portal)/(business)/business/engagements/[id]/page.tsx`, `…/actions.ts`, `…/review-form.tsx` (after accepting, the confirmation offers "Rate this creator"), `src/app/(portal)/(influencer)/jobs/[id]/page.tsx`, `…/actions.ts`

**Interfaces:**
- Consumes: `hireRatingState`, `rateHire`, `deleteHireRating` (Task 5).
- Produces: `rateHireAction(form)`, `deleteHireRatingAction(form)` in each page's `actions.ts` (authenticate → role → validate stars 1–5 and comment length → call → revalidate).
- [ ] **Step 1:** Rate panel when `rateable`: star picker (radio inputs styled as stars, keyboard-accessible, labels "1 star"…"5 stars"), optional comment (counter to 500), "Ratings stay hidden until you both rate or 14 days pass." When rated and unrevealed: your rating with Edit and Remove and "Hidden until … " date. When revealed: both ratings (theirs if any), read-only. Nothing when not rateable and never rated.
- [ ] **Step 2: Verify** typecheck/lint/tests, and in the browser against the throwaway DB as both sides at 390px and desktop.
- [ ] **Step 3: Commit** — `Let both sides rate a finished hire`.

### Task 7: Showing ratings to the other side

**Files:**
- Create: `src/components/ratings/rating-summary.tsx`, `src/components/ratings/rating-list.tsx`
- Modify: creator profile view (`src/components/creators/creator-profile-view.tsx`, data from `src/app/(marketing)/creators/[slug]/page.tsx` and `src/app/(portal)/(business)/business/creators/[slug]/page.tsx` when details are visible), applications page (`…/business/campaigns/[id]/applications/page.tsx` + `src/lib/db/applications.ts` batch via `creatorRatingSummaries`), creator campaign page (`src/app/(portal)/(influencer)/campaigns/[id]/page.tsx`) and board card (`src/app/(portal)/(influencer)/campaigns/campaign-card.tsx`, from `campaign_card`'s `business_rating`), `src/lib/db/campaigns.ts` (parse `business_rating`)
- [ ] **Step 1:** `RatingSummary` shows `ratingSummaryText`; `RatingList` shows up to 5 comments (stars, comment, "{name} · {month}", reply indented), then "Show all" (expands in place). Signed-out and creators viewing a creator see nothing; businesses viewing a business see nothing (except the owner on their own campaign). No sort or filter added anywhere.
- [ ] **Step 2: Verify** tests/typecheck/lint and browser at 390px.
- [ ] **Step 3: Commit** — `Show ratings to the other side`.

### Task 8: Own ratings, replies, reports, admin hiding, docs

**Files:**
- Create: `src/app/(portal)/ratings/page.tsx` (+ `actions.ts`, skeleton in `PageLoading`) for businesses and creators; an admin section on `src/app/(portal)/(admin)/admin/reports/page.tsx` for rating reports
- Modify: the portal sidebar (add "Ratings" for business and influencer roles), `CLAUDE.md` (§5 a "Ratings" paragraph, §8 the four kinds, §12 decided 2026-11-28), `docs/TODO.md`, `docs/DESIGN_SYSTEM.md` (stars, summary, list)
- [ ] **Step 1:** `/ratings`: own summary, then every revealed rating received (`ownReceivedRatings`) with Reply (one, editable 7 days; shows "You can change this until …"), Report (reason radio + optional note); hidden ones say "Removed by Pitchype" with no comment.
- [ ] **Step 2:** Admin reports section: open rating reports oldest first, the rating and reply, both names, link to the hire's admin trail, Hide (reason required) and Dismiss; hidden ratings can be unhidden from the same list's "Recently hidden".
- [ ] **Step 3: Verify** everything: `supabase test db` (all), `npm test`, `npm run typecheck`, `npm run lint`, build with local overrides, browser pass as business, creator and admin at 390px.
- [ ] **Step 4: Commit** — `Add the ratings page and admin hiding, and document ratings`.
