# Instagram connect (piece 3 of the audience check)

Date: 2026-12-13. Status: built 2026-12-13 (plan `docs/superpowers/plans/2026-12-13-instagram-connect.md`); approved by the owner the same day. Nothing has run against Meta; see "As built" at the end for where the build differs from this design. Builds on the audience check (`docs/superpowers/specs/2026-11-27-audience-check-design.md`), the TikTok connect (`docs/superpowers/specs/2026-12-11-social-connect-design.md`) and the YouTube connect (`docs/superpowers/specs/2026-12-12-youtube-connect-design.md`). Same rules, same shared figures, same verification by connecting.

## Intent

A creator connects an Instagram professional account (Business or Creator) so Pitchype can read the follower count, the views of recent Reels, and the figures of the posts they submit on a hire. Instagram is the third platform on the same connect card pattern, so the audience check covers the three platforms creators use most.

## Decisions (owner, 2026-12-13)

- **Option A: Instagram Login.** The creator signs in with Instagram directly. No Facebook Page is needed. (Option B, Facebook Login for Business, needs a linked Page and Advanced Access; rejected for now.)

## Goals

- Connect for a professional account only (Business or Creator). A personal account is refused with plain words: "Instagram needs a professional account. Switch in Instagram settings, then try again."
- Verify the handle by connecting, exactly as TikTok and YouTube do: the account's username must match the handle on the profile, case and a leading `@` ignored.
- Audience read: follower count and the views of up to 10 Reels from the last 90 days (the format the audience check already names for Instagram).
- Post figures: the submitted Instagram links on a hire, read from the creator's own account.
- Read-only. Scope is `instagram_business_basic` plus `instagram_business_manage_insights`, the two scopes the insights reference names. Pitchype can't post or message.

## Non-goals

- No personal accounts, no Facebook Page linking, no Instagram Graph features beyond the reads above.
- No stories (their insights last 24 hours only, so they can't support a checked count).
- No change to money, hires, review clocks or wallets. Nothing here touches them.
- No display of figures to creators beyond the existing "Read from your account" line under each link, as with TikTok and YouTube.

## Facts confirmed (Meta docs, read 2026-12-13)

- Hosts: `graph.instagram.com` for Instagram Login.
- Scopes for insights: `instagram_business_basic`, `instagram_business_manage_insights`.
- Reels metrics available: `views`, `reach`, `likes`, `comments`, `shares`, `saved`, `reposts`, `total_interactions`, `ig_reels_avg_watch_time`. `impressions` is deprecated for media created after 2 July 2024; do not use it.
- `followers_count` is a field on the Instagram user node (the professional account's followers), and is what the audience read uses.
- Token lifetimes: a short-lived token (about 1 hour) from sign-in; a long-lived token (about 60 days) from the exchange. The refresh behaviour and the exact endpoints were **not** confirmed; see "Unknowns".

## Unknowns (must be confirmed with a real account before launch)

1. **Exact endpoints and the refresh call** for the long-lived token. The reference page did not state them. Build against the current Instagram Login docs, not from memory.
2. **`views` is marked "in development"** on Reels, and `reach` is "estimated". If `views` is unavailable for a creator, the audience read is "unavailable" and writes nothing (fail safe). This is the same rule as YouTube's `fileDetails`.
3. **Whether `followers_count` needs a scope beyond the two above.** Assume `instagram_business_basic` covers it until a real account says otherwise.
4. **Sign-in with a personal account** must return a clear refusal, not a stored connection. Confirm the API's answer when a personal account signs in.

These go in `docs/TODO.md` §18 as owner checks, the same way the YouTube unknowns are listed.

## How it is built

Follows the YouTube design section by section, with these platform specifics:

- **Connect:** `/api/connect/instagram/start` → Instagram's authorize page → `/api/connect/instagram/callback`. `state` and no PKCE unless Instagram requires it (to confirm). The cookie is `pit_instagram_connect`, 10 minutes, as for the others.
- **Tokens:** sealed with AES-256-GCM in `social_connections` (`platform = 'instagram'`, extending the check constraint). Refreshed when under 5 minutes remain. A refused refresh marks `needs_reconnect` only if the refused token is still the stored one, as TikTok and YouTube do.
- **Verification by connecting:** a matching username verifies the handle with the followers count read, through `save_social_connection()` and `verify_by_connection()` (the same functions, one more platform value). One verified account per handle still holds.
- **Audience read:** `recentQualifyingInstagramViews` counts Reels only, from the newest 25 media in the last 90 days, the 10 newest that are Reels. Views the same way the other platforms do: a Reel with no `views` value is left out, never counted as zero.
- **Post figures:** an Instagram link on a hire is `instagram.com/reel/<shortcode>/` or `instagram.com/p/<shortcode>/`. The creator's own media listing returns the permalink, so the matcher compares shortcodes. A media item the creator's token returns is their own; another account's media is never counted and never a miss. A media the account no longer returns (deleted, or the account made it private) is a miss, as on YouTube.
- **Hidden counts:** `likes`, `comments`, `shares` and `saved` may be unavailable on some media; null, never zero. `shares` and `saved` are optional (not shared by YouTube), so the generic figure row accepts nulls the same way.
- **Shared code:** platform names come from `PLATFORM_RULES` (the label map added on 2026-12-12). Instagram's label is "Instagram" there, with no new copy map.
- **Figures in the results table:** `allRead()` and the "Not shared" and "at least" rules apply unchanged. Instagram has no separate share total beyond what its own readings report.

## Files (expected)

- Create: `src/lib/instagram.ts` (the only file that calls Instagram: authorize URL, token exchange, refresh, `fetchAccount`, `listMedia`, `fetchInsights`).
- Create: `src/lib/connect-instagram.ts`, `src/app/api/connect/instagram/start/route.ts`, `src/app/api/connect/instagram/callback/route.ts`.
- Modify: `src/lib/social-*` and `src/lib/post-readings.ts` and `src/lib/social-links.ts` (add the Instagram link form), `src/lib/db/social*.ts`, the profile Platforms tab, and `docs/PROVIDERS.md`, `docs/TODO.md` §18, `CLAUDE.md`.
- Migration: one new migration widening the platform check on `social_connections`, `social_figures` (or the post-figures table) and `verification_requests.source` if needed. Named `2026121…`. Never edit an applied migration.

## Tests that matter

- A personal account signing in is refused, and no connection row is written.
- A username that differs from the profile handle gives `account_mismatch` and writes nothing.
- An Instagram link to another account's media is unmatched, never a miss.
- A media the creator's token no longer returns writes a miss, with no counts.
- A Reel with no `views` value is left out of the audience read, not counted as zero; a read with fewer than 5 Reels never replaces a `low_views` flag.
- A failed refresh of a token the storage no longer holds marks nothing.
- A null `likes` on a found row is stored as null and shows "Not shared".

## Open for the owner

- Approve the decisions and the unknowns list above. The unknowns need a real Instagram professional account and a Meta app in development mode before launch; they can't be settled by reading docs.
- Meta app setup (owner step): create the Meta app, add the Instagram Login product, set the redirect URL, and submit for App Review and Business Verification. Until the review passes, only test users can connect.

## As built (2026-12-13)

Built on branch `social-connect`; migration `20261213200000_instagram_connect.sql` (only the platform check on `social_connections` needed widening: the figure functions already take the platform as an argument). The unknowns above are all still open; `src/lib/instagram.ts` lists them and `docs/TODO.md` §18 holds the owner checks. Deviations from the design:

- **Refresh lead is 7 days, not 5 minutes.** Instagram has no refresh token: the long-lived token is refreshed with itself, only while unexpired and at least 24 hours old, so a 5-minute lead would let most tokens expire unused. `REFRESH_LEAD_MS.instagram` is 7 days; a stored expiry is clamped to 60 days; a token under a day old is never refreshed; and if the refresh fails for a non-refusal while the stored token is unexpired, that token is used for the read (Instagram only). A token that expired unused is `refresh_expired`, a refused refresh `refresh_refused`. Idle connections are not swept (TODO).
- **A Reel is the `REELS` product type field or a `/reel/` permalink,** not the field alone: Meta documents `media_product_type` for Facebook Login only, so requesting it could reject the whole call. The audience read looks at the newest 25 posts and counts the 10 newest Reels from the last 90 days.
- **Partial insights in the audience read.** A Reel whose insights are permission-denied is left out; `missing_scope` is raised only when every Reel is denied. A check is written only when at least half of the Reels asked about have views, otherwise the read is `unavailable` (a creator whose Reels Meta won't give insights for is not read as having few views).
- **Misses are sent as `found: false`.** The service role cannot read `post_metric_snapshots`, so a link absent from a complete media list is sent as a miss and the database drops a miss for a post it never found, as for YouTube. Completeness is judged on what Graph returned: fewer than 50 items, none skipped as malformed and none with an unreadable link (a permalink no shortcode can be taken from, which stays in the list). A full list, or one with such an item, is incomplete and records nothing.
- **Ownership is the media list.** A link counts only if its shortcode is in the creator's newest 50 posts; the link's host must be `instagram.com` or `www.instagram.com` over https, checked before the shortcode is taken, and `/tv/` links are read as well as `/reel/` and `/p/`.
- **The profile card has Instagram-specific words beyond this design:** when the profile's Instagram handle is unverified (for example after the creator changes the handle on their profile) the card shows its own line and a Reconnect Instagram link instead of the bio-code advice; an account renamed at Instagram leaves the profile handle verified, so it shows only as the read-failure notice after "Update figures" (`not_verified`), and an Instagram card is not shown when the profile has no Instagram handle (TikTok and YouTube still show "add your handle").
- **Permissions in the token answer.** If Meta's token answer lists none, the connection proceeds as if both were granted; if it lists them, both are required.
