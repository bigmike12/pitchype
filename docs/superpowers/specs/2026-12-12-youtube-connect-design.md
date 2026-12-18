# YouTube connect

Status: design, proposed 2026-12-12, awaiting the owner's approval. Covers
piece 3 of the audience check (`2026-11-27-audience-check-design.md` §2),
YouTube half, on top of TikTok connect (`2026-12-11-social-connect-design.md`).
Owner decisions are marked **(owner)**; everything else is a proposal, marked
**(my call)**. Facts about Google's API marked **(to confirm)** must be checked
against Google's current documentation before the build starts.

**Scope, agreed 2026-12-12 (owner, following the engineering assessment):**
this build is YouTube connect **plus** the shared pieces it needs, so the three
connects work together: (1) social figures made generic before TikTok ships
(§5.5, §5.7); (2) a connected account verifies the handle on every platform
that can connect (§5.6), including a change to the TikTok code that hasn't
shipped. Instagram follows as its own design.

## 1. Why

TikTok connect reads a creator's follower count and recent video views from
their own account. YouTube is the second platform the audience check needs,
and it is where a lot of our creators publish long-form work. Without it,
YouTube figures stay admin-recorded and self-reported.

Success: a creator connects their YouTube channel in a few taps; an audience
check for YouTube comes from the channel's long videos, with the same flag,
filter and cut-offs as TikTok; a business sees "Connected · read …" beside a
YouTube post's views on the campaign results.

## 2. Goals, non-goals, anti-goals

**Goals**
- A creator can connect their own YouTube channel through Google's sign-in,
  optionally, from the profile's Platforms tab, and disconnect at any time.
- A connected read is saved as an audience check (source `connected`) for
  YouTube, so the existing flag, filter, cut-offs, recheck and campaign switch
  apply unchanged.
- Campaign results show per-video views, likes and comments for the YouTube
  links a creator submitted for a hire, read from their connected channel.
- The same rules as TikTok for everything that isn't platform-specific: tokens
  sealed, one account per creator, neutral refusals, reconnect emails, no money
  effect.

**Non-goals**
- Instagram (its own design, piece 3's second half).
- Reading a creator's whole channel history for campaign results. As with
  TikTok, only videos a creator submitted for a hire are read **(owner)**.
- Reading comments, subscribers' details, analytics beyond views, likes and
  comment counts, or YouTube Analytics reports.
- Uploading, editing or posting to YouTube. The scope is read-only.
- Shorts as audience-check views (see §5.3 and §8).
- Any change to money, escrow, wallets or hire status.

**Anti-goals**
- Reading a video we can't prove belongs to the connected channel. A link is
  never trusted on its own.
- Showing YouTube figures on signed-out pages, share images or `llms.txt`.
- Keeping a Google login after disconnecting.
- Scraping YouTube pages. The official API only (`creator-directory-decisions.md` §1).

## 3. Constraints

- CLAUDE.md §2a: the only code that calls YouTube is one boundary file,
  `src/lib/youtube.ts`, the same shape as `src/lib/tiktok.ts`. The entry in
  `docs/PROVIDERS.md` is updated in the same change.
- CLAUDE.md §2: no OAuth framework and no new dependency. Google's endpoints
  are plain `fetch` calls, the same as TikTok's.
- CLAUDE.md §7: RLS on every new table; tokens reach only `src/lib/db/social.ts`;
  no tokens in logs or errors; secrets in environment variables.
- CLAUDE.md §2 on abstraction: TikTok and YouTube are two uses. YouTube gets
  its own boundary file and its own reader, and shared helpers are extracted
  when Instagram arrives (the third use), not before.
- Google's review: `youtube.readonly` is a sensitive scope. The consent screen
  needs Google's verification before the app leaves testing (§6).
- Mobile first (390px) and the design-system tokens (CLAUDE.md §4a).

## 4. Approaches

- **A. Mirror TikTok with a YouTube boundary file and reader (chosen).** Widen
  the platform check on `social_connections` to allow `youtube`, add
  `src/lib/youtube.ts` and a YouTube reader beside the TikTok one, and make the
  few TikTok-only database functions platform-aware (§5.4). Cost: some code
  repeats; it is small and easy to read.
- **B. A generic provider interface now.** One `SocialProvider` with
  `connect`, `read`, `refresh` for every platform. Cost: an abstraction built
  for two platforms, against CLAUDE.md §2; it would also have to be reshaped
  for Instagram's different rules. Rejected.
- **C. A creator-data service for YouTube (Phyllo, InsightIQ).** Faster if
  Google's review stalls. Cost: a monthly fee and creator data held by a third
  company. Rejected for the same reason as TikTok (the owner chose to connect
  ourselves); kept as the fallback, as in the TikTok design.

## 5. How it works

### 5.1 Connecting

- Where: the "Connected accounts" card on the profile's Platforms tab, next to
  TikTok. The YouTube button reads "Connect YouTube", or "Connected as @handle ·
  Disconnect" once connected.
- Flow (`/api/connect/youtube/start` and `/callback`, the same pattern as TikTok):
  1. Start: create a random `state` and a PKCE verifier (S256; Google supports
     it for web apps **(to confirm)**). Keep both in an httpOnly,
     `SameSite=Lax`, 10-minute cookie, with its own name. Redirect to Google
     with `scope=https://www.googleapis.com/auth/youtube.readonly`,
     `access_type=offline` and `prompt=consent`, so Google issues a refresh
     token.
  2. Callback: check `state` against the cookie (else a neutral refusal and a
     redirect to the profile); exchange the code on the server with the
     verifier; read the channel (§5.2); store the tokens; redirect to the
     profile.
- The creator must have a YouTube handle on their profile (verified or not),
  and the channel's `@handle` must match it. A match **verifies the handle**
  (§5.6). A channel that doesn't match is refused with the neutral message the
  TikTok flow uses. (The handle format is already in
  `src/lib/creator-profile.ts`.)
- A Google account can hold several channels (brand accounts). We use the
  channel whose handle matches the profile's. If none matches, refuse.
  **(my call)**
- One YouTube channel per creator, and one creator per channel, as TikTok.
- If the creator declines a permission, or the channel's subscriber count is
  hidden (`hiddenSubscriberCount`), we still store the connection and show
  "Connected, but YouTube didn't share follower figures". Same rule as TikTok
  **(my call)**.
- Connecting is optional and never needed to apply or hire.

### 5.2 Storing the connection

Reuse `social_connections` (migration `20261211100000`):

- A migration widens `social_connections_platform_check` from `tiktok` to
  `tiktok` or `youtube`. The unique key `(platform, external_id)` is already
  generic. `external_id` holds the channel ID (`UC…`).
- Tokens, refresh, the "needs reconnect" state, the 5-minute refresh margin
  and the sealing (AES-256-GCM, `SOCIAL_TOKEN_KEY`) are unchanged. The same
  `src/lib/db/social.ts` functions serve both platforms.
- Google refresh tokens are not documented to rotate on every refresh, unlike
  TikTok's **(to confirm)**; the code must store whatever pair comes back. A refresh that
  returns `invalid_grant` (the grant was revoked or has expired) sets
  `needs_reconnect` and sends the one reconnect email (`social_needs_reconnect`),
  as TikTok does. Any other error marks nothing **(to confirm the error codes)**.
- Disconnecting calls Google's revoke endpoint (`https://oauth2.googleapis.com/revoke`)
  best-effort, then deletes the tokens at once. Figures already read stay.

### 5.3 Audience checks from a connected channel

- The channel's uploads playlist (from `channels.list` with `mine=true`,
  `contentDetails.relatedPlaylists.uploads`) lists the newest uploads first.
  Read up to 50 entries, keep the videos published in the last 90 days, and
  take the 10 newest that are long videos (§8.1). Fewer than 5 is "not enough
  recent posts", as TikTok.
- Views: `videos.list` with `part=statistics,contentDetails`, up to 50 ids per
  call. The view count is lifetime, not 90-day; the audience check compares
  current views with followers, as the audience-check design already does for
  TikTok **(my call: same meaning as TikTok's view count)**.
- Follower count: `statistics.subscriberCount` from `channels.list`. Hidden
  counts are not stored as zero (§5.1).
- Written as an audience check with source `connected` by
  `record_connected_audience_check()`. This function already takes a platform
  argument; it's to be checked for TikTok-only assumptions in the build.
- Quota: each read costs about 3 to 4 units of the default 10,000 units a day
  per Google project **(to confirm)**. That covers roughly 2,500 reads a day,
  enough for the early scale. A quota increase is a later owner step.

### 5.4 Campaign results: post figures

- Links: `youtube.com/watch?v=<id>`, `m.youtube.com/watch?v=<id>`,
  `youtu.be/<id>`, and `youtube.com/shorts/<id>`. The video ID is in the path or
  query, so no short-link resolution is needed (unlike TikTok's `vt.` links).
  A link on the same hire that isn't a video URL is "not matched", as TikTok.
- Ownership: a video counts only if `videos.list` returns it and its
  `snippet.channelId` equals the connection's `external_id`. Private videos
  of another channel are not returned at all. This replaces TikTok's
  `video/query` check and is the anti-goal's safeguard.
- Figures: `viewCount`, `likeCount` and `commentCount`. YouTube has no share
  count, and a creator can hide likes or turn comments off, so these are stored
  as null, never zero. The CSV and the totals treat null as "not shared".
  **This conflicts with the current schema:** a found row in
  `post_metric_snapshots` must carry all four counts, shares included
  (`20261211100500`). The constraint has to relax so counts are optional per
  platform (§5.5). See `docs/ENGINEERING_ASSESSMENT.md` §4.2 and §7.
- Snapshots: append-only, like TikTok's. A video the channel no longer returns
  (deleted, made private, or moved to another channel) gets a miss row, as
  `found = false`, with the same rule as `20261211100500_post_misses.sql`.
- Replacement rule: a platform's self-reported figures are replaced only when
  every YouTube link on the hire has a reading, as for TikTok. Per-platform,
  so a hire with TikTok and YouTube links is judged on each.
- When: after work or a checkpoint is sent (`after()`), and daily for hires
  `in_progress`, `submitted` or `denied` in the existing `social-reads` job,
  which reads both platforms.

### 5.5 Database changes

- Migration: widen the platform check on `social_connections`; make
  `record_post_snapshots` take the platform from each row instead of
  hard-coding `tiktok` (in its connection lookup and its insert); relax the
  found-row check on `post_metric_snapshots` so each count may be null, with
  the miss rule unchanged (a not-found row still carries no counts);
  `hire_post_figures` returns the counts as they are. The `platform` column is
  already `social_platform`. Agreed by the owner on 2026-12-12 (assessment §9),
  to be done before TikTok ships.
- Every new function keeps `security definer` and `set search_path = ''`, its
  grants, and pgTAP coverage for the YouTube rows, the miss rule and the
  ownership check.
- Migration numbers: the next free ones after `20261211100500`. Apply them to
  the hosted database only after the owner's dry run.

### 5.6 Verification by connecting (agreed 2026-12-12)

Signing in with the platform already proves the creator controls the account,
so a connection whose handle matches the profile's handle for that platform
**verifies the handle**, with no bio code and no admin step.

- **Decided by the owner**, replacing the rule that only an admin verifies
  (CLAUDE.md §12, Stage 3). `CLAUDE.md` is updated when the code lands, not
  before. Admin verification by bio code stays for X and for creators who don't
  connect.
- **How:** one database function (`verify_by_connection()`), called by the
  connect callback after the match, writes the same verification record an
  admin approval does, with the follower count the platform reported and a
  source of "connected", so every reader of "verified" (directory badge,
  "verified creators only", audience checks) keeps working unchanged. The
  one-verified-account-per-handle rule applies as before: if another creator
  holds the handle, the connection is refused, not verified.
- **Applies to TikTok too.** The built TikTok flow requires an admin-verified
  handle before connecting; the plan changes it to the same rule. TikTok hasn't
  shipped, so no live data is affected.
- **Disconnecting keeps the verification** while the handle is unchanged, as a
  bio-code verification does (it isn't re-checked either). If a later read shows
  the account's handle changed, the plan decides whether to flag it **(left to
  the builder)**.
- **The admin queue** keeps showing bio-code requests only; a connected
  verification appears in the creator's verification history as "Verified by
  connecting".

### 5.7 Shared figures (agreed 2026-12-12)

The platforms differ, so Pitchype owns the shape and each platform file maps
into it: an account reading (followers, as-of time, source) and a post reading
(platform, post id, URL, views, likes, comments, shares, found), where every
count is optional. The database stores that shape for all platforms (§5.5), the
daily read job reads every connected platform with a time budget, and the
results table decides per platform whether every link was read. No interface
hierarchy and no plug-in registry; plain functions per platform. Reasons are in
`docs/ENGINEERING_ASSESSMENT.md` §7.

## 6. Google setup (owner steps)

- Create a Google Cloud project, enable the YouTube Data API v3, and create an
  OAuth client for a web application with the redirect URI
  `https://<app host>/api/connect/youtube/callback`.
- Set `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET` in each environment.
  `SOCIAL_TOKEN_KEY` is shared with TikTok.
- **Testing status limits refresh tokens to about 7 days (to confirm).** The
  app must be verified, and moved out of Testing, before creators connect
  for real. Test users can use it in the meantime.
- Verification: `youtube.readonly` needs Google's OAuth verification, with a
  demo video showing the connect flow and what we read, a privacy policy URL,
  and the homepage. This is the long pole; start it as soon as the design is
  approved. (Google's review times vary; not promised here.)
- The privacy notice and the terms need the connected-YouTube text, restored
  from `docs/legal/connected-accounts.md` (which covers TikTok) and extended
  for YouTube, in the same change.

## 7. Failure handling

- A YouTube request that fails (5xx, 429, a network error) writes nothing and
  retries at the next read. A failed read is never a completed read, the rule
  TikTok's review fixed.
- A 403 with a quota reason is a stop: the job records "quota" and skips
  YouTube until the next day. It is not counted as refused.
- A 401 from `videos.list` or `channels.list` triggers one refresh. If the
  refresh is refused, `needs_reconnect`.
- A video that comes back without a `channelId` match is a miss, not an error.

## 8. Decisions

### 8.1 Shorts (changed and confirmed by the owner 2026-12-12)

The audience check counts **long videos, not Shorts** (`2026-11-27-audience-check-design.md`).
The API has no Shorts flag, and Shorts can be up to 3 minutes for square or
vertical videos uploaded since 15 October 2024 (confirmed by search 2026-12-12).
The first draft of this section proposed a 60-second rule; that would count most
Shorts as long videos, so it is replaced.

- **(my call)** A video over 180 seconds is long. A video of up to 180 seconds
  is long only when it is landscape (width greater than height), which needs
  the owner-only `fileDetails` dimensions. If the dimensions aren't known, the
  video is left out. Leaving a video out can only mean fewer counted videos, so
  it can never cause a false flag. Known gap: a landscape video under 3 minutes
  counts, a vertical long video under 3 minutes does not.
- The plan (Task 3) confirms that `fileDetails` can be read with
  `youtube.readonly`. If it can't, the rule is duration only (over 180 seconds).
  **Checked against Google's documentation on 2026-12-12:**
  - `videos.list` accepts `youtube.readonly` among its scopes, and
    `fileDetails`, `processingDetails` and `suggestions` are owner-only ("This
    data can only be retrieved by the video owner"); `videoStreams` carries
    `widthPixels` and `heightPixels`. The page names no separate scope for
    those parts, so the rule stands with `fileDetails` requested. Google does
    not say what happens when the ids include a video the caller doesn't own
    (an error for the whole call, or the part left out). So `fetchVideos`
    requests `fileDetails` only with `includeFileDetails` (the audience check,
    the creator's own uploads); reading submitted links never does, and their
    dimensions are null.
  - Quota: `videos.list`, `channels.list` and `playlistItems.list` cost 1 unit
    each; the page doesn't say `part` changes the cost.
  - Shorts: up to three minutes when square or vertical and uploaded on or after
    15 October 2024; 16:9 stays long-form. The Data API documents no Shorts
    flag.
  - Errors: 403 `quotaExceeded` and `dailyLimitExceeded` are quota; 403 or 429
    `rateLimitExceeded` and 403 `userRateLimitExceeded` are rate limits.
    Google says a refresh "may have expired or has been invalidated" and to
    ask for consent again; the page does not print the HTTP status, so
    `400 invalid_grant` as the refusal is the long-standing behaviour, not
    something this page quotes. Google's web-server page doesn't mention PKCE
    (its installed-app page documents `S256`).
- The rule lives in one function (`youtubeIsLongVideo()`), and the audience
  check shows the format it counted, as it does for TikTok.

Owner: confirmed 2026-12-12. It changes which views count for YouTube flags.

### 8.2 Settled by the owner, not reopened here

- Campaign results read only submitted links (owner, TikTok design §2).
- Read-only scope; no posting (owner, audience-check design).
- Connected figures show to businesses and admins only.
- The order: YouTube before Instagram.
- Social figures are made generic before TikTok ships (2026-12-12).
- A connected account verifies the handle (2026-12-12; §5.6).

## 9. Tests

- Unit: link parsing for each URL form and the rejects (plain channel pages,
  playlists, other hosts, `http:`), `youtubeIsLongVideo()` at 180 and 181
  seconds, the channel-handle match, the refusal text, the quota stop, and
  null counts.
- Unit, the reader: a fake `fetch` for each Google answer: success, 429,
  quota 403, 401 then refresh, `invalid_grant`, a missing `channelId`, a
  hidden subscriber count. Assert that a failed read writes nothing and a
  completed read writes snapshots and misses.
- pgTAP: the widened check (youtube accepted, others refused), RLS on the
  tables, the miss rule for YouTube rows, `hire_post_figures` returning only
  latest found rows, and grants.
- The creator's flow in a browser at 390px, against a Google test user, before
  verification. Nothing is run against real channels until then.

## 10. What's left to the builder

- Exact column names, the `youtube.ts` function signatures and the reader's
  batching follow the TikTok code (`src/lib/tiktok.ts`, `src/lib/social-posts.ts`).
- The campaign-results text for YouTube reads "Connected · read …", as TikTok.
- The notification email copy for a reconnect: reuse `social_needs_reconnect`
  with the platform name in the facts.
- Whether the profile's YouTube card and the TikTok card share one component:
  yes, if the change stays small; otherwise two small components.

## 11. Calls made in this draft

- Mirror TikTok rather than a generic provider (§4).
- One read-only scope, `youtube.readonly` (§5.1).
- Matching channel by handle, refusing when none matches (§5.1).
- Null, not zero, for hidden counts (§5.4).
- Ownership by `channelId` (§5.4).
- The 180-second, landscape-only Shorts rule as a proposal, for the owner to confirm (§8.1).
