# Connected social accounts and campaign analytics

Status: design, proposed 2026-12-11, awaiting the owner's approval. Covers
pieces 2 and 3 of the audience check (`2026-11-27-audience-check-design.md`
§2) and the connected-results item in `docs/TODO.md` §22. Owner decisions are
marked **(owner)**; everything else is a proposal, marked **(my call)**.

## 1. Why

Two things need numbers that only the platform can give us reliably:

- **Audience checks.** A business can't tell a real audience from bought
  followers. Admin-entered figures are a stopgap. A creator who signs in with
  TikTok lets us read their follower count and recent video views directly.
- **Campaign results.** Today a creator reports their own figures at
  checkpoints and in the final submission (`src/lib/campaign-results.ts`),
  labelled self-reported. With a connected account we can read the views and
  likes of the posts they actually made for the campaign.

Success: a creator connects in a few taps; a business sees "Connected ·
updated 2 days ago" beside a post's views on the results table; an unconnected
creator is treated exactly as today.

## 2. Goals, non-goals, anti-goals

**Goals**
- Creators connect TikTok through its official sign-in, optionally, from their
  own profile editor, and can disconnect at any time.
- A connected read is saved as an audience check (source `connected`), so the
  existing flag, filter, cut-offs and recheck rules apply unchanged.
- Campaign results show per-post views, likes, comments and shares for the
  links a creator submitted for a hire, taken from the connected account.
- Post figures are saved as snapshots over time, append-only, and the latest
  one counts.

**Non-goals (this design)**
- YouTube and Instagram (their own designs, after TikTok is live and reviewed).
- X. It stays admin-recorded.
- Pulling a creator's whole post history. For campaign analytics, only posts a
  creator submitted for a hire are read **(owner)**. Audience checks are
  separate: they read the account's recent public videos, submitted or not, and
  keep only view counts (§5.3).
- Connected figures for businesses to see before a hire, beyond the audience
  check that already exists.
- Anything involving money. Snapshots and checks never change a ledger, an
  escrow, a wallet or a hire's status.
- Track record by clicks (piece 4).

**Anti-goals (a failure even if it works)**
- Reading a post we can't prove the creator owns. A link is never trusted on
  its own; the post must appear in the connected account's own video list.
- Showing connected figures publicly, on signed-out pages, share images or
  `llms.txt`. Figures reach businesses and admins only, like today's.
- Holding a creator's login after they disconnect.
- Scraping. Official APIs only (`creator-directory-decisions.md` §1).

## 3. Constraints

- CLAUDE.md §2a: the platform SDK-free business logic; one boundary file
  `src/lib/tiktok.ts` that is the only code calling TikTok; `docs/PROVIDERS.md`
  updated in the same change.
- CLAUDE.md §7: RLS on every new table, default deny; service-role access only
  through `src/lib/db/social.ts`; no tokens in logs or errors; secrets in env
  vars only.
- CLAUDE.md §2: no OAuth framework, no new dependency. Encryption uses
  `node:crypto` (the same approach as `identity-crypto.ts`).
- Plain functions in `src/lib/db/<domain>.ts`; database functions for every
  write; migrations are new files.
- TikTok review: the demo video must show every requested scope in use. So the
  connect flow must work in the sandbox before submission.
- Mobile first (390px) and the design-system tokens (CLAUDE.md §4a).

## 4. Approaches

- **A. Connect to TikTok ourselves (chosen, owner).** Already decided in the
  audience check design. No monthly fee, no third company holding creator data,
  full control of what we read. Cost: an app review and a maintained
  integration.
- **B. Creator-data provider (Phyllo or InsightIQ).** Faster to first data if
  reviews stall; a monthly fee; creator data held by another company; replacing
  it later means reconnecting every creator. Kept as the fallback if TikTok's
  review is delayed past the point we can wait. Not built now.

## 5. How it works

### 5.1 Connecting

- Where: a "Connected accounts" card on the profile's Platforms tab
  (`/profile#platforms`), beside the handle. One button per platform:
  "Connect TikTok" or, when connected, "Connected as @handle · Disconnect".
- Flow (`/api/connect/tiktok/start` and `/callback`, on the main domain):
  1. Start: create a random `state` and a PKCE verifier; keep both in an
     httpOnly, `SameSite=Lax`, 10-minute cookie; redirect to TikTok's sign-in
     asking for `user.info.basic`, `user.info.stats` and `video.list`.
  2. Callback: check `state` matches the cookie (else refuse and redirect with
     a neutral message); exchange the code on the server with the verifier;
     read the account; store the tokens; redirect back to the profile.
- What the creator sees on TikTok's screen is TikTok's. If they decline stats,
  we still store the account but record which scopes were granted, and show
  "Connected, but TikTok didn't share follower and view figures" (**my call**:
  basic connection is kept so a later reconnect with stats is one tap).
- One TikTok account per creator handle, and one creator per TikTok account:
  a TikTok account already connected to another Pitchype account is refused
  with a neutral message (the same rule as one verified account per handle).
- Connecting is optional and never required to apply or hire. A creator who
  connects a TikTok account that matches their verified TikTok handle gets the
  connected check; a different account is refused.
- Disconnecting deletes the stored tokens at once. It keeps the figures
  already saved (they are records of what was read), and the creator's
  platform returns to whatever its latest admin or connected check says
  (**my call**).

### 5.2 Storing the connection

New table `social_accounts` (one row per creator platform):

- `user_id`, `platform` (`tiktok` for now), `external_user_id`, `handle`,
  `scopes` (what was granted), `status` (`connected`, `needs_reconnect`,
  `disconnected`), `connected_at`, `last_read_at`, `last_error` (a short code,
  never a provider message that could carry tokens).
- Tokens: `access_token_enc`, `refresh_token_enc`, `access_expires_at`,
  `refresh_expires_at`. Encrypted with AES-256-GCM using `SOCIAL_TOKEN_KEY`
  (32 bytes, base64; `openssl rand -base64 32`; keep a copy, like
  `IDENTITY_FINGERPRINT_KEY`). A random nonce per value; the stored value holds
  the nonce, ciphertext and auth tag.
- RLS: deny all direct access from `anon` and `authenticated`. Creators read
  their own row's status through a function that never returns tokens. Only
  `src/lib/db/social.ts` (service role) reads or writes the tokens.
- Refresh: before each read, if the access token has under 5 minutes left,
  refresh it and store the new pair. If the refresh token has expired, or
  TikTok refuses the refresh, set `needs_reconnect`, tell the creator once
  (`social_needs_reconnect`, emailed `always`, since it stops checks), and
  stop calling TikTok for that account.

### 5.3 Audience checks from a connected account

- A read calls TikTok for the account's follower count (`user.info.stats`) and
  the views of its most recent public videos (`video.list`), using the same
  rule as today: the 10 most recent videos from the last 90 days, one format
  (TikTok videos). Fewer than 5 is "not enough recent posts".
- The read writes an `audience_checks` row with `source = 'connected'` through
  `write_audience_check()` (the constraint in `20261204095900` widens from
  `admin` to allow `connected`, in a new migration). The check's handle is the
  connected account's handle, which must equal the creator's verified TikTok
  handle, so a check follows the handle rule already in the design.
- A recheck request on a connected platform reads at once and answers the
  request (the design's "a recheck on a connected platform fetches at once").
- Reads happen on demand (the creator presses "Update figures", at most once
  per 24 hours per platform, **my call**) and when a recheck is requested. A
  daily job is not needed for audience checks.

### 5.4 Campaign analytics: the posts a creator submitted

**(owner) Only posts the creator submits for a campaign are read.**

- Which links count: the links a creator submits for a hire, in the final
  submission (`submissions.links`) and as checkpoint content links
  (`checkpoint_evidence`). Links to other sites are ignored.
- Ownership: for each TikTok link, take the video ID from the URL
  (`tiktok.com/@<handle>/video/<id>`). The link is matched only if that ID is
  in the connected account's own video list (`video.list`). A link that doesn't
  match is shown as "Not matched to your connected account" and never read
  further. Short links (`vt.tiktok.com`) are not resolved in this version
  (**my call**: resolving them means fetching arbitrary pages); the creator is
  told to paste the full link.
- Reading: the video's views, likes, comments and shares, from the account's
  video list (or the query for those IDs, whichever TikTok's current API
  provides, confirmed at build time).
- Storage: `post_metric_snapshots` (append-only, `reject_change` like
  `audience_checks`): `engagement_id`, `platform`, `post_id`, `url`, `views`,
  `likes`, `comments`, `shares`, `read_at`, `source` (`connected`). No caption,
  no thumbnail, no other video. Latest per post counts; nothing is added up
  over time.
- When: a read is queued right after a submission or checkpoint evidence is
  saved (in `after()`, so a failure never fails the action), then the daily
  `review-deadlines` pass (or a new `/api/cron/social-reads` route with the
  existing `CRON_SECRET`, **my call**: its own route keeps the review job
  simple) reads every hire still `in_progress`, `submitted` or `denied` once a
  day. It stops once the hire settles or is refunded.
- Where it shows: the business's campaign results table
  (`/business/campaigns/[id]`, "How creators are doing") and the hire page.
  A connected figure reads "Connected · read <time ago>" and supersedes the
  creator's self-reported figure for the same post. Self-reported figures
  remain for every other link. The admin's dispute and money pages are
  unchanged.
- The results CSV (`/business/campaigns/[id]/results.csv`) gains a `source`
  column (`connected` or `self-reported`).

### 5.5 What the creator sees

- Their Platforms tab: connection status, scopes, last read, "Update
  figures", "Disconnect".
- On a hire: each submitted link with "Read from your account" or "Not matched
  to your connected account", and when it was last read.

## 6. Tests (what would hurt if it broke)

pgTAP:
- `social_accounts` is unreadable directly by `anon` and `authenticated`, and
  no function returns the token columns.
- A TikTok account already connected to another creator is refused.
- `post_metric_snapshots` is append-only.
- `write_audience_check` accepts `connected` only from the server role.
- A snapshot can be written only for a hire the creator is on, for a link in
  its submissions or evidence.

Vitest:
- AES-GCM round trip; a changed ciphertext or a wrong key fails.
- `state` check: a missing, reused or mismatched state is refused.
- Video ID parsing from TikTok URLs: the canonical form matches; short links,
  other domains and malformed URLs don't.
- The scope handling: stats declined still saves the connection and shows the
  right words.
- Refresh decisions: refresh when under 5 minutes; `needs_reconnect` when the
  refresh token is gone.
- Errors never contain a token (a test that the error text is masked).

Not testable here: the real TikTok flow, until the sandbox works and the app is
reviewed. Say so in the PR.

## 7. Left to the builder

- Table and function names, the exact profile card layout, and the copy.
- The exact TikTok endpoints and field names (checked against TikTok's docs at
  build time; the scope names above come from TikTok's scope list).
- Whether the callback route runs on the Node runtime (it must, for `node:crypto`
  and `fetch`).

## 8. My calls, for the owner to check

- Connecting is optional; unconnected creators keep today's figures and flags.
- Stats declined still keeps the connection.
- Disconnect deletes tokens and keeps saved figures.
- Reads on demand at most once a day per platform, plus the recheck; campaign
  reads daily until the hire settles.
- Short TikTok links are not resolved; creators paste the full link.
- A separate `social-reads` cron route (or the review job; the builder picks
  whichever keeps the review job simple, and says which).
- A notice when a connection needs reconnecting (always emailed, since it
  stops checks).

## 9. Before any code

Owner tasks that gate the work (`docs/TODO.md` §18 already lists the first):

1. Create the TikTok app; enable Login Kit and the three scopes; set the callback
   on `pitchype.com`; start the app review (the demo video needs the flow).
2. Publish the privacy policy, terms and a data-deletion page covering connected
   accounts.
3. Generate `SOCIAL_TOKEN_KEY` and add `TIKTOK_CLIENT_KEY` and
   `TIKTOK_CLIENT_SECRET` to the environments (server only; `.env.example` gets
   the names).

## 10. Amendments at pre-flight (2026-12-11)

Checked against TikTok's docs before building:

- **A fourth scope, `user.info.profile`.** TikTok returns `username` only under
  it, and §5.1 needs the username to match the verified handle. The app review
  must include all four.
- **Ownership uses TikTok's query-by-ID endpoint** (`/v2/video/query/`), which
  verifies the videos belong to the signed-in account. No limit on how old a
  submitted video can be.
- **Refresh tokens rotate**, so a refused refresh re-reads the stored token
  before a connection is marked `needs_reconnect`.
- **Campaign totals:** self-reported figures are per platform, not per link, so
  connected TikTok figures replace the self-reported TikTok figures only when
  every TikTok link on the hire was read.
- **TikTok web redirect URIs must be https**, so the sign-in can't be tried on
  localhost.
