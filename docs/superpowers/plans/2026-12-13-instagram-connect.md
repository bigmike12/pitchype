# Instagram Connect Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A creator connects an Instagram professional account (Instagram Login, read-only) so Pitchype can verify the handle by connecting, read the follower count and the views of recent Reels, and read the figures of the Instagram links they submit on a hire.

**Architecture:** Instagram is the third platform on the pattern TikTok and YouTube already use: one boundary file (`src/lib/instagram.ts`), one connect module and two thin routes, the same sealed-token table and token layer, the same generic figures and `verify_by_connection()`. The one structural difference is that Instagram has no refresh token: the long-lived token is refreshed with itself, so the token layer needs a per-platform refresh lead time.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Supabase Postgres (pgTAP), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-13-instagram-connect-design.md` (approved). Pattern references: `docs/superpowers/specs/2026-12-12-youtube-connect-design.md` and the YouTube code listed per task.

## Global Constraints

- Instagram API **with Instagram Login** only (host `graph.instagram.com`); no Facebook Login, no Facebook Page. Scopes, exactly: `instagram_business_basic` and `instagram_business_manage_insights`. Read-only: nothing posts, edits or messages.
- Professional accounts only (Business or Creator). A personal account is refused with `account_type_unsupported`, and nothing is stored.
- Handle match: the account's `username` must equal the profile's Instagram handle, case and a leading `@` ignored. The username is accepted only when it matches `/^[A-Za-z0-9._]{1,30}$/` (ASCII guard, as for TikTok and YouTube); otherwise treated as no username (`account_mismatch`).
- Tokens: sealed AES-256-GCM in `social_connections` (`SOCIAL_TOKEN_KEY`), never logged, never in an error message. Every error message is fixed text.
- Hidden or unavailable counts are stored as `null`, never `0`. A found post row needs `views`; `likes`, `comments`, `shares` are optional. A Reel with no `views` is left out of the audience read, never counted as zero.
- Audience read counts **Reels only**: from the newest 25 media published in the last 90 days, the 10 newest Reels (`media_product_type = 'REELS'`). Fewer than 5 never replaces a `low_views` flag (the existing `too_few_to_clear` rule). A creator who hides nothing and has under 5 Reels simply gets `not_enough_posts`.
- `impressions` is deprecated by Meta for media after 2 July 2024: never request it.
- Ownership: a post counts only if the media list the creator's own token returns contains it. Another account's media is unmatched, never a miss. A media the token no longer returns is a miss.
- Nothing here touches money, a hire's status or a review clock.
- Names for a platform's words come from `PLATFORM_RULES[platform].label` (`src/lib/creator-profile.ts`); add no new copy map.
- Migrations are new files only; never edit an applied one. Run pgTAP on the throwaway database with `/private/tmp/claude-502/s/788560504238/scratchpad/pgtap.sh <test file>` (never `supabase db reset` the dev database). Unit tests: `npm test`. Types: `npx tsc --noEmit`.
- Subagents do not open a browser or mint sessions; visual checks and everything that needs a real Instagram account or Meta app are the owner's and are listed in `docs/TODO.md` §18.

## Review Focus

- Instagram has **no refresh token**: a long-lived token must be refreshed with itself before it expires, and an expired one can't be refreshed. Pinned in Task 3 (lead time, expired token marks `needs_reconnect`, outage marks nothing).
- A **personal account** signing in must store nothing and say so in plain words. Pinned in Task 4.
- A username with a **non-ASCII look-alike** (for example a Kelvin sign) must not match an ASCII handle. Pinned in Task 2 and Task 4.
- A **media item the creator deleted or made private** must stop counting; **another account's** media must never count or be a miss. Pinned in Task 6.
- A **Reel with no `views`** (the metric is marked "in development") must be left out, and a whole read where `views` is unavailable must write nothing and say "unavailable". Pinned in Task 2 and Task 5.

---

### Task 1: The database

**Files:**
- Create: `supabase/migrations/20261213200000_instagram_connect.sql`
- Create: `supabase/tests/instagram_connect.test.sql`
- Modify: `src/types/database.ts` only if a signature changes (it should not)

**Interfaces:**
- Produces: `social_connections.platform`, `post_metric_snapshots.platform` and any other platform check created in `20261211100000`/`20261212100000` accept `'instagram'`. No function signature changes: `save_social_connection(...)`, `verify_by_connection(...)`, `record_post_snapshots(...)`, `record_connected_audience_check(...)` already take the platform as an argument.

- [ ] **Step 1: Find every platform check and platform-specific branch.** Run `grep -n "tiktok\|youtube" supabase/migrations/20261211*.sql supabase/migrations/20261212*.sql`; list each check constraint or `case`/`if` that names a platform. Widen each check to include `'instagram'`; do not edit the old migrations, drop and re-add the constraint in the new one. `public.social_platform` already has `'instagram'`.
- [ ] **Step 2: Write the failing pgTAP test** `supabase/tests/instagram_connect.test.sql`, in the style of `supabase/tests/connected_audience_checks.test.sql` and the YouTube verify-by-connection test: (a) the service role saves an Instagram connection through `save_social_connection` for a creator whose profile handle matches, and the handle becomes verified with `source = 'connected'`; (b) a mismatched handle refuses; (c) a second creator connecting the same Instagram account is refused (one creator per account); (d) `record_post_snapshots` accepts an Instagram found row with only `views` and null likes/comments/shares, and a miss row (`found = false`, no counts); (e) the same media id on `youtube` and `instagram` is two posts in `hire_post_figures`; (f) an unknown platform value is still refused. Run `pgtap.sh instagram_connect.test.sql`; expected FAIL (check constraints).
- [ ] **Step 3: Write the migration.** Header comment states the invariants (one account per creator and platform; a found row needs views; no money effect). Widen the checks only.
- [ ] **Step 4: Run the new test and the neighbours** (`connected_audience_checks`, `verify_by_connection`/`social_figures` tests, `hire_post_figures`): expected PASS.
- [ ] **Step 5: Commit** — `git commit -m "Allow Instagram connections and figures in the database"` (end with the attribution line the controller gives).

### Task 2: The Instagram boundary

**Files:**
- Create: `src/lib/instagram.ts`
- Create: `src/lib/instagram.test.ts`

**Interfaces:**
- Consumes: `ProviderTokens` from `src/lib/social-rows.ts`.
- Produces (exact):
  - `INSTAGRAM_SCOPES: readonly ["instagram_business_basic", "instagram_business_manage_insights"]`
  - `class InstagramError extends Error` with `code: InstagramErrorCode`; `type InstagramErrorCode = "refused" | "quota" | "rate_limited" | "unavailable" | "unsupported_account" | "unknown"` (mirror `YoutubeErrorCode`'s shape and meaning: `refused` is a revoked, expired or invalid token only)
  - `authorizeUrl(input: { clientId: string; redirectUri: string; state: string }): string`
  - `exchangeCode(input: { clientId: string; clientSecret: string; redirectUri: string; code: string }): Promise<ProviderTokens>` (short-lived exchange, then long-lived exchange; both inside, one `ProviderTokens` out, with `refreshToken` equal to the long-lived token and `accessExpiresAt === refreshExpiresAt`)
  - `refreshLongLived(token: string): Promise<ProviderTokens>` (same shape; the new token is both access and refresh token)
  - `revokeAccess(token: string): Promise<void>` (best effort; if Instagram has no revoke endpoint, a documented no-op that the disconnect action still follows with deleting the stored tokens)
  - `type InstagramAccount = { id: string; username: string | null; accountType: string; followers: number | null }`
  - `fetchAccount(accessToken: string): Promise<InstagramAccount>` — `username` is `null` unless it matches `/^[A-Za-z0-9._]{1,30}$/`
  - `type InstagramMedia = { id: string; permalink: string; shortcode: string | null; isReel: boolean; publishedAt: Date }`
  - `listMedia(accessToken: string, options: { limit: number }): Promise<InstagramMedia[]>` (newest first)
  - `type InstagramInsights = { views: number | null; likes: number | null; comments: number | null; shares: number | null }`
  - `fetchInsights(accessToken: string, mediaIds: string[]): Promise<Map<string, InstagramInsights | null>>` (a media with no insights available maps to `null`; an unavailable metric is `null`, never `0`)
  - `instagramShortcode(permalink: string): string | null` (from `instagram.com/reel/<code>/`, `/p/<code>/`, `/tv/<code>/`)

- [ ] **Step 1: Read Meta's current Instagram Login docs and record what you confirm.** Use the Instagram Platform pages on developers.facebook.com (Instagram API with Instagram Login: get started, access tokens, `/me`, `/me/media`, media insights). Write the confirmed facts in the file header, as `youtube.ts` does (host, authorize URL, token exchange, long-lived exchange, refresh call and its rule that the token must be at least 24 hours old and unexpired, fields, metric names, error shapes), and list anything you could not confirm under "Not confirmed" in the same header. Do not guess an endpoint: if a call can't be confirmed, build the function to the documented shape you can confirm and make a failure fail safe (`unavailable`/`unsupported_account`, nothing written). Facts already confirmed: host `graph.instagram.com`; scopes `instagram_business_basic`, `instagram_business_manage_insights`; Reels metrics include `views` ("in development"), `reach`, `likes`, `comments`, `shares`, `saved`, `reposts`, `total_interactions`; `impressions` deprecated; `followers_count` is a field on the user node; short-lived token about 1 hour, long-lived about 60 days.
- [ ] **Step 2: Write the failing tests** in `src/lib/instagram.test.ts` with `fetch` faked, in the style of `src/lib/youtube.test.ts` (read it first): authorize URL has client id, redirect, state, the two scopes and no PKCE unless the docs say otherwise; exchange makes the short then long call and returns one `ProviderTokens` with equal access/refresh tokens; `refreshLongLived` sends the token and returns the new expiry; an invalid-token answer is `refused`, a 5xx or timeout `unavailable`, a rate-limit `rate_limited`; `fetchAccount` returns `username: null` for a Kelvin-sign username (`"Kelly"` with U+212A), for `"ada cooks"` and for a 31-character name, and keeps `"ada.lagos"`; an account type other than BUSINESS or MEDIA_CREATOR is returned as-is in `accountType` (the connect module refuses it); `listMedia` marks `isReel` only for `media_product_type = "REELS"` and extracts the shortcode; `fetchInsights` maps an absent `views` to `null` and an empty data set to `null`; `instagramShortcode` for `/reel/`, `/p/`, `/tv/`, with and without query strings, and `null` for a profile URL. Error messages never contain the token or the secret (assert on the message). Run `node --test src/lib/instagram.test.ts`: expected FAIL.
- [ ] **Step 3: Implement** with plain `fetch`, a 15 second timeout, no retries (as `youtube.ts`), no `server-only` import, fixed-text error messages.
- [ ] **Step 4: Run the tests and `npx tsc --noEmit`**: expected PASS and clean.
- [ ] **Step 5: Commit** — `git commit -m "Add the Instagram boundary"`.

### Task 3: One token layer for three platforms

**Files:**
- Modify: `src/lib/social-rows.ts` (`SocialPlatform` gains `"instagram"`)
- Modify: `src/lib/social-tokens.ts` and `src/lib/social-tokens.test.ts`
- Modify: `src/lib/social-connect.ts` and its test (`CONNECT_COOKIES`, `connectConfigured`, `connectionStatusText`)
- Modify: `.env.example`

**Interfaces:**
- Consumes: `refreshLongLived` (Task 2).
- Produces: `SocialPlatform = "tiktok" | "youtube" | "instagram"`; `providerRefresh.instagram` calling `refreshLongLived(connection.refreshToken)`; a per-platform refresh lead time constant in `social-tokens.ts` (`REFRESH_LEAD_MS`: 5 minutes for tiktok and youtube, **7 days for instagram**); `CONNECT_COOKIES.instagram = "pit_instagram_connect"`; `connectConfigured(env, "instagram")` true only when `INSTAGRAM_CLIENT_ID`, `INSTAGRAM_CLIENT_SECRET` and `SOCIAL_TOKEN_KEY` are all set.

- [ ] **Step 1: Write the failing tests** (mirror the existing YouTube cases in `social-tokens.test.ts`): an Instagram token with 6 days left is refreshed and the stored tokens are replaced; with 8 days left it is not; a refused refresh (`refused`) of the stored token marks `needs_reconnect` with `last_error = 'refresh_refused'`; an already-expired token is `needs_reconnect` (`refresh_expired`) without calling Instagram; `unavailable`/`rate_limited` marks nothing; TikTok and YouTube lead times are unchanged (a test each at 4 and 6 minutes); `connectConfigured` per platform with each variable missing in turn; `connectionStatusText` names "Instagram". Run: expected FAIL.
- [ ] **Step 2: Implement.** Keep one `refresh` map keyed by platform; add the lead-time lookup where the code currently compares against 5 minutes. Add the Instagram variables to `.env.example` with comments (names only).
- [ ] **Step 3: Run the tests and `npx tsc --noEmit`** (the exhaustive `Record<SocialPlatform, …>` types will point at every other file that needs an Instagram entry; list them in the report, and add only the minimal entries needed to compile: the words and UI come in later tasks).
- [ ] **Step 4: Commit** — `git commit -m "Refresh Instagram's long-lived token in the shared token layer"`.

### Task 4: Connect routes

**Files:**
- Create: `src/lib/connect-instagram.ts`, `src/lib/connect-instagram.test.ts`
- Create: `src/app/api/connect/instagram/start/route.ts`, `src/app/api/connect/instagram/callback/route.ts`

**Interfaces:**
- Consumes: `authorizeUrl`, `exchangeCode`, `fetchAccount` (Task 2); `CONNECT_COOKIES`, `connectCookieOptions`, `connectResultUrl`, `ConnectFailure` (Task 3). Mirror `src/lib/connect-youtube.ts` (`startConnectYoutube`, `finishConnectYoutube` and their `Deps` types) and its routes line by line, except as below.
- Produces: `startConnectInstagram(deps)`, `finishConnectInstagram(deps)` with the same shapes as the YouTube pair; `ConnectFailure` gains `"account_type_unsupported"`; the callback redirects to `connectResultUrl("instagram", …)`.

- [ ] **Step 1: Write the failing tests** (fake deps, as `connect-youtube.test.ts`): a Business account with a matching username saves the connection (platform `instagram`, `externalId` = the account id, followers from `followers_count`) and verifies; a Creator account the same; a personal account (any other `accountType`) returns `account_type_unsupported` and calls `saveSocialConnection` zero times; a Kelvin-sign username (`fetchAccount` returns `username: null`) is `account_mismatch`; a different username is `account_mismatch`; a missing or mismatched `state` is refused before any exchange; a `followers` of `null` saves the connection but verifies nothing (`no_follower_count`, as YouTube's hidden subscribers); an exchange that fails with `refused` is `exchange_refused` and with `unavailable` is `unavailable`; the cookie is cleared before anything can fail. Run: expected FAIL.
- [ ] **Step 2: Implement** by following `connect-youtube.ts`. No PKCE verifier unless Task 2's header says Instagram requires one. Same 10-minute cookie, same `httpOnly`, `Lax`, path-scoped options through `connectCookieOptions("instagram", …)`. A missing Instagram handle on the profile ends the start with the same failure the other platforms use.
- [ ] **Step 3: Run the tests and `npx tsc --noEmit`**: expected PASS and clean.
- [ ] **Step 4: Commit** — `git commit -m "Add the Instagram sign-in routes"`.

### Task 5: Audience reads and the profile actions

**Files:**
- Modify: `src/lib/social-reads.ts` and `src/lib/social-reads.test.ts` (add `readInstagramAudience`; extend `readAudienceQuietly` and the dispatch by platform)
- Modify: `src/lib/social-actions.ts` (`disconnectSocial` and update-figures for Instagram, if platform-switched)
- Modify: `src/app/(portal)/(influencer)/profile/actions.ts` (platform allow-list gains `"instagram"`; the rate limiter stays shared)
- Modify: `src/lib/audience.ts` only if the Instagram format words are missing (the audience check already names Reels)

**Interfaces:**
- Consumes: `fetchAccount`, `listMedia`, `fetchInsights` (Task 2); `connectedAccessToken(userId, "instagram", …)` (Task 3); the existing `record_connected_audience_check` through `src/lib/db/audience.ts`.
- Produces: `readInstagramAudience(userId: string, deps?): Promise<AudienceReadResult>` with the same result type the YouTube and TikTok reads return.

- [ ] **Step 1: Write the failing tests** (mirror the YouTube cases in `social-reads.test.ts`): a read with 12 Reels in 90 days records followers and the 10 newest Reels' views; a media list with feed posts and Reels records Reels only; a Reel older than 90 days is left out; a Reel whose `views` is `null` is left out (fewer than 5 remaining still writes the check but `too_few_to_clear` protects a flag); every `views` unavailable (all `null`) writes nothing and returns `unavailable`; a `refused` token maps to `needs_reconnect`; `rate_limited` and `unavailable` write nothing and mark nothing; `followers = null` writes nothing (`no_follower_count`); an account whose username no longer matches the profile handle writes nothing (`not_verified`). Run: expected FAIL.
- [ ] **Step 2: Implement** `readInstagramAudience` over `listMedia(token, { limit: 25 })` then `fetchInsights` for the Reels in the window only (one batch). Same once-a-day counting rule and recheck behaviour as the others.
- [ ] **Step 3: Run the tests and `npx tsc --noEmit`**: expected PASS and clean.
- [ ] **Step 4: Commit** — `git commit -m "Read an Instagram audience from the connected account"`.

### Task 6: Post figures for submitted Instagram links

**Files:**
- Modify: `src/lib/social-links.ts` (+ test): `isInstagramLink(url: string): boolean`, `instagramShortcode(url: string): string | null` reuses Task 2's helper, no second parser
- Modify: `src/lib/social-posts.ts` (+ test): `matchInstagramPosts`, `readInstagramPosts`
- Modify: `src/lib/post-readings.ts` (+ test) and `src/lib/db/social-posts.ts` only where a platform switch needs the new value
- Modify: `src/app/api/cron/social-reads/route.ts` (read Instagram independently like the other two; a platform-wide stop does not stop the others)

**Interfaces:**
- Consumes: `listMedia`, `fetchInsights` (Task 2); the generic `record_post_snapshots` (Task 1).
- Produces: `matchInstagramPosts(links: string[], media: InstagramMedia[]): { found: …; missed: …; unmatched: … }` in the same shape `matchYoutubePosts` returns (read it and copy its result type).

- [ ] **Step 1: Write the failing tests** (mirror `matchYoutubePosts`): `/reel/<code>/` and `/p/<code>/` links to the same shortcode are one post; a link whose shortcode is in the creator's media is `found` with its figures (likes, comments, shares null when absent, views required); a link whose shortcode is not in the creator's media list is `unmatched`, never a `missed` row (another account's media, or a post too old for the window); a link the creator previously had a found row for, whose media is no longer returned and the list was read completely, is a miss; a read that failed (any `InstagramError`) returns no list and never records a miss; the cron reads Instagram for hires whose creator is connected on it and a spent rate limit stops only Instagram for that run. Run: expected FAIL.
- [ ] **Step 2: Implement.** Reading the creator's own media list is the ownership proof (as YouTube's channel check). `listMedia` is called with a `limit` large enough for the hire's link window (read how YouTube bounds `listUploads` and copy the bound; state it in a comment). Insights are fetched only for the matched media.
- [ ] **Step 3: Run the tests and `npx tsc --noEmit`**: expected PASS and clean.
- [ ] **Step 4: Commit** — `git commit -m "Read figures for the Instagram links a creator submits"`.

### Task 7: Results and notices

**Files:**
- Modify: `src/lib/campaign-results.ts` (+ test), `src/components/campaigns/campaign-results.tsx`: Instagram joins the per-platform "every link read" rule (`allRead`); platform names from `PLATFORM_RULES`
- Modify: `src/lib/notifications.ts` (+ test) and `src/lib/notification-email-copy.ts`: `connectedPlatformLabel()` handles `instagram` for `social_needs_reconnect`
- Modify: `src/lib/post-readings.ts` consumers on the creator's job page (`src/app/(portal)/(influencer)/jobs/[id]/page.tsx`) only if a platform switch needs it

**Interfaces:**
- Consumes: the platform-tagged readings produced in Task 6.

- [ ] **Step 1: Write the failing tests:** a hire with two Instagram links, one read and one not, keeps the self-reported figure and is `self-reported`; both read replaces it and is `connected`; Instagram `shares` that is null on a read post makes that count "Not shared" and the total "at least"; a mixed TikTok and Instagram row follows the same per-count rule as TikTok and YouTube; the `social_needs_reconnect` words name Instagram. Run: expected FAIL.
- [ ] **Step 2: Implement** the minimum (no new copy maps).
- [ ] **Step 3: Run the tests and `npx tsc --noEmit`**: expected PASS and clean.
- [ ] **Step 4: Commit** — `git commit -m "Show Instagram figures in campaign results"`.

### Task 8: The profile card

**Files:**
- Modify: `src/app/(portal)/(influencer)/profile/page.tsx`, `src/app/(portal)/(influencer)/profile/social-connection.tsx`, `src/lib/social-card.ts` (+ test)

**Interfaces:**
- Consumes: `SocialCardView`, `SocialNotice` (existing); the Instagram routes (Task 4) and actions (Task 5).
- Produces: an Instagram card on the Platforms tab shown only where `connectConfigured(env, "instagram")`, for a creator who has an Instagram handle, with the same states as the other two (not connected, connected, needs reconnect, unverified handle) and the notices for `account_type_unsupported` ("Instagram needs a professional account. Switch in Instagram settings, then try again.") and the other failures.

- [ ] **Step 1: Write the failing tests** in `src/lib/social-card.test.ts` for the view model: each state and notice for `instagram`, the unsupported-account notice exact string, and that a TikTok-only creator's card list is unchanged.
- [ ] **Step 2: Implement** through the existing `SocialConnection` component (it is already platform-generic; the sr-only platform name keeps repeated buttons distinguishable). Do not open a browser; list the visual checks (three stacked cards at 390px in every state) in the report as the owner's.
- [ ] **Step 3: Run `npm test`, `npx tsc --noEmit`, eslint on changed files**: expected clean.
- [ ] **Step 4: Commit** — `git commit -m "Offer Instagram connect on the profile"`.

### Task 9: Docs

**Files:**
- Modify: `CLAUDE.md` (the "Connected accounts" paragraph in §5 and the tech-stack row: add Instagram; keep the paragraph readable, split it if it passes about 7,000 characters; §12 decision line)
- Modify: `docs/PROVIDERS.md` (Instagram boundary, env variables, how to replace it, Meta App Review and Business Verification, token lifetime, marked "expected; to confirm" wherever Task 2 left it unconfirmed)
- Modify: `docs/TODO.md` §18 (tick Instagram connect; add each "Not confirmed" item from `src/lib/instagram.ts` as an owner check with a real professional account; the visual checks; the Meta app setup; hosted migration `20261213200000` after a dry run; the 60-day expiry means a connection never refreshed expires and needs a reconnect)
- Modify: `docs/legal/connected-accounts.md` (add Instagram where it lists TikTok and YouTube, marked to-confirm like the rest)
- Modify: `docs/superpowers/specs/2026-12-13-instagram-connect-design.md` (status: built; list any deviation)

- [ ] **Step 1: Make the edits from the code actually built** (names, thresholds, scopes, the refresh lead time of 7 days, Reels-only reads). No emoji; the doc's tone.
- [ ] **Step 2: `npx prettier --check` on the changed files** (other files may already fail; do not reformat them): changed files pass.
- [ ] **Step 3: Commit** — `git commit -m "Document Instagram connect"`.

---

## Self-review

- **Spec coverage:** Goals (professional accounts only, verify by connecting, Reels audience read, post figures, read-only scopes): Tasks 2–6. Non-goals (no stories, no Page linking, no money): no task touches them. Unknowns list: Task 2 step 1 records what is confirmed and what is not; Task 9 sends the rest to TODO §18. Tests that matter: personal account (Task 4), username mismatch (Tasks 2, 4), another account's media (Task 6), a media no longer returned (Task 6), a Reel with no views (Tasks 2, 5), a failed refresh (Task 3), null likes shows "Not shared" (Task 7).
- **Spec deviation recorded here:** the spec said "Refreshed when under 5 minutes remain"; Instagram's long-lived token can only be refreshed while unexpired and at least 24 hours old, so the lead time is 7 days for Instagram (Task 3). The spec's cookie/PKCE line says "no PKCE unless Instagram requires it", carried into Task 2 and Task 4.
- **Type consistency:** `InstagramAccount`, `InstagramMedia`, `InstagramInsights`, `InstagramError` are defined once in Task 2 and used under the same names in Tasks 3–7. `SocialPlatform` gains `"instagram"` in Task 3 before any consumer needs it.
- **Proportion:** each task names signatures and tests, and points at the YouTube file it mirrors instead of restating it.
