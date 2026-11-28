# Audience check: helping businesses spot creators whose audience isn't real

Status: design, piece 1 of 4 (2026-11-27). Owner decisions are marked
**(owner)**; everything else is a proposal made while designing and can be
changed.

## 1. Why

A business choosing creators can't tell a real audience from a bought one.
Example from the owner: a TikTok creator with 7,394 followers, about 10K
likes in total, and 200–300 views per video. Only about 3% of the
"followers" ever watch, which points to bought followers. Today Pitchype
shows only a follower range (self-reported, or one count an admin saw at
verification), so this creator looks the same as a creator whose 7,000
followers really watch.

Engagement rate was dropped in Stage 4 because a figure the creator types in
can't be trusted (`docs/campaign-spec-decisions.md` §2). That is still the
core problem: a check is only as good as where its numbers come from.
Scraping TikTok or Instagram stays ruled out
(`docs/creator-directory-decisions.md` §1).

**Success:** a business can see, on the creator's profile, search card and
application, whether that creator's recent posts get views in line with
their audience size, can hide the ones that don't, and can make it a
campaign requirement. A creator who is flagged wrongly can get rechecked.

## 2. The whole plan, in four pieces (owner)

Numbers come from three places **(owner)**:

1. **Connected accounts (main source, later).** The creator signs in with the
   platform's official login, and Pitchype reads followers and recent posts'
   views. Built by connecting to each platform ourselves (owner chose this
   over a creator-data service such as Phyllo/InsightIQ): TikTok first
   (`user.info.stats`, `video.list`), then YouTube, then Instagram
   (professional accounts only). Each platform gets one boundary file like
   `src/lib/paystack.ts` and an entry in `docs/PROVIDERS.md`.
2. **Admin checks (stopgap, now).** An admin looks at the creator's public
   profile and records the figures by hand.
3. **Pitchype's own track record (later).** Clicks per 1,000 followers on
   settled pay-per-click hires, measured by us with bots filtered.

Build order:

| Piece | What | When |
|---|---|---|
| 1 | Admin-recorded figures, the flag, the filter, recheck, the campaign switch | **This document** |
| 2 | TikTok connect (TikTok app review can start in parallel with piece 1) | Own design |
| 3 | YouTube connect, then Instagram connect | Own design |
| 4 | Clicks per 1,000 followers on profiles | Own design |

Pieces 2–4 feed the same figures and the same flag that piece 1 builds; a
connected account is just another source of a check.

## 3. Goals, non-goals, anti-goals

**Goals (piece 1)**
- Record, per creator platform, the follower count and recent posts' views,
  with who checked and when.
- Show businesses and admins the median views and views as a share of
  followers, with the source and date.
- Flag a platform whose views are far below its audience size, in neutral
  words, and let businesses filter flagged creators out.
- Let a campaign require "views fit the audience" (off by default).
- Let a creator see their own flag and ask for a recheck.

**Non-goals**
- Connecting accounts (pieces 2 and 3), track record by clicks (piece 4).
- Likes, comments, shares, saves or "engagement rate". Lifetime like totals
  are noisy and not comparable; views of recent posts are the signal. Can be
  added later from connected accounts.
- A score or grade (owner chose facts plus a flag over a grade).
- Star ratings or business reviews of creators.
- Checking checkpoint analytics figures: they're typed in by the creator and
  unchecked, so they would reintroduce the trust problem.

**Anti-goals (failure even if it works)**
- Calling anyone "fake", "bought" or "fraudulent". We can show a gap; we
  can't prove why. Wording is always "Views are low for this audience size".
- Showing the flag publicly. The public directory, share images, `llms.txt`
  and signed-out pages never show it: a public label could do real harm to a
  person's reputation.
- A creator flagged with no way out. Every flag shows why and offers a
  recheck.
- Shutting out creators who simply haven't been checked yet.
- Inventing a "normal" figure. The cut-off is set by an admin from real
  checks, not hard-coded from a guess.

## 4. Approaches considered (for the connections)

- **A. Connect to each platform ourselves (chosen, owner).** No monthly bill,
  no extra company holding creator data, fits §2a. Costs: three app reviews
  and three integrations; a creator can grant basic profile access and
  decline stats, so the code handles missing scopes.
- **B. Creator-data service (Phyllo / InsightIQ).** One integration, they
  hold the platform approvals. No published prices (reports from about $199 a
  month, scaling with calls and connected creators), another company holding
  creator data, and replacing it means rebuilding the connections. Still
  open later without redoing piece 1.
- **Dropped: audit-by-handle services** (Modash, HypeAuditor and similar).
  They estimate fake followers from collected public data, which conflicts
  with the no-scraping rule, and charge per lookup.

For piece 1 there is one sensible way: the figures are stored as checks in
our database and the flag is computed in the database, like every other
directory and requirement rule.

## 5. How piece 1 works

### 5.1 What gets recorded: an audience check

A **check** is one look at one creator platform: the follower count seen,
and the views of the creator's recent posts.

- An admin enters the follower count and the view counts of the most recent
  posts **from the last 90 days, up to 10**, newest first. The form says so.
- **One format counts per platform (owner):** TikTok videos, Instagram Reels
  (the only Instagram posts with a public view count), YouTube long videos
  (not Shorts), X posts. The admin form names the format for the platform
  being checked. A creator with too few posts of that format is "not enough
  recent posts", never a flag. Mixing formats would make one cut-off
  meaningless.
- **The check's follower count becomes the platform's verified count
  (owner).** The newest count is the truest, so `creator_platform_status`
  takes the verified count and range from whichever is newer: the latest
  check, or the verification (so re-verifying later with a fresh count, and
  no views, still updates the count). This flows into the follower
  range, the min-followers requirement, the followers filter and sort, the
  badge and the public JSON-LD. A recheck that sees fewer followers can lower
  a creator's range and change which campaigns they qualify for; that is
  accepted, because the range should be true. At verification review, the
  follower count is entered once and serves both.
- Fewer than **5** posts entered means "not enough recent posts": recorded,
  shown as such, never a flag. (The 90-day rule is the admin's instruction;
  the database can't see post dates.)
- Pitchype stores the list of view counts and the median computed from it.
  **Median, not average:** one viral video can't hide a dead account, and
  one flop can't sink a good one.
- Checks are **append-only**, like `moderation_events`: a recheck writes a
  new check, and the latest one counts. Each check stores the handle it was
  made on, the admin, the time and the source (`admin` now; `connected`
  arrives with piece 2). A recheck request stores the check that answered it
  (`check_id`).
- **Only verified handles can be checked** (my call). The figures only mean
  something if the account is proven to be the creator's, and verification
  already proves that.
- **A check belongs to the platform and handle, not to one verification**
  (my call). It applies while that handle is the creator's current, verified
  handle on that platform. Changing or removing the handle stops it applying;
  changing back, or re-verifying the same handle, brings the latest check
  back, so re-verifying is never a way to shed a flag. A different handle is
  a different account and starts with no check. An open recheck request is
  closed when its handle changes.

When checks happen:
- **At verification review:** the admin's verify form (`/admin/verification`)
  gains optional fields for the recent views, so verifying and checking is
  one visit. Optional so verification isn't slowed down.
- **Any time on a verified platform:** `/admin/verification` gains a list of
  verified platforms (newest check last, never-checked first) with an "Add a
  check" action, e.g. to backfill creators verified before this ships. No new
  admin page (my call).
- **On a recheck request** (5.5).

### 5.2 The flag

Per platform, from the latest check on the current handle:

| State | When | Business sees |
|---|---|---|
| `none` | no check (incl. unverified handles) | nothing extra ("No view figures yet" on the profile) |
| `not_enough_posts` | latest check has fewer than 5 posts | "Not enough recent posts to check views" |
| `fits` | median views ÷ follower count ≥ the platform's cut-off | the figures |
| `low_views` | below the cut-off | the figures and **"Views are low for this audience size"** |

- The **cut-off is per platform**, because what's normal differs a lot
  between TikTok, Instagram, YouTube and X. It is stored as data in a small
  settings table (one row per platform, in basis points of followers), like
  `fee_config`, and changed only by an admin through one database function.
- **Until an admin sets a platform's cut-off, nothing on that platform is
  flagged**; figures still show. This is how we avoid inventing a number: the
  owner picks starting values once the first creators are checked.
- The state is **computed on read** from the latest check and the current
  cut-off, so two creators with the same figures always get the same answer.
- When an admin changes a cut-off, the same function notifies every creator
  whose flag on that platform appears or clears because of it, so nobody is
  flagged silently.
- A check with a follower count of 0 is never a flag (no division by zero).

### 5.3 What businesses see

Only businesses and admins (the existing `viewer_sees_creator_details()`
rule) get the figures and the flag, through `creator_platforms_json` when
`with_handles` is true. Per platform:

- "≈250 views per post · 3% of 7,394 followers"
- the source and date: "Checked by Pitchype on 14 Nov" (later: "Connected ·
  updated 2 days ago")
- the flag line when `low_views`

Where:
- the business's Find creators cards and profile (`/business/creators`,
  `/business/creators/[slug]`)
- `/creators/[slug]` when the viewer is a signed-in business or admin (it
  already shows them handles through `viewer_sees_creator_details()`); this
  is how admins see a creator's figures (my call)
- the business's applications list and application detail for a campaign
- the verified-platforms list on `/admin/verification`

Signed-out visitors and creators (other than the creator themself, 5.5)
never see the views figures or flags; the signed-out profile and the share
image are unchanged. The follower count shown publicly can change because of
a check (5.1), as it does today at verification.

### 5.4 The filter

Find creators gains one switch for businesses (and admins): **"Hide creators
whose views are low for their audience size."** It hides a creator if any of
their platforms is `low_views`; with a platform filter selected, only that
platform counts. Creators in `none` or `not_enough_posts` stay visible.
`search_creators()` refuses the parameter for anyone who can't see details
(same pattern as the rate filter), so the filter can't reveal flags.

### 5.5 The creator's side and recheck (owner)

- The creator sees, on their own profile editor, each platform's figures,
  the date, and the flag if any, with the reason in plain words: "Your recent
  posts got a median of 250 views, which is low for 7,394 followers."
- **Request recheck** button on a checked platform. It creates a recheck
  request for the admin queue (a new section on `/admin/verification`, oldest
  first). The admin records a new check, which answers the request.
- Limits: **one open request per platform, and one request per platform per
  7 days** (my call), enforced in the database.
- Once piece 2 ships, a recheck on a connected platform fetches fresh figures
  at once instead of queueing.
- Requesting a recheck doesn't remove the flag; the new check decides.

### 5.6 The campaign requirement (owner: offered, off by default)

- A new campaign switch next to "Verified creators only": **"Only creators
  whose views fit their audience."** Off by default. Locked once the
  campaign is live, like the other requirements (`campaigns_before_write()`).
- Checked in `campaign_problems()`, so applying, the eligibility message and
  `count_qualifying_creators()` all follow. A new problem code `low_views`
  per campaign platform where the creator's state is `low_views`.
- **Only an actual flag blocks.** `none` and `not_enough_posts` qualify:
  blocking everyone without figures would empty campaigns at launch. A
  business that wants checked creators only turns on "Verified creators only"
  as well. (Known gap, accepted for now: a creator with bought followers who
  never verifies is never checked. "Verified only" closes it.)
- The creator still sees the campaign, with the reason and a link to request
  a recheck, like every other requirement.
- A creator flagged after applying keeps their application; the business
  sees the flag on it and decides.
- Campaign facts show the requirement to creators and in the business's own
  view.

### 5.7 Notifications

Into the one `notifications` table (§8), never to the admin who acted:

- **To the creator when a flag appears or clears** on a platform (from a
  check or a cut-off change), and when a recheck they asked for is done (even
  if nothing changed). Words in `describeNotification`; neutral wording as in
  §3. Emailed `always`: it affects which campaigns they can apply to.
- Nothing to businesses.

## 6. Constraints

- §2: plain functions in `src/lib/db/<domain>.ts` (a new `audience.ts`),
  database functions for every write, no new dependencies.
- §5: the flag rule lives in one place, the database; the app only words it.
- §7: RLS on new tables from the first migration, default deny. Creators read
  only their own checks and requests; businesses read figures only through
  the details-gated functions; admins read everything. No direct writes from
  any role.
- §4a: design-system tokens and components only; the flag is a neutral
  callout, not red alarm styling; check at 390px; skeletons for any new page
  section that loads.
- Figures are whole numbers; the share of followers is shown rounded down to a
  whole percent (one decimal under 1%), so it never overstates.
- Migrations are new files; `supabase db reset` clean; generated types
  regenerated.

## 7. Tests (what would hurt if it broke)

pgTAP:
- median for odd and even counts; fewer than 5 posts is `not_enough_posts`;
  0 followers never flags.
- the latest check on the current handle counts; changing the handle drops
  it; changing back or re-verifying brings it back; unverified handles can't
  be checked.
- a check's follower count drives `effective_range`, the min-followers
  problem and the followers filter; without a check the verification's count
  still does.
- no cut-off set means no flags; changing a cut-off notifies exactly the
  creators whose state changed.
- `campaign_problems()` returns `low_views` only for flagged platforms the
  campaign asks for, only when the switch is on; `none` and
  `not_enough_posts` qualify.
- the switch is locked after go-live.
- `search_creators()` refuses the filter for signed-out visitors and
  creators; figures and flags are absent from `creator_platforms_json` for
  them.
- recheck limits (one open, one per 7 days); only admins record checks and
  set cut-offs; checks can't be updated or deleted.

Vitest: the wording and formatting of figures (percent rounding, "≈").

No money is involved, so no race scripts.

## 8. Left to the builder

- Table, column and function names; the exact admin form layout.
- Whether the recheck queue and the verified-platforms list are sections on
  `/admin/verification` or split into their own admin page (prefer sections
  unless it crowds the page).
- How the 7-day recheck limit is measured (from the last request is fine).
- How the figures sit on cards at 390px (one compact line per platform is
  the aim).
- Where in `docs/creator-directory-decisions.md` and CLAUDE.md the decisions
  are summarised once built, and the `docs/TODO.md` entries for pieces 2–4
  (including "start the TikTok app review").

## 9. My calls, for the owner to check

- Only verified handles can be checked.
- A check follows the platform and handle; re-verifying doesn't clear a flag.
- Admins see figures on `/creators/[slug]` (signed in) and add checks from a
  verified-platforms list on `/admin/verification`; no new admin page.
- Median of up to 10 posts from the last 90 days; fewer than 5 is "not
  enough recent posts".
- Per-platform cut-offs, unset (no flags) until an admin sets them.
- Views only; no likes or engagement rate.
- Recheck limit: one open per platform, one per 7 days.
- The filter and the requirement don't touch creators with no figures.
- Flag notifications are always emailed.
