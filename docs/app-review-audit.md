# Platform compliance audit: Instagram, TikTok, YouTube

Audit of the three Connected accounts integrations against their platforms' current rules, and of the code and database behind every claim in [docs/app-review-submissions.md](app-review-submissions.md). The submission is **not** changed by this audit and is **not ready to submit**.

Written for: the owner, deciding what to change before any platform review.

Date: 2026-12-13. Branch `social-connect` (PR #57, draft). Nothing has run against live TikTok, Google or Meta, and no real account has been connected, so every "works end to end" claim is untested.

## How to read the status

| Status | Meaning |
|---|---|
| **Compliant** | Confirmed in the platform's documentation and in our code or database. |
| **Non-compliant** | Our code or stored data does something a platform rule forbids or requires us not to do. |
| **Not implemented** | The platform requires it, or the submission claims it, and it does not exist yet. |
| **Requires platform confirmation** | The docs are unclear or missing, or our reading may be wrong. Needs the platform's written answer or a dashboard check. |

Evidence references: `path:line` in this repo; platform pages are cited by URL in the sources section.

## Summary

Three findings block any submission:

1. **Our data deletion cannot work.** Post figures and audience checks are append-only (database triggers reject every update and delete), and deleting a creator profile fails for any creator with an audience check. This was tested, not just read (section 3.4). Google requires deleting its data within 7 days of revocation or a request. Meta requires a deletion instructions page. Neither exists.
2. **Businesses see figures the platforms restrict.** YouTube's policy bars showing its data to anyone but the authorising user (or agents that user approves). TikTok's terms require its written consent for commercial use and user consent for sharing. Meta allows sharing only with the user's express direction. Today the results table, CSV, audience flags and "clicks per 1,000 followers" show these figures to businesses.
3. **Our flags may be treated as derived metrics or eligibility decisions.** "Views are low for this audience size" is computed from platform data and can block a creator from applying (`views_fit_only`). YouTube forbids derived metrics unless it approves an analytics use case. Meta forbids eligibility decisions made from platform data.

Most of the rest is documentation or dashboard work. Section 9 lists the changes and which of them need your decision.

---

## 1. Permissions and scopes (requirement 1)

### Instagram (Meta)

| Item | Evidence | Status |
|---|---|---|
| `instagram_business_basic` is the current name | Meta app-review and overview pages list it for Instagram Login. `src/lib/instagram.ts:73-76` | **Compliant** (name) |
| `instagram_business_basic` needs Advanced Access, App Review and Business Verification | Meta: "This access level requires App Review and Business Verification." Business Verification is needed when the app is used by people who have no role on the app. Creators are such users, so we need Advanced Access. The submission says "required for Advanced Access" but does not say we need Advanced Access for real creators. | **Not implemented** (no request made; the submission must say so) |
| `instagram_business_manage_insights` | Meta's insights reference page lists it. The app-review and overview pages do not list it under Instagram Login, and one of them spells the publishing permission differently. The name is in code at `src/lib/instagram.ts:73-80`. | **Requires platform confirmation** (check the dashboard) |
| Insights metrics `views`, `likes`, `comments`, `shares` for Reels and feed posts | Meta's insights page: all four available for REELS and FEED. `views` is marked "Metric in development". Code requests exactly these names at `src/lib/instagram.ts:426`. Missing metrics map to null (never zero). | **Compliant** (names and null handling); **Requires platform confirmation** that `views` returns data for Reels |
| Per-permission screencast | Meta: "Upload a screencast showing the end-to-end user experience for that specific permission or feature." The submission has one combined video. | **Not implemented** |

### TikTok

| Item | Evidence | Status |
|---|---|---|
| Scope names `user.info.basic`, `user.info.profile`, `user.info.stats`, `video.list` | TikTok scopes page. `src/lib/tiktok.ts:` `TIKTOK_SCOPES` | **Compliant** |
| `user.info.profile` is needed | TikTok's scopes page says this scope gives `profile_web_link`, `profile_deep_link`, `bio_description`, `is_verified`. Our only use is `username` (`src/lib/tiktok.ts:304-306`), and we do not use the other fields. TikTok's guidelines: "Only request permissions and features that your app needs." Either `username` comes from `user.info.basic`, or the scope is over-requested. | **Requires platform confirmation**; likely **over-scoped** as requested |
| `user.info.stats` gives the follower count | TikTok's scope description: "likes count, follower count, following count, and video count". `src/lib/tiktok.ts:306` | **Compliant** |
| `video.list` covers the list and query endpoints | TikTok's query page lists scope `video.list`. | **Compliant** |
| Video fields `view_count`, `like_count`, `comment_count`, `share_count` | TikTok's Video Object page: `view_count` (int64), `like_count`, `comment_count`, `share_count` (int32). Requested at `src/lib/tiktok.ts:45-46`. | **Compliant** |
| Page size and batch size | Query endpoint takes at most 20 `video_ids`; list endpoint `max_count` at most 20. `PAGE_SIZE = 20` at `src/lib/tiktok.ts:44`, guard at the query function. | **Compliant** |
| Rate limits | 600 requests a minute per endpoint for `user/info`, `video/query`, `video/list`. Our daily cadence is far below this. | **Compliant** |
| Demo must show every scope | TikTok guidelines: "All selected products and scopes must be clearly demonstrated in the video." | **Not implemented** (no video recorded) |

### YouTube (Google)

| Item | Evidence | Status |
|---|---|---|
| Scope `https://www.googleapis.com/auth/youtube.readonly` | `src/lib/youtube.ts:45` | **Compliant** |
| Scope classification (sensitive or restricted) and whether verification is needed | Google's sensitive-scope page says apps needing a sensitive or restricted scope must complete verification "unless your app's use qualifies for an exception" and the development or testing exception does not cover public launch. The pages read did not classify `youtube.readonly`. | **Requires platform confirmation**; verification **not implemented** |
| "A narrower scope isn't sufficient" | Google requires an explanation. Our claim is that `youtube.readonly` is the narrowest scope that gives a channel's statistics and video list. Not checked against the scope reference. | **Requires platform confirmation** |
| Security assessment | Google's user-data policy: sensitive or restricted scope apps "must pass an annual security assessment" depending on the API and the number of grants. Not known whether it applies. | **Requires platform confirmation** |

---

## 2. Implementation against the submission's claims (requirement 2)

Each line is a claim in [docs/app-review-submissions.md](app-review-submissions.md).

| Claim | Evidence | Status |
|---|---|---|
| "We only read; we never post, edit, delete or message." | All calls in the three modules are GETs or read-type POSTs. The only write-type calls are token exchange and revoke. `src/lib/tiktok.ts`, `src/lib/youtube.ts`, `src/lib/instagram.ts`. | **Compliant** |
| "We never read demographics." | No demographic metrics are requested (YouTube reads `id,snippet,statistics,contentDetails`; Instagram requests only the four metrics above). | **Compliant** |
| "We never read the text of comments." | No comment endpoint is called. YouTube reads `snippet` (titles and descriptions), not comment text. | **Compliant** |
| Instagram: "newest Reels from the last 90 days" | Code reads Reels from the newest 25 posts (`src/lib/social-reads.ts`, `recentInstagramReels`), and matches post links against the newest 50 posts. A Reel older than those windows is never read. | **Compliant** with a limit the submission should state |
| "We read a post's figures only if the post belongs to the connected account." | TikTok query returns only the connected account's videos. YouTube checks `snippet.channelId` against the connection (`src/lib/post-readings.ts` and `social-posts.ts`, `matchYoutubePosts`). Instagram checks the shortcode against the account's own media list (`matchInstagramPosts`). | **Compliant** |
| "Disconnect … we then delete the tokens." | `disconnectSocial` tries revoke, then deletes the connection row (`src/lib/social-actions.ts:65-83`). Revoke exists for TikTok (`src/lib/tiktok.ts:248`) and YouTube (`youtube.ts` revoke). For Instagram it is a no-op (`src/lib/instagram.ts:294-296`). | **Compliant** for TikTok and YouTube. **Not implemented** for Instagram: the submission must tell creators to also remove the app in Instagram settings, since Meta has no revoke endpoint we could confirm. |
| "Figures already read stay on record." | Post figures and audience checks are never deleted (section 3). | **Compliant** with the code, **Non-compliant** with Google's deletion rule (section 4). |
| "We keep the refresh token only so figures can be read again." | After a platform refuses a token, `mark_social_needs_reconnect` only sets `status = 'needs_reconnect'` (`supabase/migrations/20261211100000_social_connections.sql`, around line 235). The sealed tokens stay in `access_token_enc` and `refresh_token_enc`. | **Non-compliant**: a refused Google token is kept after the platform revoked it. |
| "Businesses … can see audience figures and whether views look low." | `viewer_sees_creator_details()` and the audience migrations. | **Compliant** with the code; **Non-compliant** with the platforms' sharing rules (section 6). |
| "A business sees post figures only for videos the creator submitted on that business's own hire." | `hire_post_figures()`, campaign results in `src/lib/campaign-results.ts`, CSV per campaign. | **Compliant** with the code; **Non-compliant** with the platforms' sharing rules (section 6). |
| Reviewer test: the Reel shows "Connected" figures on the results table. | Requires the Reel to be among the newest 50 posts and to return views. Views for Reels are "in development" at Meta. | **Requires platform confirmation**; the test must name a recent Reel. |
| "Personal Instagram accounts are refused" | Code returns `account_type_unsupported` (`src/lib/connect-instagram.ts`). | **Not re-verified this session** (per the Instagram design and tests) |

**Real-account testing.** None of the three connect flows, reads or revokes has run against the live platform. CLAUDE.md §4 says so for each platform, and the unit tests use fakes. Every "works" statement is **Not implemented** (untested) until the owner runs the full reviewer flow with real accounts.

---

## 3. Retention and deletion (requirement 3)

### 3.1 What we hold

| Data class | Where | Contents | Kept until | Notes |
|---|---|---|---|---|
| OAuth credentials | `social_connections.access_token_enc`, `refresh_token_enc` (`supabase/migrations/20261211100000_social_connections.sql:29-31`) | Sealed AES-256-GCM tokens | Disconnect (row deleted), profile deletion (cascade) | **Not deleted** when a platform refuses the token (`needs_reconnect`). Idle Instagram connections also keep the token until it expires; nothing removes them. |
| Account identifiers | `social_connections.external_id`, `handle`, `influencer_platforms.handle`, `verification_requests` | TikTok `open_id`, YouTube channel id, Instagram user id, usernames | Connection row: until disconnect. Verified handle: indefinitely | The verified handle remains after disconnect, by design (the badge stays). |
| Profile analytics | `audience_checks` (`supabase/migrations/20261204095900_audience_checks.sql`): `recent_views integer[]`, `median_views`, `follower_count`, handle, source, `checked_by` | Follower count and view counts of up to 10 recent posts, with no post ids | **Indefinitely.** Append-only trigger (`audience_checks_append_only`) rejects update and delete. | Cascade from the profile is blocked (section 3.4). |
| Campaign performance | `post_metric_snapshots` (`supabase/migrations/20261211100200_post_metric_snapshots.sql`): `post_id`, `url`, views, likes, comments, shares, `found`, `read_at` | Per post, per read | **Indefinitely.** Append-only trigger rejects update and delete. `engagement_id` `on delete restrict`. | No admin or user path can remove a row. Figures are shown to businesses (section 6). |
| Logs | `console.error` in the social modules | Error codes only | Platform log retention | Compliant: fixed text, no tokens (`youtube.ts` header). |

### 3.2 What happens on each event

| Event | What the code does | Platform requirement | Status |
|---|---|---|---|
| Creator disconnects | Revoke (TikTok, YouTube), delete the connection row. Figures kept. | TikTok: revoke on disconnect (no deletion rule found). Google: delete within 7 days of revocation, including data from the API. Meta: deletion on request. | **Non-compliant** for YouTube (figures kept). **Requires platform confirmation** for TikTok. |
| Creator removes our access at the platform (TikTok, Google, Instagram) | Nothing. We learn only on the next refresh, which sets `needs_reconnect` and keeps the tokens. Figures kept. | Google: delete within 7 days of revocation. | **Non-compliant** (Google). |
| Platform refuses a token (`needs_reconnect`) | Status set; tokens and figures kept. | Google: delete within 7 days. | **Non-compliant** (Google). |
| Creator asks us to delete their data | No process. The privacy page says to email `hello@pitchype.com` (`src/app/(marketing)/privacy/page.tsx:174-178`). Figures cannot be deleted by anyone. | Google: delete on request within 7 days. Meta: a deletion instructions URL, and the policy must explain how to ask. | **Not implemented** |
| Creator deletes their account | No product path. `docs/legal/README.md` item 12: "we have not built account deletion." A profile delete fails (section 3.4). | Meta and Google: deletion on request; TikTok: deletion on termination. | **Not implemented** and **Non-compliant** |
| Admin needs to correct a figure | Not possible: append-only. | None stated. | Design choice; a deletion path must bypass it. |

### 3.3 Meta's deletion requirements (from Meta's pages)

- An instructions URL is **mandatory**: "all apps must inform users in their privacy policy how to request deletion of their data."
- A deletion callback is **optional**. If built it must be HTTPS, listed in the app's "Data Deletion Request URL", return JSON with `url` and `confirmation_code`, and provide a status page.
- Failing this "may result in your callback being removed or your app being disabled."

**Status:** the privacy page has a generic sentence about asking us to delete data (`src/app/(marketing)/privacy/page.tsx:174-178`), with no description of the social data. The Connected accounts text that would describe it is removed from the live site (`docs/legal/connected-accounts.md`). **Non-compliant** until restored and made specific.

### 3.4 Deletion probe (run, not read)

I ran a probe against a throwaway local project that was reset from the repo's migrations (`supabase db reset` on the scratchpad project at port 55322), inside a transaction that was rolled back. Script: `/private/tmp/claude-502/s/788560504238/scratchpad/audit-probe.sql`.

- Inserting a profile and an audience check: succeeded.
- Deleting the audience check directly: rejected by `audience_checks_append_only`. Expected.
- Deleting the creator's profile (which cascades to `audience_checks`): **rejected** with `audience_checks_append_only`, from the cascade (`DELETE FROM ONLY public.audience_checks`).

So a creator who has ever had an audience check cannot have their profile deleted at all. Every admin-recorded check and every connected read creates one. This is a defect in the current migrations, regardless of the platform reviews. It needs a regression test (pgTAP) once fixed.

### 3.5 Other retention gaps

- No retention periods are set for any of this data (`docs/legal/README.md` item 12, `docs/TODO.md` §14/§18). Counsel must set them.
- `post_metric_snapshots.engagement_id` is `on delete restrict`. That is right for money records, but it means post figures and the hire can never be removed together.

---

## 4. Platform privacy, deletion, limited-use and API terms (requirement 4)

| Requirement | Source | Current state | Status |
|---|---|---|---|
| Privacy policy URL, terms URL, website URL in each app | All three dashboards | `https://pitchype.com/privacy` and `/terms` exist; the footer links to both (`src/components/landing/site-footer.tsx:65,70`). Dashboard values not inspected. | **Compliant** (pages exist); **Requires platform confirmation** (dashboard) |
| TikTok: privacy policy and terms visible on the website, not behind a menu, not a login page | TikTok guidelines | Footer links present. Pages must render with the Connected accounts text. | **Compliant** (links); **Non-compliant** until the text is restored |
| TikTok: complete disclosure of privacy practices to end users | TikTok developer terms III.2(c) | Connected accounts text is removed from the live site | **Non-compliant** until restored |
| Meta: deletion instructions in the privacy policy | Meta data-deletion page | Generic sentence only | **Non-compliant** |
| Google: privacy policy on the app's domain, linked on the consent screen | Google sensitive-scope page | Not checked in the consent screen | **Requires platform confirmation** |
| Google: Limited Use disclosure and use restrictions | Google user-data policy | Not in any live text | **Non-compliant** |
| Google: link to the Google permissions page in the privacy policy | YouTube developer policies III.A.2.i (as read by the research) | Draft says `myaccount.google.com/permissions`. Research says the policy names `security.google.com/settings/security/permissions`. | **Requires platform confirmation**; update the text to the URL the policy names |
| Google: deletion within 7 calendar days of revocation or a request | YouTube developer policies III.E.4.g (as read) | Not implemented | **Non-compliant** |
| Google: statistics may be kept if re-authorised every 30 days | YouTube developer policies (as read) | Not implemented; figures are kept indefinitely with no re-authorisation check | **Requires platform confirmation** whether our counts count as statistics; the safe reading is to delete |
| Google: API Services Terms (monitoring and audit) and compliance audit for a quota extension | YouTube API Services Terms section 6 | No audit planned | **Requires platform confirmation** (whether we need the audit before launch) |
| TikTok: deletion of TikTok data on termination of the developer relationship | TikTok developer terms section VI | No process | **Requires platform confirmation** (the controller-to-controller data sharing agreement was not read) |

---

## 5. YouTube quota (requirement 5)

**Unit costs** (Google's quota page): `channels.list` 1, `playlistItems.list` 1, `videos.list` 1; `search.list` 100. The default is **10,000 units a day** for all non-search endpoints, resets at midnight Pacific, and is "subject to change". A quota increase requires an API Compliance Audit.

**Calls in our code** (`src/lib/youtube.ts`, `src/lib/social-reads.ts`, `src/lib/social-posts.ts`):

- `search.list`: **not used** (no reference in `src/lib`).
- Audience read (Update figures, recheck, connect): `channels.list` (1) + `playlistItems.list` one page of 50 uploads (1) + `videos.list` with `fileDetails` for up to 50 ids (1) = **3 units**. Connect adds one `channels.list`, so about 4.
- Daily post read (`/api/cron/social-reads`): one `videos.list` batch per running hire that has at least one YouTube video link, covering up to 50 ids (1 unit). A refused token is retried once (up to 2 units). Token refresh is not quota.

**Estimate:** `daily units ≈ 3 × (YouTube creators who press Update figures that day) + (YouTube hires with video links read that day)`.

| Scenario | Units/day | Share of 10,000 |
|---|---|---|
| 300 creators update, 2,000 hires read | 2,900 | 29% |
| 1,000 creators update, 5,000 hires read | 8,000 | 80% |
| 2,000 creators update, 5,000 hires read | 11,000 | **over the limit** |

Two things follow. At launch scale the quota is not the constraint. Beyond about 2,000 active connections, the daily post reads and the "Update figures" button together exceed the default, and a quota increase needs the audit. The job reports a spent quota (`youtubeQuotaStopped`) and stops only YouTube for that run, which is correct (`src/lib/social-posts.ts`, `runSocialReads`). Nothing monitors the units used, so the owner would learn of exhaustion only from the job's answer.

**Status:** quota math **Compliant**; monitoring **Not implemented**; compliance audit **Requires platform confirmation**.

---

## 6. Analytics and business visibility (requirement 6)

### 6.1 Google / YouTube

- **Showing data to others.** "must not display or allow access to Authorized Data to anyone other than the authorizing user or agents expressly approved by that user." Businesses see YouTube view, like and comment counts (results table, CSV, "How it went") and audience flags. **Non-compliant** as built.
- **Aggregated data.** "Aggregated data must only be viewable by that content owner." The per-campaign totals ("How creators are doing", "How it went") are aggregated YouTube figures shown to businesses. **Non-compliant** as built.
- **Derived metrics.** "must not … access or use API Data to create new or derived data or metrics." The low-views flag (median views against follower count) and clicks per 1,000 followers (verified followers, which for YouTube come from the subscriber count) are derived metrics. Google allows scores only under an amendment, and only for an analytics use case on YouTube. **Non-compliant** as built; the amendment is unlikely to fit.

### 6.2 TikTok

- **Sharing.** Developer terms II.1: TikTok information "may only be made available to End Users on a personal, non-exclusive, non-sublicensable, non-transferrable basis." III.3(c): no use "for any commercial or unauthorized purpose" without TikTok's express written consent. Guidelines: "Don't share it with anyone without their proper consent." Showing a creator's views and follower count to a business is sharing with a third party for commercial use. **Non-compliant** unless TikTok gives written consent. **Requires platform confirmation.**
- **Profiles.** III.3(h) bars building "profiles, databases, or similar records on any individual". The per-creator audience checks and their flag may be read as a profile. **Requires platform confirmation.**

### 6.3 Meta / Instagram

- **Sharing.** Platform Terms 3.c: Platform Data may be shared only in the listed circumstances, which for us is "when a User expressly directs you to share or expressly consents". The connect screen authorises Pitchype, not businesses. A creator who submits a Reel as proof of work on a hire may be directing the sharing. A creator's audience figures shown to every business that could hire them are not clearly covered. **Non-compliant** for audience figures unless consent is recorded; **Requires platform confirmation** for the proof-of-work case.
- **Eligibility.** Platform Terms 3.a.ii: no processing of Platform Data "to make eligibility determinations about people", where eligibility means "determining whether to provide, deny, or take away a particular benefit". The `views_fit_only` switch (`supabase/migrations/20261204100400_campaign_views_fit_only.sql`) and `campaign_problems()` block a creator from applying to a campaign when their Instagram views are flagged. That denies a benefit (work) based on platform data. **Likely non-compliant. Requires platform confirmation.** This is the highest-risk item for Instagram.
- **Assessments.** Developer Policies 1.10: apps that provide "predictions, assessments, or similar outputs to the user" about "personal attributes" may not be allowed. The flag assesses a creator's audience. **Requires platform confirmation.**

### 6.4 What we can keep without a platform answer

- The flag is never public (`docs/TODO.md`, audience check design). Signed-out pages, share images and `llms.txt` show nothing new. **Compliant.**
- The copy avoids "fake" and "bought" (CLAUDE.md §5). Not re-checked this session.

---

## 7. Consistency of domain, redirects, environment and consent screens (requirement 7)

| Item | Evidence | Status |
|---|---|---|
| Production host | `SITE_URL` comes from `NEXT_PUBLIC_APP_URL`, default in `src/lib/site.ts:6-7`; `.env.example:12` sets `https://pitchype.com`. The hub domain is `pitchype.me` (`src/lib/hub-routing.ts`). | **Compliant** in the repo; **Requires platform confirmation** that production sets `NEXT_PUBLIC_APP_URL=https://pitchype.com` (not in the repo) |
| Redirect URIs | `${SITE_URL}/api/connect/{tiktok,youtube,instagram}/callback` (`src/lib/connect-tiktok.ts:31`, `connect-youtube.ts:34`, `connect-instagram.ts:40`). Matches `docs/app-review-submissions.md`. | **Compliant**. Each dev, staging and preview host needs its own registration at each platform. |
| Environment variable names | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `INSTAGRAM_CLIENT_ID`, `INSTAGRAM_CLIENT_SECRET`, `SOCIAL_TOKEN_KEY`. Same in code, `.env.example` and the submission. | **Compliant**. Note that `SOCIAL_TOKEN_KEY` is shared: rotating it breaks every connection. |
| Consent screens (Google OAuth, TikTok app, Meta app) | Dashboards, not in the repo | **Requires platform confirmation** |
| Reviewer test data | There is no `supabase/seed.sql` in the repo, so no reproducible reviewer creator, business, hire or test accounts. | **Not implemented** |
| Contact address | `hello@pitchype.com` (`src/lib/site.ts:22`), used in privacy and the submission | **Compliant** |
| Google permissions link | Draft uses `myaccount.google.com/permissions`; the policy names another URL (section 4) | **Requires platform confirmation** |

---

## 8. Real-account testing status

| Flow | Tested with a real account? | Status |
|---|---|---|
| TikTok connect, verify, read figures, post read, disconnect | No | Not implemented (untested) |
| YouTube connect, verify, read figures, post read, disconnect | No | Not implemented (untested) |
| Instagram connect (professional account), verify, read Reels, post read, disconnect | No | Not implemented (untested) |
| Profile deletion | Tested locally: **fails** (section 3.4) | Non-compliant |
| Full reviewer flow for any platform | No | Not implemented |

---

## 9. Proposed changes

### 9.1 Blocking: needs your decision first

1. **Business visibility of connected figures** (sections 6.1-6.3). Options:
   - (a) YouTube: show no YouTube-derived figure to a business. Creators and admins only. This is the only option that clearly meets the YouTube policy without asking Google.
   - (b) TikTok and Instagram: keep proof-of-work figures for the hire's business only, with a recorded creator consent per hire. Get TikTok's written consent for any broader sharing.
   - (c) Remove the low-views gate from applying (`campaign_problems()`, `views_fit_only`) for Meta and TikTok data, and keep it as information for businesses only, pending Meta's answer.
   - My recommendation: (a), (b), and (c) until Meta and TikTok answer. This changes product behaviour, but the owner's rule is that a compliance change may do so.
2. **Clicks per 1,000 followers** uses verified follower counts that can come from YouTube. Either exclude YouTube-sourced counts or hide the figure on YouTube-only creators. (Decision.)

**Status (2026-12-14): built as recommended, with one difference in (b).** Migration `20261214200000_connected_figures_sharing.sql`, pgTAP `connected_figures_sharing.test.sql`.
- (a) No YouTube-derived figure reaches a business: post figures, audience checks and flags, verified counts and clicks per 1,000 followers are masked in the database (`api_figures_visible()`, `creator_platform_status_shown`). The creator and admins still see them.
- (b) Consent is a switch on the creator's connection (`social_connections.sharing_consent_at`, off by default, set on the Platforms tab) rather than one consent per hire, and a business sees the figures only if it also has an application from that creator (submitted, shortlisted or approved). The result is narrower than "any business", simpler than a per-hire record, and the creator can withdraw at once. Figures an admin recorded from a bio-code check are not API data and are unchanged. TikTok's written consent for broader sharing is still to be asked.
- (c) The views flag is information only: `views_fit_only` is gone from the builder and from `campaign_problems()`, so a flagged creator can apply to anything. Businesses can still hide flagged creators in search, but only where they can see the flag.
- Clicks per 1,000 followers gives no rate when any verified count is hidden from the reader, rather than a partial one.
- Still open: eligibility (a campaign's minimum followers, verified only) reads platform-derived counts for the creator and shows the business only pass or fail; Meta's answer is needed (docs/TODO.md §19). Creators who connected before this change start with sharing off; they have not been told yet.

### 9.2 Blocking: code and database

3. **Make deletion possible.** A migration that adds a controlled deletion function, `delete_creator_social_data(creator uuid, reason text)` (security definer, owner-run, one `moderation_events` row with counts and no figures), that removes that creator's `audience_checks`, `post_metric_snapshots` for their hires, `social_connections`, and then allows the profile delete. Append-only triggers need a documented bypass for this one function only. Add a pgTAP test for the profile delete that currently fails.
4. **YouTube revocation and disconnect.** On disconnect, and when a refresh is refused (`invalid_grant`), delete YouTube-sourced rows (`audience_checks` where `platform = 'youtube'`, `post_metric_snapshots` where `platform = 'youtube'`) within 7 days. Schedule the cleanup in the daily job. Counsel to confirm the statistics reading.
5. **Delete sealed tokens on `needs_reconnect`.** Change `mark_social_needs_reconnect` to null `access_token_enc` and `refresh_token_enc` when a refusal is confirmed. Add a test.
6. **Deletion requests.** A documented runbook (email, identity check, deletion through function 3, confirmation to the person), and a log entry. An admin screen is optional for the first version.
7. **Instagram idle connections.** Remove the stored token when it expires, not only when read.

### 9.3 Blocking: legal and privacy text

8. Restore the Connected accounts text (`docs/legal/connected-accounts.md`) to `/privacy` and `/terms`, with:
   - a specific Instagram section (what we read, how to remove access at Instagram, how to request deletion);
   - a Limited Use statement for Google data;
   - the Google permissions URL the policy names;
   - the retention periods counsel sets (section 3.5);
   - what businesses can see, matching section 9.1.
   Counsel must review this. It is not a dev task alone.

### 9.4 Submission document (after 9.1-9.3)

9. Correct the submission text to match:
   - Instagram: Advanced Access and Business Verification are needed for real creators; per-permission screencasts; the "newest posts" limit; how to remove access at Instagram.
   - TikTok: drop `user.info.profile` if `username` comes from `user.info.basic`; the demo must show every kept scope.
   - Google: verification, the security-assessment question, the quota and audit plan, the Limited Use text.
   - Reviewer flows: name the recent Reel; provide seeded test accounts (section 7).
   - Do not claim a flow works until it has run with real accounts.

### 9.5 Owner checks (no code)

10. Confirm each "Requires platform confirmation" item in the dashboards or with the platforms (Meta: `instagram_business_manage_insights`, `views` for Reels, Advanced Access, Business Verification, eligibility and sharing; TikTok: `username` scope, written consent, deletion terms, `video.list` for query; Google: classification of `youtube.readonly`, verification, security assessment, audit).
11. Set the production `NEXT_PUBLIC_APP_URL` and register each host's redirect URIs.
12. Run every flow in section 8 with real accounts, on a staging host, before any reviewer sees it.

### 9.6 Not blocking

13. Log quota units used per run so exhaustion is visible before it happens (section 5).
14. Document the `SOCIAL_TOKEN_KEY` rotation procedure.

---

## 10. Sources

Research was done by reading the pages below (fetched 2026-12-13). Quotes come from those copies. Where the research notes a paraphrase, it is marked; check any quote against the live page before relying on it.

- Meta, Instagram app review: <https://developers.facebook.com/docs/instagram-platform/app-review>
- Meta, Instagram platform overview: <https://developers.facebook.com/docs/instagram-platform/overview>
- Meta, insights reference: <https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/insights>
- Meta, Platform Terms: <https://developers.facebook.com/terms/> and <https://developers.facebook.com/policy/>
- Meta, Developer Policies: <https://developers.facebook.com/devpolicy/>
- Meta, data deletion callback: <https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback>
- TikTok, Login Kit for web: <https://developers.tiktok.com/doc/login-kit-web>
- TikTok, scopes: <https://developers.tiktok.com/doc/tiktok-api-scopes>
- TikTok, video query: <https://developers.tiktok.com/docs/en/tiktok-api-v2-video-query>
- TikTok, video object: <https://developers.tiktok.com/doc/tiktok-api-v2-video-object>
- TikTok, video list: <https://developers.tiktok.com/doc/tiktok-api-v2-video-list>
- TikTok, app review guidelines: <https://developers.tiktok.com/docs/en/app-review-guidelines>
- TikTok, developer guidelines: <https://developers.tiktok.com/docs/en/our-guidelines-developer-guidelines>
- TikTok, developer terms: <https://www.tiktok.com/legal/page/global/tik-tok-developer-terms-of-service/en>
- TikTok, rate limits: <https://developers.tiktok.com/docs/en/tiktok-api-v2-rate-limit>
- TikTok, revoke: <https://developers.tiktok.com/docs/en/oauth-revoke-a-user-access-token>
- TikTok, token management: <https://developers.tiktok.com/doc/oauth-user-access-token-management>
- Google, YouTube API Services developer policies: <https://developers.google.com/youtube/terms/developer-policies>
- Google, derived metrics policy: <https://developers.google.com/youtube/terms/derived-metrics-policy>
- Google, API Services Terms: <https://developers.google.com/youtube/terms/api-services-terms-of-service>
- Google, API user data policy (Limited Use): <https://developers.google.com/terms/api-services-user-data-policy>
- Google, quota cost: <https://developers.google.com/youtube/v3/determine_quota_cost>
- Google, quota: <https://developers.google.com/youtube/v3/getting-started#quota>
- Google, sensitive scope verification: <https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification>
- Google, server-side web apps (revoke): <https://developers.google.com/youtube/v3/guides/auth/server-side-web-apps>

**Not read:** Google's scope reference (classification of `youtube.readonly`), TikTok's controller-to-controller data sharing agreement, Meta's Business Verification requirements page, TikTok's Display API guidelines (404), and TikTok's Developer Policy Center (401).

---

## 11. Not re-verified in this audit

- Token refresh and rotation code (`src/lib/social-tokens.ts`): rotation of TikTok's refresh token and the Google refresh-token rule were taken from the design docs, not from the code.
- `account_type_unsupported` in `src/lib/connect-instagram.ts`.
- The consent-screen, app-dashboard and production environment settings.
- The privacy and terms pages' rendering at 390px.
