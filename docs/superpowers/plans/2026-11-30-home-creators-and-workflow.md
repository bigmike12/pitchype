# Home page creators and workflow section: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins choose up to four hero creators (empty places fill
automatically, verified first), and a scroll-tracked six-step workflow
section follows the hero.

**Architecture:** A `home_creator_picks` table plus two security-definer
functions (`set_home_creator_picks`, admins only; `home_creators`, public and
always signed-out shaped). The hero reads `home_creators()` through the
cached `listHeroCreators()`, tagged `home-creators`; admin actions refresh
the tag. The workflow is a server component with one small client component
that highlights the step in view.

**Tech stack:** Next.js 16 (Cache Components, `cacheTag`/`updateTag`),
Supabase Postgres + pgTAP, Tailwind v4 tokens.

**Spec:** `docs/superpowers/specs/2026-11-30-home-creators-and-workflow-design.md`

## Global constraints

- Database access only in `src/lib/db/*`; Server Actions check
  `requireRole("admin")`, then the database checks again.
- New migration only; never edit an applied one. Don't `supabase db reset`
  the user's local DB: run pgTAP on a throwaway instance (memory: local DB
  drift).
- No rates or handles from `home_creators()` for any caller.
- Copy covers only built features; fees from `lib/fees.ts`; sample pictures
  `role="img"` with "Sample: …" labels, no visible "Sample" tag.
- Every page checked at 390px; works with motion off and without JavaScript.
- Lint, typecheck, `npm test`, `next build` pass.

## Review focus

1. A pick who is later hidden, unpublished, suspended or loses their photo:
   not returned, and re-saving the list (move or remove another pick) still
   works. Test in Task 1.
2. Two admins editing at once: last save wins, never more than four rows
   (unique position, replace in one transaction). Test: five slugs refused.
3. An anonymous caller of `home_creators()` never sees `starting_rate_kobo`
   or handles. Test in Task 1.
4. Tapping a tab on a phone lands the step's title below the sticky header
   and tab bar (`scroll-margin-top`). Checked by screenshot in Task 4.
5. Fewer than four eligible creators in total: the hero falls back to the
   samples (unchanged rule). Checked locally (one creator with a photo).

---

### Task 1: Picks table and functions

**Files:** Create `supabase/migrations/20261204100000_home_creator_picks.sql`,
`supabase/tests/home_creators.test.sql`. Modify `src/types/database.ts`
(add the table and two functions by hand, matching generated style).

**Produces:**
- `public.set_home_creator_picks(creator_slugs text[]) returns void`, admin
  only (`42501` otherwise). Raises `P0001` with messages `too_many_picks`
  (> 4), `duplicate_pick`, `creator_not_eligible` (a slug not already picked
  that isn't in `listed_creators` with `photo_version is not null`).
  Already-picked creators may stay even if no longer eligible.
- `public.home_creators() returns table (slug, display_name, photo_version,
  media_key, state, city, niches, platforms jsonb, picked boolean)`, granted
  to `anon, authenticated`: eligible picks by position, then eligible
  non-picks verified first, then `created_at desc`, limit 4; platforms via
  `creator_platforms_json(user_id, false)`.

- [ ] Write the pgTAP test (plan count to match): admin sets
  `{tunde, kemi}` → `home_creators()` starts tunde, kemi with
  `picked = true`; business and anon calling `set_` → `42501`; five slugs →
  `too_many_picks`; repeated slug → `duplicate_pick`; draft creator →
  `creator_not_eligible`; hide kemi → kemi not returned; then
  `set_(['tunde','kemi'])` still lives; anon can call `home_creators()`;
  no returned row has handles (platform json has no `handle` values).
- [ ] Run on the throwaway instance: fails (functions missing).
- [ ] Write the migration (RLS on, admin select policy, no write grants).
- [ ] Run: passes. Run the existing `creator_portfolio` and
  `creator_directory_rls` suites too.
- [ ] Commit.

### Task 2: Hero reads the picks

**Files:** Modify `src/lib/db/creators.ts` (`listHeroCreators` calls
`home_creators`, adds `cacheTag("home-creators")`; add
`HOME_CREATORS_TAG`), `src/components/landing/hero.tsx` (no behaviour
change beyond the source).

- [ ] Typecheck, build, check the home page still shows samples locally.
- [ ] Commit.

### Task 3: Admin page `/admin/home-creators`

**Files:** Create `src/app/(portal)/(admin)/admin/home-creators/page.tsx`.
Modify `src/lib/db/creators.ts` (`listHomeCreatorPicks(): Promise<{slug,
displayName, city, photoUrl, shown}[]>` for admins, `setHomeCreatorPicks(
slugs): Promise<{ok: true} | {ok: false; code}>`),
`src/app/(portal)/(admin)/admin/actions.ts` (`addHomeCreatorAction`,
`removeHomeCreatorAction`, `moveHomeCreatorAction`, each →
`updateTag(HOME_CREATORS_TAG)` and `refresh()`), `src/lib/portal.ts` +
`portal.test.ts` (nav entry "Home page creators", group "Review"), the
admin home quick link, the shell icon map if a new icon is needed.

- [ ] Update `portal.test.ts` with the new entry; run: fails.
- [ ] Add the nav entry; run: passes.
- [ ] Build the page: preview (cards marked Picked or Automatic), picks
  with Move up / Move down / Remove, search (`?q=`) over listed creators with
  a photo with Add; refusals shown from `?error=`; skeleton fallback.
- [ ] Sign in as an admin locally, add, reorder, remove; screenshot at 390
  and 1440.
- [ ] Commit.

### Task 4: Workflow section

**Files:** Create `src/components/landing/workflow.tsx` (server: heading,
tab bar, six steps, pictures), `src/components/landing/workflow-tabs.tsx`
(client: highlights the step in view, `aria-current="step"`, scrolls the
active tab into view on phones). Modify `src/app/(marketing)/page.tsx`
(replace `HowMoneyMoves` with `Workflow`). Delete
`src/components/landing/money-picture.tsx`. Update `docs/DESIGN_SYSTEM.md`.

- [ ] Build the section with the spec's copy table; fee rate from
  `formatRate(BUSINESS_FEE_BPS)`.
- [ ] Sticky tab bar on all widths; panels sticky with equal height from
  1024px only; `scroll-margin-top` on each step.
- [ ] Screenshot at 390 and 1440 (top of section, mid-scroll, a tapped
  tab); check no sideways scroll, reduced motion, JavaScript off.
- [ ] Lint, typecheck, `npm test`, `next build`.
- [ ] Commit.
