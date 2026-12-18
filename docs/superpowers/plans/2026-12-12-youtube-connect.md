# YouTube Connect Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A creator connects their YouTube channel; the connection verifies their YouTube handle, records connected audience checks and reads figures for the videos they submit on a hire. TikTok and YouTube share one set of figure tables, one token layer and one verification rule.

**Architecture:** Mirror TikTok. One boundary file (`src/lib/youtube.ts`) is the only code that calls Google. The database stores post figures for any platform (per-row platform, optional counts). A matching connected account verifies the handle inside `save_social_connection()`. Plain functions per platform; no interface hierarchy and no registry (CLAUDE.md §2).

**Tech Stack:** Next.js 16 route handlers and Server Actions, Supabase Postgres (`security definer`, `set search_path = ''`, pgTAP), `node --test`, plain `fetch`. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-12-youtube-connect-design.md` (decisions: `docs/ENGINEERING_ASSESSMENT.md` §9). TikTok reference code: `src/lib/tiktok.ts`, `connect-tiktok.ts`, `social-*.ts`, `post-readings.ts`, migrations `20261211100000`–`100500`.

**Branch:** `social-connect`, local only. Do not push, and do not touch the hosted database.

## Global Constraints

- Only `src/lib/youtube.ts` calls Google (CLAUDE.md §2a). Only `src/lib/db/*` queries the database. Update `docs/PROVIDERS.md` in the same change.
- Scope is exactly `https://www.googleapis.com/auth/youtube.readonly`. Authorize with PKCE S256, `access_type=offline`, `prompt=consent`. Revoke at `https://oauth2.googleapis.com/revoke`.
- Env: `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, shared `SOCIAL_TOKEN_KEY`. Offered only where all three are set. Redirect URI `<app host>/api/connect/youtube/callback`. Connect cookie `pit_youtube_connect`, path `/api/connect/youtube`, 10 minutes, httpOnly, `SameSite=Lax`.
- A video counts only if `snippet.channelId` equals the connection's `external_id`. Never trust a link alone.
- Hidden or unavailable counts are stored as null, never zero. A found row needs `views`; a miss row has no counts.
- Audience reads: up to 50 uploads, published in the last 90 days, the 10 newest long videos. Fewer than 5 is decided by the database as today.
- Quota 403 (`quotaExceeded`, `dailyLimitExceeded`) stops YouTube for the run and never marks `needs_reconnect`. Only a refused refresh (`invalid_grant`) does. Outages, 429 and unknown errors mark nothing. A failed read is never a completed read.
- No tokens, codes or Google messages in logs, errors, notifications or `last_error` (which matches `^[a-z0-9_]{1,64}$`).
- Every new function: `security definer`, `set search_path = ''`, explicit grants, pgTAP. Migration numbers `20261212100000` and `20261212100100`; never edit an applied migration.
- Nothing here touches money, escrow, wallets, a hire's status or a review clock. Connected figures show to businesses and admins only; nothing on signed-out pages.
- Words stay neutral: never "fake" or "bought". Mobile first (390px), design tokens only. No new fonts or colours.
- Tests: `node --test <file>` for one file, `npm test`, `npm run lint`, `npm run typecheck`, `npm run format:check`. pgTAP runs on a **throwaway** Supabase instance, never `supabase db reset` on the dev database (see memory `local-db-cray-drift`: copy `supabase/` to the scratchpad, `project_id = "pitchype-check"`, shift ports, Homebrew `supabase` v2.65.5, `supabase test db`, then `supabase stop --no-backup`).

## Review Focus

The inputs the spec implies that most need a pinned test, most likely first:

1. **Hidden subscriber count** → the connection is saved, the handle is **not** verified, no audience check is written, and the creator is told why (T2, T5, T6).
2. **A link to someone else's video, or a deleted or private one** → never counted; a previously read video that disappears becomes a miss, not zero (T7).
3. **Likes hidden or comments off** → null, shown as "not shared", never `0`, never added into totals as zero, and the self-reported number is kept for that count (T1, T8).
4. **Google outage, 429 or a missing `refresh_token` on refresh** → nothing is marked; only `invalid_grant` asks the creator to reconnect (T3, T4).
5. **The same video linked twice, or as `youtu.be/…` and `watch?v=…`** → one post, one reading, and a Short link works (T7). Also a video id that exists on both platforms stays two posts (T1).

Other pinned edges: a Short of exactly 180 seconds (T3); `@Handle` case and a brand account with several channels (T5); two creators connecting the same handle (T2).

---

### Task 1: Generic post figures (migration + callers)

**Files:**
- Create: `supabase/migrations/20261212100000_social_figures_generic.sql`
- Modify: `supabase/tests/post_metric_snapshots.test.sql`, `src/lib/db/social-posts.ts` (`recordPostSnapshots` rows carry `platform`), `src/types/database.ts` (regenerate with `npm run db:types`)
- Test: `supabase/tests/post_metric_snapshots.test.sql`, `src/lib/db/social-posts` callers' unit tests

**Interfaces:**
- Consumes: `post_metric_snapshots`, `record_post_snapshots(hire uuid, rows jsonb)`, `hire_post_figures(hires uuid[])` from `20261211100200`/`100500`.
- Produces: `social_connections` accepts `youtube`; `record_post_snapshots` rows are `{platform, post_id, url, found?, views?, likes?, comments?, shares?}`; `hire_post_figures` returns the latest row per `(engagement_id, platform, post_id)`, found only. TypeScript: each row passed to `recordPostSnapshots` has `platform: "tiktok" | "youtube"`; the snapshot type has `likes`, `comments`, `shares` as `number | null`.

- [ ] **Step 1: Write the failing pgTAP cases** in `post_metric_snapshots.test.sql`: a YouTube found row with `likes`, `comments`, `shares` null is accepted; a found row with null `views` is refused; a miss row carrying any count is refused; counts below zero are refused; `social_connections` accepts `youtube` and still refuses `instagram`; `record_post_snapshots` with a `youtube` row and no YouTube connection raises `no_connection`, and with a row lacking `platform` raises `platform_required`; a TikTok and a YouTube post with the same `post_id` give two rows from `hire_post_figures`; the miss rule is unchanged per platform (a miss is written only where that platform's latest row was found).
- [ ] **Step 2: Run it and see it fail** on a throwaway instance: `supabase test db` → the new cases fail.
- [ ] **Step 3: Write the migration.** Widen `social_connections_platform_check` to `('tiktok','youtube')`. Replace `post_metric_snapshots_found_check` with: when `found`, `views is not null`; otherwise all four counts null. `create or replace` `record_post_snapshots(hire, rows)` (same signature, so grants stay): take the platform from each row, raise `platform_required` for a null one, lock each distinct platform's connection `for update` in platform order and raise `no_connection` if one is missing, keep the `link_not_on_hire` check, and make the miss lookup match on `(engagement_id, platform, post_id)`. `create or replace` `hire_post_figures` with `distinct on (engagement_id, platform, post_id)`.
- [ ] **Step 4: Update the TypeScript caller** `recordPostSnapshots` in `src/lib/db/social-posts.ts` and its TikTok caller in `src/lib/social-posts.ts` to send `platform: "tiktok"` on every row, and widen the snapshot type's `likes`/`comments`/`shares` to `number | null` (fix type errors this causes: `hirePostFigures` no longer drops rows with null counts, only rows where `views` is null). Run `npm run db:types`.
- [ ] **Step 5: Verify.** pgTAP green on the throwaway instance; `npm run typecheck && npm test` green.
- [ ] **Step 6: Commit** `git add supabase/migrations/20261212100000_social_figures_generic.sql supabase/tests/post_metric_snapshots.test.sql src/lib/db/social-posts.ts src/lib/social-posts.ts src/types/database.ts && git commit -m "Make social post figures generic across platforms"` (end with the Co-Authored-By line from the session's attribution rule).

---

### Task 2: Verification by connecting (migration + TikTok callers)

**Files:**
- Create: `supabase/migrations/20261212100100_verify_by_connection.sql`, `supabase/tests/social_connect_verification.test.sql`
- Modify: `supabase/tests/social_connections.test.sql`, `src/lib/db/social.ts` (`saveSocialConnection`), `src/lib/connect-tiktok.ts` (call and error mapping, drop the "handle must already be verified" precondition), `src/lib/creator-profile.ts` (`verificationView`: a verification with source `connected` reads "Verified by connecting"), wherever `listVerifiedPlatforms`/verification history is mapped if it needs the new column, `src/types/database.ts`
- Test: the pgTAP files above, `src/lib/connect-tiktok.test.ts`, `src/lib/creator-profile.test.ts`

**Interfaces:**
- Consumes: `verification_requests` (unique index `verification_requests_one_verified_handle`, one pending per user and platform), `new_verification_code()`, the lock order in `review_handle_verification()` (cut-off row, platform row, request).
- Produces: `verification_requests.source text not null default 'bio_code' check (source in ('bio_code','connected'))`; `verification_requests_verified_check` becomes: verified needs `follower_count_seen` and `reviewed_at`, and either `reviewed_by` or `source = 'connected'`. `save_social_connection(creator, on_platform, account_id, account_handle, granted_scopes, access_enc, refresh_enc, access_expires, refresh_expires, account_followers integer)` (the old nine-argument function is dropped). Internal `verify_by_connection(creator, platform, handle, followers)`, granted to no role. Error codes: `handle_mismatch` (the profile has no such handle, or it differs, case-insensitively), `handle_verified_elsewhere` (another creator holds the verified handle), `account_connected_elsewhere` (as before). TypeScript `saveSocialConnection({ …, followerCount: number | null })`; `ConnectFailure` keeps its words but `handle_not_verified` is replaced by `account_mismatch` and `handle_taken`.

- [ ] **Step 1: Write the failing pgTAP** (`social_connect_verification.test.sql`): a matching handle with followers saves the connection **and** writes one `verified` row with `source = 'connected'`, `reviewed_by` null, `follower_count_seen` = the count; the same call again writes no second verified row; an existing bio-code verification for that handle is left untouched; a pending bio-code request for the platform becomes `expired`; a different creator already verified on that handle gets `handle_verified_elsewhere` and **nothing** is saved or verified (the whole call rolls back); a mismatched handle gets `handle_mismatch` and saves nothing; followers null saves the connection and verifies nothing; no function lets a role call `verify_by_connection` directly; the existing `verification_notify` trigger sends no "approved" notice for a connected verification; a connected verification counts for `search_creators` "verified only" and `creator_platform_status` exactly as an admin one does. Update `social_connections.test.sql` for the new codes and signature.
- [ ] **Step 2: Run and see it fail** on the throwaway instance.
- [ ] **Step 3: Write the migration** as described under Produces. `save_social_connection` keeps its current order (lock the platform row, check the handle, check the account isn't held by another creator), then calls `verify_by_connection` when the creator's handle isn't already verified and followers is not null, then saves the connection. Any raise rolls everything back. `verify_by_connection` expires the creator's pending request, inserts the verified row with a code from `new_verification_code()`, `submitted_at` and `reviewed_at` now, and maps a `unique_violation` to `handle_verified_elsewhere`. Re-grant `save_social_connection` to `service_role` only.
- [ ] **Step 4: Update the app.** `saveSocialConnection` passes `followerCount`; `finishConnectTiktok` passes `account.followerCount` (null when `user.info.stats` was declined) and maps the new codes; the TikTok start and finish steps no longer require a verified handle, only that the profile has a TikTok handle; `verificationView` words a connected verification as "Verified by connecting". Add unit tests: the mapping of each code to a `ConnectFailure`, and that a hidden follower count still connects.
- [ ] **Step 5: Verify.** pgTAP green; `npm run typecheck && node --test src/lib/connect-tiktok.test.ts src/lib/creator-profile.test.ts`.
- [ ] **Step 6: Commit** `git commit -m "Verify a handle when its account is connected"` with the migration, tests, callers and regenerated types.

---

### Task 3: The YouTube boundary file

**Files:**
- Create: `src/lib/youtube.ts`, `src/lib/youtube.test.ts`
- Modify: `docs/superpowers/specs/2026-12-12-youtube-connect-design.md` §8.1 (the Shorts rule and the confirmed facts)

**Interfaces:**
- Consumes: `ProviderTokens` (defined in Task 4; until then declare it locally as `{ accessToken, refreshToken, accessExpiresAt: Date, refreshExpiresAt: Date, grantedScopes: string[] }` and move it in Task 4).
- Produces, all exported from `src/lib/youtube.ts`:
  - `YOUTUBE_SCOPE: string`, `type YoutubeErrorCode = "refused" | "rate_limited" | "quota" | "unavailable" | "unknown"`, `class YoutubeError extends Error { code; status }` (same shape as `TikTokError`; `status` 0 when no answer came back).
  - `codeChallenge(verifier: string): string` (base64url SHA-256, not TikTok's hex), `authorizeUrl({ state, verifier, redirectUri }): string`.
  - `exchangeCode({ code, verifier, redirectUri }): Promise<ProviderTokens>`, `refreshTokens(refreshToken: string): Promise<ProviderTokens>`, `revokeAccess(token: string): Promise<void>`.
  - `type YoutubeChannel = { id: string; handle: string | null; subscriberCount: number | null; uploadsPlaylistId: string | null }`; `fetchChannels(accessToken): Promise<YoutubeChannel[]>` (`channels.list`, `mine=true`, parts `id,snippet,statistics,contentDetails`; `handle` is `snippet.customUrl` lowercased without `@`; `subscriberCount` is null when `hiddenSubscriberCount`).
  - `listUploads(accessToken, playlistId, max?: number): Promise<{ videoId: string; publishedAt: Date }[]>` (`playlistItems.list`, newest first, default 50).
  - `type YoutubeVideo = { id; channelId; publishedAt: Date; views: number | null; likes: number | null; comments: number | null; durationSeconds: number; widthPixels: number | null; heightPixels: number | null }`; `fetchVideos(accessToken, ids: string[]): Promise<YoutubeVideo[]>` (`videos.list`, at most 50 ids per call, batches larger lists; a video Google doesn't return is simply absent).
  - `parseDuration(iso: string): number` (ISO 8601 `PT1H2M3S` to seconds) and `youtubeIsLongVideo(v: Pick<YoutubeVideo, "durationSeconds" | "widthPixels" | "heightPixels">): boolean`.

- [ ] **Step 1: Confirm three Google facts against current Google documentation** before coding, and record the answers in design §8.1: (a) whether `videos.list` with `part=fileDetails` is allowed with `youtube.readonly` for the owner's own videos, and that it costs the same one unit; (b) that Shorts can be up to 3 minutes and the Data API has no Shorts flag; (c) the `error.errors[0].reason` values for quota (`quotaExceeded`, `dailyLimitExceeded`) against rate limits (`rateLimitExceeded`, `userRateLimitExceeded`), and that a refresh with a revoked or expired grant answers `400 invalid_grant`. **If (a) is no:** the Shorts rule becomes duration only and `fileDetails` is dropped from `fetchVideos`; tell the user, because it changes which views count.
- [ ] **Step 2: Write the failing tests** with a fake `fetch`, never the network: `codeChallenge` matches the RFC 7636 vector (`dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk` gives `E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM`); `authorizeUrl` carries the scope, `code_challenge_method=S256`, `access_type=offline`, `prompt=consent` and the state; `exchangeCode` sends the verifier; `refreshTokens` returns the **old** refresh token when Google omits one, and a refresh expiry of `refresh_token_expires_in` when present, else 180 days from the call; `400 invalid_grant` is `refused`, `429` is `rate_limited`, `5xx` and a network error are `unavailable`, other `400` is `unknown`; on the Data API `401` is `refused`, a `403` with a quota reason is `quota`, with a rate-limit reason `rate_limited`, any other `403` is `unknown`; `fetchChannels` gives null for `hiddenSubscriberCount` and strips `@` and lowercases `customUrl`; `fetchVideos` splits 120 ids into three calls and turns a missing `likeCount` into null; `parseDuration("PT3M")` is 180 and `PT1H0M5S` is 3605; `youtubeIsLongVideo` is true at 181 seconds in any shape, false at 180 seconds when width is not greater than height, true at 180 seconds when width is greater than height, and false at 90 seconds when dimensions are unknown (the safe side: fewer counted videos never causes a false flag).
- [ ] **Step 3: Run and see them fail**, then implement `src/lib/youtube.ts` as plain `fetch` calls mirroring `tiktok.ts` (a `fail()` helper, no response text in any error).
- [ ] **Step 4: Verify** `node --test src/lib/youtube.test.ts` and `npm run typecheck`.
- [ ] **Step 5: Commit** `git commit -m "Add the YouTube boundary file"`.

---

### Task 4: One token layer for both platforms

**Files:**
- Modify: `src/lib/social-rows.ts`, `src/lib/social-tokens.ts`, `src/lib/social-connect.ts`, `src/lib/youtube.ts` (import `ProviderTokens` from `social-rows.ts`), `.env.example`, and every caller of `connectedAccessToken` or `CONNECT_COOKIE` (`src/lib/social-reads.ts`, `src/lib/social-posts.ts`, `src/lib/connect-tiktok.ts`, `src/app/api/connect/tiktok/*/route.ts`)
- Test: `src/lib/social-tokens.test.ts`, `src/lib/social-connect.test.ts`, `src/lib/social-rows.test.ts`

**Interfaces:**
- Produces: `SocialPlatform = "tiktok" | "youtube"`; `ProviderTokens = { accessToken; refreshToken; accessExpiresAt: Date; refreshExpiresAt: Date; grantedScopes: string[] }` (TikTok's `TokenSet` already fits). `connectedAccessToken(userId, platform, now, deps?, opts?)`: the platform is a new second argument; `TokenDeps.refresh` becomes `Record<SocialPlatform, (refreshToken: string) => Promise<ProviderTokens>>` defaulting to each provider's `refreshTokens`. An error from a refresh with `code === "refused"` marks `needs_reconnect` (under the existing compare-the-expiry guard); any other error rethrows and marks nothing. `connectConfigured(env, platform)`; `CONNECT_COOKIES: Record<SocialPlatform, string>`; `connectCookieOptions(platform, maxAgeSeconds)`; `connectResultUrl(platform, word)` (`?tiktok=` or `?youtube=`); `ConnectFailure` moves here from `connect-tiktok.ts`.

- [ ] **Step 1: Write the failing tests:** the existing token cases run for both platforms with a fake refresher each; a YouTube `refused` refresh marks `needs_reconnect` once; a YouTube outage, a `rate_limited` and an `unknown` mark nothing; the refreshed pair is stored for a YouTube connection; `connectConfigured` is true for YouTube only with `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` and `SOCIAL_TOKEN_KEY`, and independent of TikTok's variables; the two cookie names and paths differ.
- [ ] **Step 2: Run and see them fail**, then implement; update the TikTok callers to pass `"tiktok"`. Add the three YouTube variables to `.env.example` with a comment.
- [ ] **Step 3: Verify** `npm run typecheck && npm test` (the whole suite: the signature change touches many files).
- [ ] **Step 4: Commit** `git commit -m "Make the token layer and connect settings platform-aware"`.

---

### Task 5: The YouTube connect flow

**Files:**
- Create: `src/lib/connect-youtube.ts`, `src/lib/connect-youtube.test.ts`, `src/app/api/connect/youtube/start/route.ts`, `src/app/api/connect/youtube/callback/route.ts`
- Modify: `src/lib/connect-tiktok.ts` (import the shared pieces from Task 4)

**Interfaces:**
- Consumes: `youtube.authorizeUrl/exchangeCode/fetchChannels`, `sealToken`, `saveSocialConnection({ …, followerCount })` (Task 2), `CONNECT_COOKIES`, `connectCookieOptions`, `connectResultUrl`, `ConnectFailure` (Task 4).
- Produces: `startConnectYoutube(input)` and `finishConnectYoutube(input)` with the same inputs and result shape as the TikTok pair (`{ ok: true } | { ok: false, reason: ConnectFailure }`); the routes are thin adapters that clear the cookie first and, on success, run `readAudienceQuietly(user.id, "youtube", {})` inside `after()` and then `sendDueEmailsSafely()` (Task 6 provides it; until then import a stub in the route and replace it in Task 6).

- [ ] **Step 1: Write the failing tests** with fake deps: a wrong or missing `state`, an expired cookie and a replayed cookie all refuse neutrally; a missing `youtube.readonly` in the granted scopes is `scope_declined` and saves nothing; of several channels the one whose handle equals the profile's (case-insensitive, `@` ignored) is saved, with the channel id as `external_id`; none matching is `account_mismatch`; a channel with a hidden subscriber count connects with `followerCount: null`; the database codes `handle_verified_elsewhere` and `account_connected_elsewhere` map to `handle_taken` and `account_connected_elsewhere`; no token, code or verifier appears in any returned value; start refuses a creator with no YouTube handle on their profile.
- [ ] **Step 2: Run and see them fail**, implement `connect-youtube.ts` mirroring `connect-tiktok.ts`, and add the two routes (`requireRole("influencer")`, the cookie set with `CONNECT_COOKIES.youtube`).
- [ ] **Step 3: Verify** `node --test src/lib/connect-youtube.test.ts src/lib/connect-tiktok.test.ts && npm run typecheck`.
- [ ] **Step 4: Commit** `git commit -m "Add the YouTube sign-in routes"`.

---

### Task 6: Connected audience reads for YouTube

**Files:**
- Modify: `src/lib/social-reads.ts`, `src/lib/social-actions.ts`, `src/lib/social-card.ts` (`readFailureText`), `src/app/(portal)/(influencer)/profile/actions.ts`, the two connect callback routes, `src/lib/social-reads.test.ts`, `src/lib/social-actions.test.ts`

**Interfaces:**
- Consumes: Task 3's `fetchChannels`, `listUploads`, `fetchVideos`, `youtubeIsLongVideo`; Task 4's `connectedAccessToken(userId, "youtube", …)`; existing `recordConnectedCheck({ userId, platform, followerCount, views })` and `canRead`.
- Produces: `readYoutubeAudience(userId, now, options, deps?)` returning the same result and failure types as `readTiktokAudience` plus the failure `quota`. `AudienceReadFailure` gains `quota` and `no_follower_count`. `disconnectSocial(userId, platform, now, deps?)` replaces `disconnectTiktok` (calls the platform's `revokeAccess` best-effort, then deletes the tokens), and `readAudienceQuietly(userId, platform, options): Promise<boolean>` replaces `readTiktokQuietly` (true when a check was written). The profile's recheck action reads a connected YouTube channel at once, as it does for TikTok.

- [ ] **Step 1: Write the failing tests** with fake deps: 12 uploads in the last 90 days, 3 of them Shorts-shaped, give the 10 newest long ones, newest first; an upload older than 90 days is dropped; a video whose `channelId` differs from the connection's `external_id` is dropped; a video with null `views` is dropped; fewer than 5 long videos still writes the check (the database decides the state); a hidden subscriber count writes nothing and returns `no_follower_count`; a quota error returns `quota` and writes nothing; `refused` after one refresh retry returns `needs_reconnect` handling as TikTok's; the once-a-day limit and `ignoreDailyLimit` behave as for TikTok; `disconnectSocial` for YouTube deletes the tokens even when revoking fails.
- [ ] **Step 2: Run and see them fail**, implement, and rename the call sites (the profile actions, both callbacks).
- [ ] **Step 3: Verify** `npm run typecheck && npm test`.
- [ ] **Step 4: Commit** `git commit -m "Read connected audience figures from YouTube"`.

---

### Task 7: Post figures for YouTube links

**Files:**
- Modify: `src/lib/social-links.ts`, `src/lib/post-readings.ts`, `src/lib/social-posts.ts`, `src/lib/db/social-posts.ts`, `src/app/api/cron/social-reads/route.ts`, and their tests (`social-links.test.ts`, `post-readings.test.ts`, `social-posts.test.ts`)

**Interfaces:**
- Consumes: Task 1's generic table, Task 3's `fetchVideos`, Task 4's token layer.
- Produces: `isYoutubeLink(url): boolean` and `youtubeVideoId(url): string | null` (https only; `youtube.com`, `www.`, `m.youtube.com` with `/watch?v=<id>` or `/shorts/<id>`; `youtu.be/<id>`; ids are 11 characters of `[A-Za-z0-9_-]`; channel pages, playlists, other hosts and `http:` are null). `PostReading` carries `platform`, and `likes`, `comments`, `shares` as `number | null`. `expectsReading(platform, connection)` is true for YouTube on any connected connection and, as now, for TikTok only with `video.list`. `matchYoutubePosts(links, videos, channelId)` returns found snapshots and misses. `readHirePosts` reads the hire's TikTok and YouTube links, each platform only where the creator has a connected account; `runSocialReads` returns a per-platform count plus `youtubeQuotaStopped: boolean`. `hiresDueForPostReads` returns hires with a connection on any platform.

- [ ] **Step 1: Write the failing tests:** every URL form parses and every reject is null; `youtu.be/ID` and `watch?v=ID` on one hire give **one** post; a video returned with another `channelId` is not a snapshot and, if previously found, becomes a miss only when Google no longer returns it, never because of a foreign channel; a video Google doesn't return becomes a miss only where the latest row was found; a found video with hidden likes stores null likes, not 0; a link on the hire that isn't a video is "not matched"; a creator with no YouTube connection has YouTube links skipped with the existing skip reason, TikTok links still read; a quota failure writes nothing, stops YouTube for the rest of the run and does not touch `needs_reconnect`; a failed Google call is never recorded as a miss; the readings text for a YouTube post is "Read from your account · <time>" or "not matched".
- [ ] **Step 2: Run and see them fail**, implement, and keep the existing TikTok behaviour byte-for-byte (its tests stay green).
- [ ] **Step 3: Verify** `npm run typecheck && npm test`.
- [ ] **Step 4: Commit** `git commit -m "Read figures for the YouTube links a creator submits"`.

---

### Task 8: Campaign results with optional counts

**Files:**
- Modify: `src/lib/campaign-results.ts`, `src/lib/db/campaign-results.ts`, the business campaign page's results component and `results.csv` route (find them with `grep -rn "allTikTokRead\|CONNECTED_KEYS" src`), and `src/lib/campaign-results.test.ts`

**Interfaces:**
- Consumes: Task 1's null-able counts, Task 7's `PostReading` with `platform`.
- Produces: `allRead(platform, links, readings): boolean` replaces `allTikTokRead`. Per platform and per count, a connected figure replaces the self-reported one only when **every** link of that platform on the hire has a non-null value for that count; otherwise the self-reported value stays and the row's source is `mixed`. Source per row stays `connected`, `self-reported` or `mixed`. Totals add only known counts. A null count reads "Not shared" in the list and is an empty cell in the CSV, never `0`.

- [ ] **Step 1: Write the failing tests:** a hire with two YouTube links both read replaces views, likes and comments and leaves shares self-reported (`mixed`); one link unread replaces nothing for YouTube; likes null on one video keeps the self-reported likes and gives `mixed` while views are replaced; a hire with TikTok and YouTube links is judged per platform; refunded hires stay out of totals; the CSV has an empty cell, not `0`, for a hidden count, and no per-post columns; YouTube readings are listed under the creator's name as "Connected · read …".
- [ ] **Step 2: Run and see them fail**, implement, then run the existing results tests unchanged (TikTok output must not change).
- [ ] **Step 3: Verify** `npm run typecheck && npm test`.
- [ ] **Step 4: Commit** `git commit -m "Show YouTube figures in campaign results"`.

---

### Task 9: The profile card, notices and emails

**Files:**
- Modify: `src/app/(portal)/(influencer)/profile/page.tsx`, `src/app/(portal)/(influencer)/profile/social-connection.tsx`, `src/app/(portal)/(influencer)/profile/actions.ts`, `src/lib/social-card.ts`, `src/lib/notifications.ts`, `src/lib/notification-email-copy.ts`, and their tests (`social-card.test.ts`, the notification tests)

**Interfaces:**
- Consumes: `connectConfigured(env, platform)`, `connectNotice`, `ownSocialConnections`, `disconnectSocial`, `readAudienceQuietly`.
- Produces: `socialCardView({ platform, connection, platformHandle, configured })` returns a view for either platform (null when the platform isn't offered or the creator has no handle for it); `connectNotice(platform, word, connected)`; the Platforms tab shows a YouTube card beside TikTok through one `SocialConnection` component (props gain `platform` and the start-route path). `social_needs_reconnect` words and the email use `facts.platform` ("Your YouTube connection needs you", button "Reconnect YouTube"), falling back to TikTok when a stored notification has no platform. A connection with an unverified handle (hidden subscriber count) reads "Connected, but YouTube didn't share your follower count, so your handle isn't verified yet. Ask for a bio-code check instead." in neutral words.

- [ ] **Step 1: Write the failing tests:** the card view for each platform and state (not offered, no handle, not connected, connected, needs reconnect, connected-but-unverified); the notice words for each `?youtube=` result; the bell and email words for `social_needs_reconnect` with `platform: "youtube"` and with no platform; every emailed kind still has a case in both copy files (the repo's test enforces it).
- [ ] **Step 2: Run and see them fail**, implement, and look at the Platforms tab at 390px in the browser (headless Chrome with a local session, memory `local-visual-check`): both cards, each state. Say plainly that Google was not run.
- [ ] **Step 3: Verify** `npm run lint && npm run typecheck && npm test`.
- [ ] **Step 4: Commit** `git commit -m "Offer YouTube connect on the profile"`.

---

### Task 10: Documents

**Files:**
- Modify: `CLAUDE.md` (§3 table, §4 layout, §5 "Connected accounts", §12 Stage 3 verification decision), `docs/PROVIDERS.md`, `docs/TODO.md` §18, `docs/legal/connected-accounts.md`, `docs/ENGINEERING_ASSESSMENT.md` status table

- [ ] **Step 1: Update CLAUDE.md** to say what now exists: YouTube beside TikTok, the generic figures, the per-platform ownership rule, and the verification-by-connecting decision (2026-12-12), including that bio-code verification stays for X and for creators who don't connect.
- [ ] **Step 2: PROVIDERS.md** gains the Google entry (`src/lib/youtube.ts`, env vars, how to replace it). **TODO §18** gains the owner steps and confirmations: the Google Cloud project, OAuth client and redirect URI, the demo video and verification (`youtube.readonly` is expected to be a sensitive scope: check in the Cloud Console), publishing out of Testing (7-day refresh tokens), the Shorts rule once real channels are read, and the hosted migrations `20261212100000`–`100100` after a dry run. **connected-accounts.md** gains the YouTube text to restore with TikTok's when connect launches. The public terms and privacy pages stay unchanged until a connect is live.
- [ ] **Step 3: Verify** `npm run format:check`.
- [ ] **Step 4: Commit** `git commit -m "Document YouTube connect and verification by connecting"`.

---

### Task 11: The whole branch

- [ ] **Step 1:** `npm run lint && npm run typecheck && npm test && npm run format:check && npm run build` all green.
- [ ] **Step 2:** `supabase test db` on a throwaway instance: every file green, including the money suites.
- [ ] **Step 3:** Read `git diff main...social-connect --stat` and check that nothing under `supabase/migrations` before `20261212100000` changed, no money function changed, and no secret or token string appears in the diff.
- [ ] **Step 4:** Report what was and wasn't verified (Google and TikTok not run against real accounts) and ask the owner before pushing.

---

## Self-review

- **Spec coverage:** §5.1 connect (T4, T5, T9); §5.2 storing and refresh (T3, T4); §5.3 audience (T3, T6); §5.4 results (T1, T7, T8); §5.5 database (T1, T2); §5.6 verification by connecting, TikTok included (T2); §5.7 shared figures (T1, T4, T7); §6 Google setup (T10, owner); §7 failure handling (T3, T4, T6, T7); §8.1 Shorts (T3, changed to the three-minute vertical or square rule, see below); §9 tests (inside each task); §10 builder notes (T9 shares one card component).
- **Deviation from the design:** §8.1 chose "60 seconds or less is a Short". Google now allows Shorts up to 3 minutes, so a 60-second rule would count many Shorts as long videos. T3 replaces it with: over 180 seconds is long; up to 180 seconds is long only when the video is landscape (needs `fileDetails` dimensions); unknown dimensions are left out. This changes which views count, so T3 Step 1 confirms it first and tells the owner.
- **Second small deviation:** `verify_by_connection()` is internal and called from `save_social_connection()`, not from the callback, so a refused connection can never leave a verification behind.
- **Types:** `ProviderTokens`, `SocialPlatform`, `connectedAccessToken(userId, platform, …)`, `disconnectSocial`, `readAudienceQuietly`, `saveSocialConnection({ followerCount })`, `allRead` are defined once and used with the same names later.
- **Left to the builder:** exact column order, the cron's time budget (keep the existing one), and the component split in T9.
