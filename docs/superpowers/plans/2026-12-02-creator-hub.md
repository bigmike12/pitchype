# Creator Hub and Hype Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every creator a public page at `pitchype.me/<handle>` (links, socials, themes, live-preview editor) where fans can send Hypes that reach the creator's wallet through the existing ledger, with a 7-day hold, early release, chargeback debt and an admin finance view.

**Architecture:** One Next.js app serves both domains; `next.config.ts` rewrites requests on the hub host to `src/app/hub/*`. Hub data extends `influencer_profiles` plus small new tables; public reads go through security-definer functions. Hype is its own payment kind (`hypes` table, `pit_hy_` references) posting through the existing `post_ledger_group()` into two new ledger accounts (`creator_wallet_held`, `creator_debt`); hire-money functions are untouched.

**Tech Stack:** Next.js 16 (App Router, Cache Components), TypeScript strict, Supabase Postgres (migrations, RLS, pgTAP), Paystack, Resend, Tailwind v4 with the project tokens. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-02-creator-hub-design.md` (read it first; section numbers below refer to it).

## Global Constraints

- Branch `creator-hub` (from `origin/main` at `c05a8a7`). One commit per task at least; messages imperative and specific (CLAUDE.md §9), ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- CLAUDE.md is binding: §2 (plain functions, no new layers, no new dependencies), §2a (only `src/lib/db/*` queries the database; only `src/lib/paystack.ts` calls Paystack; only `src/lib/resend.ts` calls Resend), §6 (integer kobo, append-only ledger, idempotent webhooks, never trust client amounts), §7 (RLS on every table, default deny; authenticate → authorise → validate → act), §4a (tokens only; skeleton loading states; check at 390px; motion CSS-only under `motion-safe`).
- Migrations: new files only, named `2026120710xxxx_<what>.sql` in order from `20261207100000`. Never edit an applied migration. Never run `supabase db reset` on the user's database.
- Node tests: `PATH=/opt/homebrew/bin:$PATH node --test <file>` (Homebrew Node v26; the shell's default Node can't run `.ts` tests). Whole suite: `PATH=/opt/homebrew/bin:$PATH npm test`.
- pgTAP: the user's local database has leftover objects, so run on a throwaway copy: copy `supabase/` to the scratchpad, set `project_id = "pitchype-check"` and shift ports 5432x → 5532x in its `config.toml`, `supabase start -x studio,edge-runtime,logflare,vector,supavisor,postgres-meta,imgproxy,realtime,mailpit` (Homebrew `supabase` v2.65.5, not `npx`), `supabase test db`, then **`supabase stop --no-backup` straight away** (Docker has 4 GB). Below, "run pgTAP `<file>`" means this.
- Amounts (spec §6.1–6.2): Hype min ₦500 = `50_000` kobo; max ₦500,000 = `50_000_000`; creator fee `500` bps of `A`, no minimum; hold `7` days; early release `300` bps of the held total; fan pays `A + S` where `S` is the smallest whole-naira amount with `paystackCharge(A + S) <= S`.
- Rounding: every percentage is `round(x × bps / 10000)` half-up on integer kobo, the same as `feeKobo()` in `src/lib/fees.ts`.
- Handles: `^[a-z0-9]+(-[a-z0-9]+)*$`, 3–30 characters, stored lowercase; the handle **is** `influencer_profiles.slug`.
- Hub host env: `HUB_HOST` (production `pitchype.me`; local `hub.localhost:3030`) and `NEXT_PUBLIC_HUB_URL` (`https://pitchype.me`; local `http://hub.localhost:3030`). Add both to `.env.example`.
- References: Hype `pit_hy_<32 lowercase hex>`. Never reuse `pit_` or `pit_po_` shapes.
- Copy: plain, short, CLAUDE.md tone; no statistics, testimonials or "coming soon" sections; fan emails are never shown to creators.
- Ledger sign convention (CLAUDE.md §6.6): assets (`paystack`, `paystack_fees`, new `creator_debt`) positive; liabilities and revenue (`creator_wallet`, new `creator_wallet_held`, `platform_revenue`, …) negative. Every group sums to zero.
- Lock order in every new money function: the creator's `users` row (`for update`), then the `hypes` row(s).

## Review Focus

1. **A handle that was free when typed is taken at submit** (two sign-ups racing, or a reservation made between check and submit): sign-up must say "That handle was just taken" and keep the other fields, never create an account without a handle. Test in Task 3.
2. **Paystack's webhook and the return page confirm the same Hype at once, or the webhook arrives twice**: exactly one `hype_received` group. Tests in Task 13 (pgTAP) and Task 20 (race).
3. **A Hype clears while the creator's payout request runs, or early release runs while the daily job clears**: no Hype is credited twice, no negative balance. Tests in Task 20.
4. **A visitor opens `pitchype.me/<handle>` for an unpublished, hidden or suspended creator, or a handle that never existed**: the same 404 every time, never a hint the handle exists. Test in Task 8.
5. **A creator with debt tries every way out**: payout request, early release; both refused with clear words, and settling a hire never touches the debt. Tests in Task 16.

---

## Part A: Handles

### Task 1: Handle rules in TypeScript

**Files:**
- Create: `src/lib/handles.ts`, `src/lib/handles.test.ts`

**Interfaces:**
- Produces: `RESERVED_HANDLES: readonly string[]`; `type HandleProblem = "invalid" | "reserved"`; `normaliseHandle(raw: string): string` (trim, lowercase, strip one leading `@`); `checkHandleShape(handle: string): HandleProblem | null`; `type HandleAvailability = "available" | "taken" | "reserved" | "invalid"`; `HANDLE_MESSAGES: Record<Exclude<HandleAvailability,"available">, string>`.

- [ ] **Step 1: Write the failing tests** in `src/lib/handles.test.ts`:
  - `normaliseHandle("  @Ada-Eats ")` → `"ada-eats"`.
  - `checkHandleShape` → `null` for `"ada"`, `"ada-eats"`, `"a1-b2-c3"`, a 30-char handle; `"invalid"` for `"ad"`, a 31-char handle, `"-ada"`, `"ada-"`, `"ada--eats"`, `"ada_eats"`, `"ada.eats"`, `"Ada"`; `"reserved"` for every entry of `RESERVED_HANDLES`.
  - `RESERVED_HANDLES` includes at least: `admin, api, app, auth, blog, business, campaigns, creator, creators, dashboard, help, home, hub, hype, inbox, jobs, l, login, logout, me, pitchype, pricing, privacy, profile, r, settings, signup, support, terms, wallet, www`, and every top-level folder name under `src/app` (the test reads the directory and asserts each non-group, non-file segment is reserved).
- [ ] **Step 2: Run** `PATH=/opt/homebrew/bin:$PATH node --test src/lib/handles.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `src/lib/handles.ts` with the exports above. Messages: taken "That handle is taken. Try another.", reserved "That handle isn't available. Try another.", invalid "Use 3–30 letters, numbers or single hyphens."
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Commit** `Add handle rules and reserved words`.

### Task 2: Handle reservations, one free change and old-slug redirects in the database

**Files:**
- Create: `supabase/migrations/20261207100000_handles.sql`, `supabase/tests/handles.test.sql`
- Modify: `src/lib/handles.test.ts` (seed-equality test)

**Interfaces:**
- Consumes: Task 1's reserved list (copied into SQL; a test keeps them equal).
- Produces (SQL):
  - `handle_is_reserved(h text) returns boolean` (immutable, array literal).
  - `handle_availability(h text) returns text`: `'invalid' | 'reserved' | 'taken' | 'available'`; taken = in `influencer_profiles.slug`, in `slug_redirects.old_slug`, or in an unexpired `handle_reservations` row. Granted to `anon`, `authenticated`.
  - `reserve_handle(h text, for_email text) returns text`: service role only; inserts or replaces an expired row or a row for the same email; answers `'reserved'` or the availability problem. Reservation lasts 7 days.
  - Tables `handle_reservations (handle text primary key, email text not null, expires_at timestamptz not null)` and `slug_redirects (old_slug text primary key, user_id uuid not null references users, created_at timestamptz default now())`, RLS on, no grants (functions only).
  - `influencer_profiles` gains `handle_change_available boolean not null default false` (the migration sets it `true` for every existing row) and `handle_change_used_at timestamptz`.
  - A `before insert` trigger on `influencer_profiles` (security definer): if `new.slug is null`, takes the unexpired reservation whose `email` equals the user's `users.email`, sets `new.slug`, deletes the reservation.
  - `change_handle_once(new_handle text) returns text` (authenticated creator, own profile): requires `handle_change_available`; checks availability; in one transaction writes the old slug (if any) to `slug_redirects`, sets `slug`, sets `handle_change_available = false`, `handle_change_used_at = now()`; answers `'changed'` or the problem (`'not_available'` when the one change is used).
  - `set_first_handle(new_handle text) returns text` (authenticated creator whose `slug` is null): sets it; for unpublished creators without one.
  - The existing slug trigger stays as the fallback.
  - Audit: grep `src/` and migrations for code that treats "has a slug" as "is published" (for example `src/lib/db/creators.ts` near `listHomeCreatorPicks`); every listing must check `published`, not `slug`. Fix any that don't, in this task.

- [ ] **Step 1: Write the failing pgTAP tests** in `supabase/tests/handles.test.sql`: availability answers for each class (`'Ab'` invalid, `'admin'` reserved, an existing slug taken, an old redirect slug taken, a live reservation taken, an expired one available); `reserve_handle` twice by different emails → second gets `'taken'`; same email → `'reserved'`; an expired reservation is replaced; profile insert by a user whose email holds a reservation gets that slug and the reservation is gone; `change_handle_once` works once for an existing-account row, writes `slug_redirects`, refuses the second time with `'not_available'`, refuses for a new account (`handle_change_available = false`); `anon` cannot select either table; `reserve_handle` not executable by `anon` or `authenticated`.
- [ ] **Step 2: Add to `src/lib/handles.test.ts`** a test that reads the migration file, extracts the reserved array literal and asserts it equals `RESERVED_HANDLES` (same pattern as `src/lib/fee-config.test.ts`).
- [ ] **Step 3: Run** pgTAP `handles.test.sql` and the node test. Expected: FAIL.
- [ ] **Step 4: Write the migration** with the objects above.
- [ ] **Step 5: Run both again.** Expected: PASS. Also run pgTAP `creator_directory_rls.test.sql`, `creator_portfolio.test.sql` (unchanged behaviour). Expected: PASS.
- [ ] **Step 6: Regenerate types** (`npm run db:types` against the throwaway instance's port, or hand-add the new columns to `src/types/database.ts` if the generator can't reach it) and commit `Reserve handles at sign-up and allow one change for existing creators`.

### Task 3: Handle on the sign-up form

**Files:**
- Modify: `src/lib/credentials.ts` (+ its test), `src/lib/auth.ts` (`signUp`), `src/app/(auth)/signup/actions.ts`, `src/app/(auth)/signup/signup-form.tsx`, `src/app/(auth)/signup/page.tsx` (read `?handle=`)
- Create: `src/lib/db/handles.ts`

**Interfaces:**
- Consumes: Task 1 (`normaliseHandle`, `checkHandleShape`, `HANDLE_MESSAGES`), Task 2 SQL functions.
- Produces: `parseSignUpForm` returns `{ email, password, role, handle: string | null }` (handle required and shape-checked when `role === "influencer"`, ignored for business), error field `"handle"`; `checkHandleAvailability(handle: string): Promise<HandleAvailability>` and `reserveHandle(handle: string, email: string): Promise<"reserved" | HandleAvailability>` in `src/lib/db/handles.ts`; Server Action `checkHandleAction(handle: string): Promise<HandleAvailability>` (rate-limited with `createRateLimiter({ name: "handle-check", maxAttempts: 60, windowMs: 10 * 60 * 1000 })` by IP; answers `"invalid"` when limited so nothing leaks); `signUp` stores `signup_handle` in `options.data` next to `signup_role`.

- [ ] **Step 1: Write failing tests** in `src/lib/credentials.test.ts`: creator without handle → `errors.handle`; creator with `"@Ada-Eats"` → `handle: "ada-eats"`; creator with `"admin"` → `errors.handle` = reserved message; business with a handle → `handle: null`.
- [ ] **Step 2: Run** the node test. Expected: FAIL.
- [ ] **Step 3: Implement** the parser change, `src/lib/db/handles.ts` (service-role client for `reserveHandle`, the session/anon client for `checkHandleAvailability`), the action: after parsing and the rate limit, for creators call `reserveHandle`; if not `"reserved"`, return `{ status: "error", errors: { handle: HANDLE_MESSAGES[...] } }` with "That handle was just taken. Try another." for `"taken"`, keeping `values`; then `signUp`. The form shows a `pitchype.me/` prefixed handle field only when the creator role is chosen, prefilled from `?handle=`, checking availability 400 ms after typing stops and showing the answer under the field (`aria-live="polite"`).
- [ ] **Step 4: Run** the node test and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Exercise it** locally (dev server on 3030 is the user's; start your own `next start -p 3100` per the local notes): sign up a creator `e2e-handle@example.com` with a free handle, confirm via the local mail catcher, finish the first onboarding step, and check `influencer_profiles.slug`. Try a taken handle and see the message. Delete the test user afterwards.
- [ ] **Step 6: Commit** `Ask creators for their handle at sign-up`.

### Task 4: Old marketplace addresses redirect

**Files:**
- Modify: `src/lib/db/creators.ts` (add `findSlugRedirect(slug: string): Promise<string | null>`), `src/app/(marketing)/creators/[slug]/page.tsx`
- Create: `supabase/migrations/20261207100100_slug_redirect_lookup.sql` with `slug_redirect_target(old text) returns text` (anon-callable; the owner's current slug, only if their marketplace profile is published or their Hub is published, and not hidden); tests go in `handles.test.sql`. `findSlugRedirect` calls it.

- [ ] **Step 1: Failing pgTAP** in `handles.test.sql`: after a change, `slug_redirect_target(old)` returns the new slug; null for an unknown slug and for a hidden profile.
- [ ] **Step 2: Implement** the function and, in the profile page, when `getListedCreator` finds nothing, call `findSlugRedirect` and `permanentRedirect("/creators/" + target)`.
- [ ] **Step 3: Run** pgTAP and `npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Commit** `Redirect a creator's old address to their new handle`.

## Part B: The Hub page and editor

### Task 5: Hub data, public read and RLS

**Files:**
- Create: `supabase/migrations/20261207100200_creator_hub.sql`, `supabase/tests/creator_hub.test.sql`

**Interfaces:**
- Produces (SQL):
  - Types `hub_theme` (`porcelain`, `aurora`, `midnight`, `bold`) and `hub_accent` (8 values: `violet`, `coral`, `lime`, `ocean`, `rose`, `amber`, `forest`, `ink`).
  - `influencer_profiles` gains `hub_published boolean not null default false`, `hub_theme hub_theme not null default 'porcelain'`, `hub_accent hub_accent not null default 'violet'`, `hub_sections text[] not null default '{socials,links,hype,work_with_me}'` (check: distinct, each in `socials, links, hype, work_with_me, supporters`), `hype_enabled boolean not null default false`, `hype_early_release_blocked_at timestamptz`, `hype_early_release_blocked_reason text` (both null or both set; reason 2–200 chars).
  - `influencer_platforms.show_on_hub boolean not null default false`.
  - `hub_links (id uuid pk, user_id → influencer_profiles, title text 1–60 trimmed, url text https ≤ 2048, featured boolean default false, position int, created_at)`; at most 20 per creator and at most one featured (enforced in a before-insert/update trigger); unique `(user_id, position)` deferrable.
  - `hub_social_links (user_id, platform text check in ('facebook','threads','snapchat','linkedin','spotify','website'), url text https, primary key (user_id, platform))`.
  - `hub_page(h text) returns jsonb` (security definer, anon-callable): null unless the profile has that slug, `hub_published`, `hidden_at is null` and the user isn't suspended (use the same suspension test the directory uses). Returns `{userId, handle, displayName, bio, photo: {mediaKey, photoVersion}, theme, accent, sections, socials: [{platform, handle|url}] (only show_on_hub ones and hub_social_links), links: [{id, title, url, featured}] ordered by position, hypeEnabled, marketplacePublished, allowIndexing, updatedAt}`. Never returns legal name, email, rates or follower data.
  - `list_hub_handles() returns table(handle text, updated_at timestamptz)` for the sitemap: published, indexable, visible hubs.
  - RLS: creators select/insert/update/delete their own `hub_links` and `hub_social_links`; admins select all; `anon` nothing. Creators update the new `influencer_profiles` columns through the existing own-row update policy, except `hype_early_release_blocked_*`, which a trigger refuses unless the caller is an admin.
- [ ] **Step 1: Failing pgTAP** `creator_hub.test.sql`: `hub_page` returns null for unpublished, hidden, suspended and unknown handles, and the same shape for a published one; a handle on a platform with `show_on_hub = false` is absent; a 21st link and a second featured link are refused; `anon` can't select `hub_links`; creator A can't write creator B's links; a creator can't set `hype_early_release_blocked_at`; `hub_sections` with an unknown key or a duplicate is refused; the returned JSON has no key named `email`, `legal_name`, `starting_rate_kobo`.
- [ ] **Step 2: Run** pgTAP. Expected: FAIL.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** pgTAP `creator_hub.test.sql`, `creator_directory_rls.test.sql`, `users_profiles_rls.test.sql`. Expected: PASS.
- [ ] **Step 5: Regenerate types; commit** `Store creator hub settings, links and a public page read`.

### Task 6: Hub rules in TypeScript (links, sections, themes)

**Files:**
- Create: `src/lib/hub.ts`, `src/lib/hub.test.ts`
- Modify: `src/app/globals.css` (hub tokens)

**Interfaces:**
- Produces: `HUB_SECTIONS = ["socials","links","hype","work_with_me","supporters"] as const`, `type HubSection`; `HUB_THEMES` and `HUB_ACCENTS` (names matching Task 5 enums) with each accent's hex per theme; `checkHubLink(input: { title: string; url: string }): { ok: true; value: { title: string; url: string } } | { ok: false; error: "title" | "url" | "contact" | "blocked_host" }` (https only, ≤ 2048, `findContactDetails()` on the title and URL, blocked hosts `wa.me`, `api.whatsapp.com`, `chat.whatsapp.com`, `t.me`, schemes `tel:`, `mailto:`, `sms:`); `checkSocialUrl(platform, url)` (host must match the platform: facebook.com, threads.net, snapchat.com, linkedin.com, open.spotify.com; `website` any https not blocked); `linkIcon(url: string): string` (Lucide icon name from a known-domain map, default `"link"`); `checkSections(list: string[]): HubSection[] | null`; `contrastRatio(fg: string, bg: string): number`.
- [ ] **Step 1: Failing tests:** `checkHubLink` accepts `https://youtube.com/@ada`; refuses `http://…` (`url`), `https://wa.me/234…` (`blocked_host`), title `"Call 08031234567"` (`contact`), `mailto:` (`url`); `checkSocialUrl("facebook","https://evil.com")` refuses; `linkIcon("https://www.youtube.com/x") === "youtube"`; `checkSections(["links","links"]) === null`; **every accent on every theme has `contrastRatio(buttonText, accent) >= 4.5` and `contrastRatio(accent, themeBackground) >= 3`** (the readability promise from spec §7.3).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**; add `--hub-*` tokens for the four themes to `globals.css` (backgrounds, card, hairline, ink, muted-on-theme) matching the approved mockup (`.superpowers/brainstorm/13621-1796231249/content/appearance.html`, option A). Pick accent hexes that pass the test.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `Add hub link, section and theme rules`.

### Task 7: The Hub page component

**Files:**
- Create: `src/components/hub/hub-page.tsx`, `src/components/hub/hype-box.tsx` (display-only shell in this task: amounts and a disabled button; wired in Task 14), `src/components/hub/types.ts`
- Modify: `docs/DESIGN_SYSTEM.md` (new "Creator Hub" page pattern: themes, accents, layout, what's fixed)

**Interfaces:**
- Consumes: `hub_page` JSON shape (Task 5), `HUB_THEMES`/`linkIcon` (Task 6), the existing profile photo URL helper used by `creators/[slug]/page.tsx`.
- Produces: `type HubPageData` (camelCase mirror of `hub_page`), `HubPage({ data, mode }: { data: HubPageData; mode: "public" | "preview" }): JSX.Element`. In `preview` mode links don't navigate and the Hype button doesn't submit. Link hrefs in `public` mode are `/l/<id>` (Task 11). "Work with me" links to `${SITE_URL}/creators/<handle>` only when `marketplacePublished`. Footer "Made with Pitchype" → `NEXT_PUBLIC_HUB_URL`. The Hype section renders only when `hypeEnabled`; "Supporters" only when listed in `sections` (data arrives in Task 18).
- [ ] **Step 1: Build the component** from tokens only, mobile first (a centred ≤ 480px column on desktop), sections in `data.sections` order, featured link larger.
- [ ] **Step 2: Check** `npm run lint` and `npm run typecheck`. Expected: clean.
- [ ] **Step 3: Commit** `Add the creator hub page component`.

### Task 8: Routing on pitchype.me, the public page, SEO and the claim page

**Files:**
- Modify: `next.config.ts` (`rewrites`), `.env.example`, `src/lib/site.ts` (`HUB_URL`, `HUB_HOST` exports), `docs/PROVIDERS.md` (second domain, DNS and Vercel domain setup, how it works on plain Node)
- Create: `src/app/hub/layout.tsx` (404 unless the request host equals `HUB_HOST`; sets `<html>` metadata base to `HUB_URL`), `src/app/hub/page.tsx` (claim page), `src/app/hub/claim-form.tsx`, `src/app/hub/[handle]/page.tsx`, `src/app/hub/[handle]/opengraph-image.tsx`, `src/app/hub/[handle]/loading.tsx` (skeleton), `src/app/hub/not-found.tsx`, `src/app/hub/robots/route.ts`, `src/app/hub/sitemap/route.ts`, `src/lib/db/hub.ts` (`getHubPage(handle: string): Promise<HubPageData | null>`, `listHubHandles()`), `src/lib/hub-routing.test.ts`
- Create: `src/lib/hub-routing.ts` exporting `hubRewrites(hubHost: string)` used by `next.config.ts` (so it can be unit-tested).

**Interfaces:**
- Produces: `hubRewrites(host)` returns `beforeFiles` rewrites, all with `has: [{ type: "host", value: host }]`, in this order: `/` → `/hub`; `/robots.txt` → `/hub/robots`; `/sitemap.xml` → `/hub/sitemap`; `/hype/return` → `/hub/hype/return`; `/l/:id` → `/hub/l/:id`; `/api/hub/:path*` → `/api/hub/:path*` (no-op passthrough); `/:handle((?!_next|api)[^/.]+)` → `/hub/:handle`. When `HUB_HOST` is unset, no rewrites (the app behaves as today).
- [ ] **Step 1: Failing test** `src/lib/hub-routing.test.ts`: `hubRewrites("pitchype.me")` has the entries above in order; every entry has the host condition; `hubRewrites("")` is empty.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement** `hub-routing.ts` and wire it into `next.config.ts`. **Run.** Expected: PASS.
- [ ] **Step 4: Build the pages.** `[handle]/page.tsx`: `normaliseHandle`; not shape-valid → `notFound()`; `getHubPage`; null → check `findSlugRedirect` → `permanentRedirect("/" + target)`, else `notFound()`. Cache with `cacheTag("hub:" + handle)`. `generateMetadata`: title `"<Display name> (@handle) · Pitchype"`, description = bio, canonical `${HUB_URL}/<handle>`, `robots: { index: false }` when `!allowIndexing`. OG image built like `src/app/(marketing)/creators/[slug]/opengraph-image.tsx` (reuse its fonts folder by import path). Claim page: what the Hub is in two sentences, a handle box using `checkHandleAction` (Task 3) and a link to `${SITE_URL}/signup?role=influencer&handle=<h>`. Robots and sitemap route handlers list `listHubHandles()` with `HUB_URL`.
- [ ] **Step 5: Add** `HUB_HOST=hub.localhost:3030`, `NEXT_PUBLIC_HUB_URL=http://hub.localhost:3030` to `.env.example` with a comment; update `docs/PROVIDERS.md`.
- [ ] **Step 6: Exercise it** on your own `next start -p 3100` with `HUB_HOST=hub.localhost:3100`: `http://hub.localhost:3100/<published handle>` renders; `/<unpublished>`, `/<hidden>`, `/nope`, `/admin` all give the same 404 page; `http://localhost:3100/hub/<handle>` gives 404; `/` shows the claim page; `/robots.txt` and `/sitemap.xml` are the hub's; the page at 390px. (Review Focus 4.)
- [ ] **Step 7: Commit** `Serve creator hubs on the hub domain`.

### Task 9: The editor with live preview

**Files:**
- Create: `src/app/(portal)/(influencer)/my-page/page.tsx`, `.../my-page/loading.tsx`, `.../my-page/editor.tsx` (client: form state + `<HubPage mode="preview">`), `.../my-page/actions.ts`, `.../my-page/handle-form.tsx`
- Modify: `src/lib/db/hub.ts` (editor reads and writes), `src/components/shells/portal-nav.tsx` (creator group **Creator Hub**: "My page", "Hypes" (Hypes added in Task 18)), `src/proxy.ts` (`/my-page` in `SIGNED_IN_ONLY` and the matcher)

**Interfaces:**
- Consumes: Tasks 2, 5, 6, 7.
- Produces in `src/lib/db/hub.ts`: `getMyHub(): Promise<MyHub>` (all hub fields, links, socials, platforms with `showOnHub`, `handle`, `handleChangeAvailable`, `photo`, `displayName`, `bio`); `saveHubSettings(input: { published: boolean; theme: HubTheme; accent: HubAccent; sections: HubSection[]; hypeEnabled: boolean }): Promise<void>`; `saveHubLinks(links: { id?: string; title: string; url: string; featured: boolean }[]): Promise<void>` (replace-all in one call to a small security-invoker SQL function `save_hub_links(jsonb)` added to the Task 5 migration's follow-up `20261207100300_save_hub_links.sql`, so reorder is atomic); `setPlatformOnHub(platform, show: boolean)`; `saveHubSocialLink(platform, url | null)`. Server Actions validate with Task 6 before calling these, and `revalidateTag("hub:" + handle)`.
- Rules: publishing the Hub needs a handle (otherwise the handle picker shows first, `set_first_handle`); `hypeEnabled` can be saved now but the Hype box only takes payments once Part C ships. Photo, display name and bio aren't edited here: a line says "Your photo, name and bio come from your profile" with a link to `/profile` (one record, no duplicate forms). Section order uses up/down buttons. The socials list says once: "Showing a handle here makes it public, including to businesses who aren't signed in."
- [ ] **Step 1: Failing pgTAP** for `save_hub_links` in `creator_hub.test.sql`: replaces the set, keeps order, refuses 21 links and two featured, refuses for another user.
- [ ] **Step 2: Implement** the function, `db/hub.ts`, actions, the page (desktop: form left, preview right in a phone frame; under 768px: "Edit" / "Preview" tabs), the one-time handle change form ("You can change your handle once. Your old address will keep working.") shown only when `handleChangeAvailable`, and the skeleton.
- [ ] **Step 3: Run** pgTAP, `npm run lint`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 4: Exercise it** as the local creator test account: change theme, accent, sections, links (add, reorder, feature, delete), toggle a platform, publish; the preview updates as you type; the public page matches after save; check at 390px.
- [ ] **Step 5: Commit** `Add the hub editor with a live preview`.

### Task 10: Reports on the Hub

**Files:**
- Modify: `src/components/hub/hub-page.tsx` (a small "Report" link in `public` mode to the existing report flow at `src/app/(marketing)/creators/[slug]/report-form.tsx`, reused through a new `src/app/hub/[handle]/report/page.tsx` that renders the same form for that creator), the admin reports page to show the creator's hub links beside a report.
- [ ] **Step 1: Implement**; a hidden profile (existing admin "hide") hides the Hub by Task 5's rule, so no new admin control.
- [ ] **Step 2: Exercise:** report from the hub page, see it in `/admin/reports` with the links; hide the creator; the hub 404s.
- [ ] **Step 3: Commit** `Let visitors report a hub page`.

### Task 11: Page views and link clicks

**Files:**
- Create: `supabase/migrations/20261207100400_hub_stats.sql`, `supabase/tests/hub_stats.test.sql`, `src/app/hub/l/[id]/route.ts`, `src/app/api/hub/view/route.ts`, `src/components/hub/view-beacon.tsx` (client, renders nothing), `src/lib/hub-stats.ts`, `src/lib/hub-stats.test.ts`
- Modify: `src/lib/db/hub.ts`, the editor page (overview numbers)

**Interfaces:**
- Produces (SQL): tables `hub_daily_visits (user_id, day date, visitor_hash text, primary key (user_id, day, visitor_hash))` and `hub_link_clicks (link_id uuid → hub_links on delete cascade, day date, visitor_hash text, primary key (link_id, day, visitor_hash))`, RLS on, no grants; `record_hub_view(h text, visitor text)` and `record_hub_link_click(link uuid, visitor text) returns text` (the link's URL, or null if the hub isn't visible) — service role only, `insert … on conflict do nothing`, `day` in Africa/Lagos; `hub_stats() returns jsonb` (creator, own: `{views7, views30, links: [{id, title, clicks7, clicks30}]}`; "views" = unique visitors per day summed).
- Produces (TS, `src/lib/hub-stats.ts`): `hubVisitorHash(secret: string, ip: string, userAgent: string): string` (HMAC-SHA256 of `"hub:" + ip + "|" + ua`, hex), `isLikelyBot(headers: Headers): boolean` — import the existing bot/preview check from `src/app/r/[code]/redirect.ts` rather than copying it (move it to `src/lib/` if it isn't exported, keeping its tests passing).
- Link route: `GET /hub/l/[id]` → bots get the redirect without recording; others record then `302` with `Cache-Control: no-store`; unknown or hidden → the same 404 page as `/r/[code]`; recording failure still redirects (like `/r/[code]`). View route: `POST` with `{ handle }`, records unless bot, always `204`. The beacon calls `navigator.sendBeacon("/api/hub/view", …)` once on mount in `public` mode only.
- [ ] **Step 1: Failing tests:** node: `hubVisitorHash` is stable, differs by IP, never contains the IP; pgTAP: a second view by the same visitor the same Lagos day doesn't count; a click on a link of a hidden hub returns null and records nothing; `hub_stats()` only for the caller's own hub; tables not selectable by `anon`/`authenticated`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Exercise:** visit a hub twice and click a link; the editor's overview shows 1 view and 1 click.
- [ ] **Step 6: Commit** `Count hub views and link clicks`.

## Part C: Hype money

### Task 12: Hype fees in `fee_config` and `fees.ts`

**Files:**
- Create: `supabase/migrations/20261207100500_hype_fee_config.sql`
- Modify: `src/lib/fees.ts`, `src/lib/fees.test.ts`, `src/lib/fee-config.test.ts`

**Interfaces:**
- Produces (TS): `HYPE_FEE_BPS = 500`, `HYPE_MIN_KOBO = 50_000`, `HYPE_MAX_KOBO = 50_000_000`, `HYPE_HOLD_DAYS = 7`, `HYPE_EARLY_RELEASE_BPS = 300`; `hypeCharge(amountKobo: number): number` (S, whole naira, in kobo); `hypeAmounts(amountKobo: number): { amountKobo; chargeKobo; feeKobo; netKobo; totalKobo }`; `earlyReleaseFee(heldKobo: number): number`.
- Produces (SQL): `fee_config` columns `hype_fee_bps int not null default 500`, `hype_min_kobo bigint not null default 50000`, `hype_max_kobo bigint not null default 50000000`, `hype_hold_days int not null default 7`, `hype_early_release_bps int not null default 300` (checks: bps 0–10000, min > 0, max ≥ min, days 0–30); `hype_charge(amount bigint, cfg fee_config) returns bigint` and `hype_amounts(amount bigint, cfg fee_config) returns record` mirroring the TS.
- [ ] **Step 1: Failing tests** in `fees.test.ts`: `hypeCharge(50_000)` and `hypeCharge(100_000)` equal the smallest whole-naira `S` with `paystackCharge(A + S) <= S` (assert the property and that `S − 100` fails it); the property holds for every whole-naira `A` from ₦500 to ₦500,000 (loop); `hypeAmounts(50_000)` → fee `2_500`, net `47_500`; `hypeAmounts(100_000)` → fee `5_000`, net `95_000`; `earlyReleaseFee(1_000_000) === 30_000`; amounts below min, above max or not whole naira throw. In `fee-config.test.ts`: the new seed columns equal the TS constants, and a pgTAP-independent check that the SQL `hype_charge` body uses the same `paystack_rate` JSON (read the migration).
- [ ] **Step 2: Failing pgTAP** in `supabase/tests/hype_fees.test.sql`: `hype_charge` equals the TS values for ₦500, ₦1,000, ₦2,400, ₦2,500, ₦10,000, ₦200,000, ₦500,000 (hard-code the expected kobo produced by the TS function in Step 4 of this task and paste them).
- [ ] **Step 3: Run.** Expected: FAIL. **Step 4: Implement.** **Step 5: Run** node tests and pgTAP. Expected: PASS.
- [ ] **Step 6: Commit** `Add Hype fees to fee_config`.

### Task 13: Ledger accounts, `hypes`, starting and recording a Hype

**Files:**
- Create: `supabase/migrations/20261207100600_hype_ledger.sql`, `supabase/migrations/20261207100700_create_hypes.sql`, `supabase/tests/hypes.test.sql`
- Modify: `supabase/tests/ledger.test.sql`, `supabase/tests/audit.test.sql`, `src/lib/money-checks.ts` (+ test) only if the reconciliation result shape changes (it shouldn't)

**Interfaces:**
- Produces (ledger migration): accounts check adds `creator_wallet_held`, `creator_debt` (owner required for both, extend `ledger_entries_wallet_owner_check`); event types add `hype_received`, `hype_cleared`, `hype_released_early`, `hype_reversed`, `hype_debt_paid`; column `hype_id uuid` (FK added in the next migration); `post_ledger_group(...)` dropped and recreated with a trailing `hype uuid default null` (same body plus `hype_id`, same grants: none to `anon`/`authenticated`/`service_role`); `wallet_balance` accepts `creator_wallet_held` and `creator_debt` (debt returned as the positive amount owed: `sum(amount)`, not negated); `ledger_totals()` lists the two accounts; `record_reconciliation` expected cash = `−(escrow + business_wallet + creator_wallet + creator_wallet_held + payout_in_flight + platform_revenue) − paystack_fees − creator_debt`, and its note names the two Hype accounts on their own lines.
- Produces (hypes migration): type `hype_status` (`started, held, cleared, released_early, reversed, abandoned, needs_review`); table `hypes` with the columns in spec §9 plus `event_keys` handled through the existing processed-events table used by `record_card_payment` (reuse it; check its name in `20261113100100`); indexes on `(creator_id, status)`, `(status, clears_at)`, unique `reference`; RLS: creators select own rows through `my_hypes()` only (a function returning every column except `email`), admins via admin functions; no direct grants.
  - `start_hype(creator uuid, amount bigint, supporter_name text, anonymous boolean, message text, email text) returns jsonb` — service role only; refuses `hype_unavailable` (hub not visible, `hype_enabled` false, or the creator is suspended), `hype_amount` (outside min/max or not whole naira), `hype_message` (> 280 chars), `hype_name` (> 60 chars, required unless anonymous); `email` lowercase-trimmed 3–254; computes amounts from the latest `fee_config` via `hype_amounts`; inserts `status 'started'`; returns `{id, reference, totalKobo, chargeKobo, amountKobo}`.
  - `record_hype_payment(reference text, event_key text, paid_kobo bigint, currency text, paystack_fee_kobo bigint, paid_at timestamptz, payload jsonb) returns text` — service role only; stores the event key first (duplicate → `'duplicate'`); unknown reference → `'unknown_reference'`; locks creator `users` row then the hype; status not `started`/`abandoned` → `'duplicate'`; `currency <> 'NGN'` or `paid_kobo <> total_kobo` → set `needs_review`, `RAISE WARNING`, return `'needs_review'`; else set `held`, `paid_at`, `clears_at = paid_at + hold_days`, post `hype_received` (`paystack +G`, `creator_wallet_held −N` owner creator, `platform_revenue −(F+S)`, `hype` = id, reference) and a `paystack_fee` group for the actual charge exactly as `record_card_payment` does, then return `'held'`. A Hype recorded after the creator turned Hype off or the hub went private still records (the fan paid).
  - `abandon_stale_hypes() returns int` — `started` older than 24 h → `abandoned`.
- [ ] **Step 1: Failing pgTAP** `hypes.test.sql`: start refused for each reason; amounts frozen (₦1,000 → total, fee 5,000, net 95,000); record once → `held`, one `hype_received` group balanced, `wallet_balance(creator,'creator_wallet_held') = 95000`, `creator_wallet` unchanged; same event key → `'duplicate'`, no new rows; a different event key for the same paid reference → `'duplicate'`, no new rows; wrong amount and wrong currency → `needs_review`, no ledger rows; `my_hypes()` has no `email` column and returns only the caller's rows; `anon`/`authenticated` can't execute `start_hype` or `record_hype_payment`. In `ledger.test.sql`: the new accounts need an owner; `post_ledger_group` with `hype` writes `hype_id`; still no grants. In `audit.test.sql`: reconciliation expected cash with a held Hype and with a debt row matches the formula.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Write both migrations.** **Step 4: Run** these plus `funding`, `settlement`, `payouts`, `wallet_summary`, `engagement_creator_net` (unchanged behaviour). Expected: PASS.
- [ ] **Step 5: Commit** `Record Hypes in the ledger as held creator money`.

### Task 14: Paying a Hype (checkout, webhook, return page, receipt)

**Files:**
- Create: `src/lib/db/hypes.ts`, `src/app/hub/[handle]/actions.ts` (`startHypeAction`), `src/app/hub/hype/return/page.tsx`, `src/lib/hype-receipt.ts` (+ test)
- Modify: `src/lib/payments.ts` (+ `payments.test.ts`), `src/components/hub/hype-box.tsx`, `src/lib/email-template.ts` only if a plain receipt needs a variant (prefer reusing `renderEmail` with no greeting name)

**Interfaces:**
- Consumes: Task 13 functions; `initializeTransaction`, `verifyTransaction` in `src/lib/paystack.ts`; `findContactDetails`; `createRateLimiter`.
- Produces: `startHype(input): Promise<{ reference; totalKobo } | { error: string }>` and `recordHypePayment(...)` in `src/lib/db/hypes.ts` (service role); `confirmHype(reference: string): Promise<"held" | "duplicate" | "needs_review" | "unknown_reference" | "pending" | "failed">` in `src/lib/payments.ts`, built like `confirmCardPayment` (verify with Paystack; event key from the verified status, e.g. `paystack:<reference>:success`; `reversed`/`failed` → nothing written); `HYPE_REFERENCE = /^pit_hy_[0-9a-f]{32}$/` and a new branch in `handlePaystackWebhook` before the `CARD_REFERENCE` branch (the card pattern doesn't match `pit_hy_`, but keep the order explicit); `WebhookDeps` gains `confirmHype`. Receipt: `sendHypeReceipt(hypeId)` sends once, guarded by `update hypes set receipt_sent_at = now() where id = $1 and receipt_sent_at is null returning …` through a service-role function `claim_hype_receipt(id)`; sent after the response with `sendEmailsAfterResponse`-style `after()`.
- Hype box (spec §6.3): presets ₦500/₦1,000/₦2,000/₦5,000/Other (whole naira); name or "Hype anonymously"; message ≤ 280 with a counter; email; live line "You pay ₦X (₦Y card processing). Hypes can't be refunded." computed with `hypeAmounts` (display only; the server recomputes); button "Send a Hype". `startHypeAction`: rate limit by IP (`hype-start`, 10 per 10 min) and by email (5 per 10 min); refuse contact details in name/message ("Messages can't include phone numbers, emails or links."); call `startHype`; `initializeTransaction({ reference, amountKobo: totalKobo, email, callbackUrl: HUB_URL + "/hype/return" })`; redirect to Paystack's URL. Return page: `confirmHype(reference)` → thank-you ("Thanks! Your Hype is on its way to <name>.") or "We're still confirming your payment. You'll get an email when it's done." for pending.
- [ ] **Step 1: Failing node tests** in `payments.test.ts`: a signed `charge.success` with a `pit_hy_` reference calls `confirmHype` and not `confirmCardPayment`; pending → 503; Paystack 404 → 200 `not_verified`; other errors → 500; a `pit_hy_` reference with the wrong length is ignored. `hype-receipt.test.ts`: the receipt text has the creator's display name, amount and total, no creator email, no fan email in the body.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** all node tests. Expected: PASS.
- [ ] **Step 5: Exercise** with Paystack test keys on your own server (`HUB_HOST=hub.localhost:3100`): send a ₦1,000 Hype with a test card; the return page thanks you; the row is `held`; replay the webhook with `scripts/sign-webhook.mjs` → duplicate, nothing new; the receipt shows in the local mail catcher once.
- [ ] **Step 6: Commit** `Let fans send a Hype`.

### Task 15: Clearing after 7 days and releasing early

**Files:**
- Create: `supabase/migrations/20261207100800_hype_clearing.sql`, `supabase/tests/hype_clearing.test.sql`
- Modify: `src/lib/money-checks.ts` (+ test), `src/app/api/cron/money-checks/route.ts`, `src/lib/db/hypes.ts`

**Interfaces:**
- Produces (SQL):
  - `clear_due_hypes(person uuid default null) returns int` — service role; for each `held` Hype with `clears_at <= now()` and `disputed_at is null` (optionally only that creator's), locked in creator-then-hype order, one subtransaction each: if the creator has debt, post `hype_cleared` with `creator_wallet_held +N`, `creator_debt −least(N, debt)`, `creator_wallet −(N − least(N, debt))` (lines with zero amounts omitted); else `creator_wallet_held +N`, `creator_wallet −N`; set `cleared`.
  - `release_held_hypes_early() returns jsonb` — authenticated creator; refuses `early_release_blocked` (admin block), `debt_outstanding`, `nothing_held`; locks the creator, then all their `held`, undisputed Hypes; `H = sum(N)`, `E = round(H × early_release_bps / 10000)` using the **current** `fee_config` (the fee is charged now, not when the Hypes were paid), whose id goes in the group's `config`; posts one `hype_released_early` group (`creator_wallet_held +H`, `creator_wallet −(H − E)`, `platform_revenue −E`); sets each to `released_early`; returns `{heldKobo: H, feeKobo: E, releasedKobo: H − E}`. Disputed held Hypes stay held.
  - `early_release_preview() returns jsonb` — same numbers without writing.
  - `request_payout()` recreated with two added steps at the top, after the existing role and identity checks and the creator lock: `perform public.clear_due_hypes(me)`; `if public.wallet_balance(me,'creator_debt') > 0 then raise exception 'debt_outstanding'`. Everything else byte-for-byte as in `20261123100100_identity_gates.sql`.
- Produces (TS): `MoneyCheckDeps` gains `clearDueHypes: () => Promise<number>` and `abandonStaleHypes: () => Promise<number>`; `MoneyChecksResult` gains `hypesCleared`, `hypesAbandoned`, run before the reconciliation; a failure there is logged and makes the response 500 but doesn't stop the reconciliation.
- [ ] **Step 1: Failing pgTAP** `hype_clearing.test.sql`: a Hype at 6 days 23 h isn't cleared, at 7 days is (balances move, group balanced); a disputed one isn't; running twice clears nothing more; with debt 30,000 and N 95,000 → debt 0, wallet +65,000; with debt 200,000 → debt 105,000, wallet unchanged; early release of 2 held Hypes (95,000 + 47,500) → fee 4,275, wallet +138,225, both `released_early`; refused when blocked, with debt, or nothing held; `request_payout` clears due Hypes first, then succeeds; refused with `debt_outstanding`.
- [ ] **Step 2: Failing node test** in `money-checks.test.ts`: the new deps are called before `recordReconciliation`; a throwing `clearDueHypes` still records the reconciliation and marks the result failed.
- [ ] **Step 3: Run.** Expected: FAIL. **Step 4: Implement.** **Step 5: Run** these plus `payouts.test.sql`, `identity_gates.test.sql`, `identity_switch.test.sql`. Expected: PASS.
- [ ] **Step 6: Commit** `Clear Hypes after the hold and allow early release for 3%`.

### Task 16: Chargebacks and creator debt

**Files:**
- Create: `supabase/migrations/20261207100900_hype_disputes.sql`, `supabase/tests/hype_disputes.test.sql`
- Modify: `src/lib/payments.ts` (+ test), `src/lib/paystack.ts` (only if a dispute fetch is needed), `src/lib/db/hypes.ts`, `docs/TODO.md`

**Interfaces:**
- Produces (SQL):
  - `mark_hype_disputed(reference text, event_key text) returns text` and `clear_hype_dispute(reference text, event_key text) returns text` — service role, idempotent by event key; set/clear `disputed_at`.
  - `reverse_hype(reference text, event_key text, refunded_kobo bigint, chargeback_fee_kobo bigint) returns jsonb` — service role; idempotent (event key; a `reversed` Hype → `'duplicate'`); locks creator then hype; takes `N` back: from `creator_wallet_held` if still `held`, else from `creator_wallet` up to its balance, rest to `creator_debt` (positive); reverses `F + S` against `platform_revenue`; books `chargeback_fee_kobo` to `paystack_fees` against `paystack`; cash out of `paystack` = `refunded_kobo` (normally `G`); one `hype_reversed` group, balanced (any difference between `refunded_kobo` and `G` goes to `platform_revenue` with the reason "Paystack refunded a different amount"); sets `reversed`, `reversed_at`; returns `{takenFromHeld, takenFromWallet, addedToDebt}`.
  - `pay_creator_debt() returns jsonb` — authenticated creator; moves `least(wallet, debt)` from `creator_wallet` to `creator_debt` in one `hype_debt_paid` group; refuses `no_debt`, `nothing_to_pay`.
- Produces (TS): `handlePaystackWebhook` handles `charge.dispute.create` → `markHypeDisputed`, `charge.dispute.resolve` → if Paystack's resolution says the merchant lost (verify the field name in test mode; see below) `reverseHype`, else `clearHypeDispute`; only for `pit_hy_` references (hire chargebacks stay out of scope); same signature and retry rules.
- [ ] **Step 0: Check Paystack's dispute events in test mode first** (Paystack dashboard → test a dispute, or Paystack's docs for `charge.dispute.*`): the event names, where the transaction reference is (`data.transaction.reference`?), the resolution field and values, and whether refunded amount and fee are in the payload. Write what you found at the top of `src/lib/payments.ts`'s dispute section and in `docs/TODO.md`. **If it can't be confirmed, build the SQL and pgTAP in this task, put the webhook branch behind the parsed fields you observed, and leave a `docs/TODO.md` item with owner "Claude/owner" to confirm in test mode before live.**
- [ ] **Step 1: Failing pgTAP** `hype_disputes.test.sql`: reverse a `held` Hype → held back to 0, no debt; reverse a `cleared` Hype with wallet 50,000 and N 95,000 → wallet 0, debt 45,000, `paystack_fees` +fee, group balanced, no wallet below zero; the same event key twice → one group; `pay_creator_debt` with wallet 20,000, debt 45,000 → debt 25,000; disputed Hype isn't cleared by `clear_due_hypes` until `clear_hype_dispute`; settling a hire (call `settle_engagement_internal` as the test owner) for a creator with debt credits the full net to `creator_wallet` and leaves `creator_debt` unchanged (Review Focus 5).
- [ ] **Step 2: Failing node tests** for the two dispute events routing correctly and ignoring non-Hype references.
- [ ] **Step 3: Run.** Expected: FAIL. **Step 4: Implement.** **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Commit** `Handle Hype chargebacks with creator debt`.

### Task 17: Notifications and email for Hypes

**Files:**
- Create: `supabase/migrations/20261207101000_hype_notification_kinds.sql` (enum values only; separate file because `alter type … add value` can't be used in the same transaction), `supabase/migrations/20261207101100_hype_notifications.sql`, `supabase/tests/hype_notifications.test.sql`
- Modify: `src/lib/notifications.ts` (`describeNotification`), `src/lib/notification-email.ts` (`EMAIL_POLICY`, `DEFAULT_EMAIL_PREFERENCES`, `EmailPreferences`), `src/lib/notification-email-copy.ts` (`describeEmail`), their tests, `src/app/(portal)/account/email-preferences-form.tsx` (+ action), `claim_due_emails()` (recreate to read the new preference)

**Interfaces:**
- Produces: kinds `hype_received` (facts: `hypeId, supporterName|null, amountKobo, netKobo, clearsAt, message|null`), `hype_reversed` (facts: `hypeId, takenKobo, debtKobo`), `hype_debt_cleared` (facts: none); `notification_preferences.email_hypes boolean not null default true`; `EMAIL_POLICY.hype_received = "hypes"`, `hype_reversed = "always"`, `hype_debt_cleared = "always"`. `hype_received` is sent from `record_hype_payment` when it returns `'held'`; `hype_reversed` from `reverse_hype`; `hype_debt_cleared` when a clearing or `pay_creator_debt` brings debt to zero. Links: `/hypes` (Task 18) and `/wallet`.
- Words (bell and email, CLAUDE.md tone, upbeat on good news, plain on bad): received "Ada sent you a ₦1,000 Hype" / anonymous "Someone sent you a ₦1,000 Hype", with "₦950 is yours after our 5%. You can withdraw it from 9 Dec."; reversed "A ₦1,000 Hype was reversed by the fan's bank" with what was taken and "You owe ₦X. Withdrawals are paused until it's cleared."; cleared "You're all clear. Withdrawals are open again."
- [ ] **Step 1: Failing tests:** pgTAP: one `hype_received` per held Hype (none on duplicate), facts never include the fan's email; preference default true; `claim_due_emails` skips `hype_received` for someone with `email_hypes = false` but not `hype_reversed`. Node: the existing "every emailed kind has a case in both files" test covers the new kinds (it fails until the cases exist); copy for anonymous vs named.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** these and `notifications.test.sql`, `email_queue.test.sql`, `message_email_defaults.test.sql`. Expected: PASS.
- [ ] **Step 5: Commit** `Tell creators about Hypes`.

### Task 18: The creator's Hypes page, wallet changes and supporters

**Files:**
- Create: `src/app/(portal)/(influencer)/hypes/page.tsx`, `.../hypes/loading.tsx`, `.../hypes/actions.ts`
- Modify: `src/app/(portal)/(influencer)/wallet/page.tsx`, `.../wallet/actions.ts`, `.../wallet/payout-form.tsx`, `src/lib/ledger-words.ts` (+ test), `src/lib/db/hypes.ts`, `src/lib/db/money.ts` (`getCreatorWalletSummary` adds held and debt), `supabase/migrations/20261207101200_hype_supporters.sql` (+ tests in `hypes.test.sql`), `src/components/hub/hub-page.tsx` (supporters section), `src/proxy.ts` (`/hypes`), `src/components/shells/portal-nav.tsx` ("Hypes")

**Interfaces:**
- Produces (SQL): `hub_supporters(h text) returns table(supporter_name text, message text, paid_at timestamptz)` (anon; visible hub with `supporters` in its sections; latest 20 non-anonymous `held|cleared|released_early` Hypes not `hidden_from_supporters`; no amounts); `set_hype_hidden(hype uuid, hidden boolean)` (owner creator); `creator_wallet_summary` extended (recreate) with `held_kobo`, `debt_kobo`, `next_clear_at`.
- Produces (TS): `listMyHypes(page: number): Promise<{ rows: MyHype[]; totals: { count; amountKobo; netKobo } }>`; `releaseHeldHypesEarly()`, `getEarlyReleasePreview()`, `payCreatorDebt()` in `src/lib/db/hypes.ts`; `ledger-words.ts` cases for the five Hype event types from the creator's side ("Hype from Ada", "Hype now available", "Released early (3% fee ₦X)", "Hype reversed by the fan's bank", "Paid towards what you owe").
- Wallet page: **Available**, **On hold** (each Hype's release date, nearest first), **You owe** (only when > 0) with "Clear it from my balance" (confirm dialog with the amounts); "₦H is on hold. Release it now for ₦E" with a confirm step showing H, E and H − E; the payout form explains `debt_outstanding` ("You owe ₦X from a reversed Hype. Clear it first."). Hypes page: rows (name or "Someone", message, amount, yours after 5%, status in words, available date), totals, a "Hide from supporters" switch per row.
- [ ] **Step 1: Failing tests:** pgTAP: `hub_supporters` omits anonymous, hidden, reversed and `needs_review` Hypes and returns no amounts; `set_hype_hidden` only for the owner; `creator_wallet_summary` parts add up to `wallet_balance` plus held (extend `wallet_summary.test.sql`). Node: `ledger-words` for each new event type.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Exercise** as the local creator after Task 14's test Hype: the wallet shows it on hold; early release shows the right fee and moves it; the Hypes page lists it; hide it from supporters and see the hub update; at 390px.
- [ ] **Step 6: Commit** `Show creators their Hypes, holds and anything owed`.

### Task 19: The admin fan-payments view

**Files:**
- Create: `src/app/(portal)/(admin)/admin/money/hypes/page.tsx`, `.../hypes/loading.tsx`, `.../hypes/[id]/page.tsx`, `.../hypes/export/route.ts`, `.../hypes/actions.ts`, `supabase/migrations/20261207101300_admin_hypes.sql`, `supabase/tests/admin_hypes.test.sql`
- Modify: `src/app/(portal)/(admin)/admin/money/page.tsx` (a **Fan payments** heading linking to Hypes), `src/app/(portal)/(admin)/admin/money/ledger/page.tsx` and its export (filter by the Hype event types; CSV carries `hype_id`), `src/lib/db/hypes.ts`

**Interfaces:**
- Produces (SQL, each refuses non-admins inside): `admin_hype_totals(from_at timestamptz, to_at timestamptz) returns jsonb` (`collectedKobo` = Σ G of Hypes paid in range, `paystackChargesKobo` from their `paystack_fee` groups, `revenueKobo` = Σ (F+S) + early-release fees − reversals in range, `creatorCreditsKobo` = Σ N, and now-balances `heldKobo`, `releasedEarlyCount`, `reversedCount`, `debtOutstandingKobo`, `needsReviewCount`, `disputedCount`); `admin_list_hypes(status hype_status, creator uuid, from_at, to_at, reference text, page int) returns jsonb` (rows with reference, creator display name and handle, amounts, status, paid_at, clears_at, disputed flag; 50 per page); `admin_hype_trail(hype uuid) returns jsonb` (the Hype plus every ledger group with its lines; `adds_up` boolean); `admin_creator_debts() returns table(...)`; `admin_set_early_release_block(creator uuid, blocked boolean, reason text)`. Admins may see the fan's email on the trail page (for chargeback evidence); never on lists or CSV.
- Page: period picker (default this month, Lagos), totals tiles, filters, table, paging, CSV link (same approach as `admin/money/ledger/export`), creators with debt (with the early-release switch and a required reason), `needs_review` and disputed callouts. Per-Hype page mirrors `/admin/money/engagements/[id]`.
- [ ] **Step 1: Failing pgTAP** `admin_hypes.test.sql`: non-admins refused on every function; totals for a seeded set (two held, one cleared, one early-released, one reversed into debt) match hand-computed kobo; the trail of each `adds_up`; list rows have no email.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Exercise** as the local admin: totals match the test Hypes; CSV opens; block early release for the test creator and see the creator's wallet refuse it.
- [ ] **Step 6: Commit** `Give admins a fan payments view for Hypes`.

### Task 20: Race tests

**Files:**
- Modify: `scripts/money-race.mjs`

**Interfaces:**
- Consumes: Tasks 13–16 functions. Scenario numbers continue after the last existing one (read the file; at the time of writing 30).
- [ ] **Step 1: Add scenarios**, each from separate psql sessions like the existing ones, each asserting the ledger afterwards: (a) `record_hype_payment` twice at once with the same event key → one `hype_received` group; (b) with two different event keys for one reference → one group; (c) `clear_due_hypes()` against `request_payout()` for the same creator → each Hype cleared once, payout within balance; (d) `release_held_hypes_early()` against `clear_due_hypes()` → each Hype ends `cleared` or `released_early`, never both, fee charged only on released ones; (e) `reverse_hype()` against `clear_due_hypes()` → balances consistent, no negative wallet; (f) `pay_creator_debt()` against `clear_due_hypes()` with debt → debt never below zero, never paid twice.
- [ ] **Step 2: Run** `node scripts/money-race.mjs` against the throwaway instance. Expected: every scenario PASS, including the existing ones.
- [ ] **Step 3: Commit** `Race-test the Hype money functions`.

### Task 21: Docs and the whole-branch check

**Files:**
- Modify: `CLAUDE.md` (§4 layout: `src/app/hub/`, `src/components/hub/`, `src/lib/hub*.ts`, `src/lib/handles.ts`; §5 a "Creator Hub and Hype" entry pointing to the spec; §6 a "6.7 Hype" subsection with the decided numbers, accounts, events, hold, early release, debt; §6.6's reconciliation formula and tests list; §8 the new kinds and the `hypes` switch; §12 the owner decisions of 2026-12-02), `docs/TODO.md` (Paystack dispute check if still open; confirm with Paystack that tips fit the merchant category under the escrow/compliance item; Vercel/DNS setup for pitchype.me; the 8 accent hexes reviewed by the owner), `docs/DESIGN_SYSTEM.md` (done in Task 7; check it matches what shipped)
- [ ] **Step 1: Update the docs.**
- [ ] **Step 2: Run everything:** `npm run lint`, `npm run typecheck`, `PATH=/opt/homebrew/bin:$PATH npm test`, all pgTAP (`supabase test db` on the throwaway instance; note `clicks.test.sql` 35–36 can fail around midnight Lagos on main too), `node scripts/money-race.mjs`, and migrations replayed from scratch on the throwaway instance. A production build in a scratchpad `git worktree` with local-only env per the local notes (`HUB_HOST` set). Expected: all pass; list any failure with its output.
- [ ] **Step 3: Walk the whole flow once** on your own server: sign up a creator with a handle → onboarding → My page → publish → open `hub.localhost:3100/<handle>` → send a test-card Hype → creator wallet shows it on hold → release early → request a payout → admin sees it under Fan payments and approves the payout (test mode). Then delete the test users and their photos.
- [ ] **Step 4: Commit** `Document the Creator Hub and Hype`.
