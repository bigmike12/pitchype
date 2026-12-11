# Creator Directory: Decisions

Status: adopted and built in Stage 3 (2026-11-09); extended on 2026-11-23 by
the creator portfolio (`docs/superpowers/specs/2026-11-23-creator-portfolio-design.md`,
summarised in section 5 below; where they differ, section 5 wins). This is the reasoning behind
the decisions. Where it differs from the built version, the Stage 3 section of
`docs/BUILD_PROMPT.md` and the code win. The decisions themselves are summarised
in CLAUDE.md §12.

## 1. Follower counts and ownership verification

**Decision:** two tiers. Self-reported at launch, upgraded to Verified through a bio-code check.

**Self-reported (default)**
- Creator enters a follower range per platform: 1K-5K, 5K-10K, 10K-50K, 50K-100K, 100K+.
- Ranges, not exact numbers. This keeps the followers filter simple and reduces pressure to inflate.
- Shown with a visible "self-reported" label and the date last updated.

**Verified (upgrade)**
- Pasting a public URL proves nothing: anyone can paste a large account's link. Ownership is proven with a code.
1. Pitchype issues a single-use code (e.g. `pitchype-7K3F9Q`) tied to user + platform + handle, expiring in about 48 hours.
2. Creator puts the code in their bio on that platform.
3. Pitchype confirms the code is present, records the follower count seen at that moment, and grants the badge.
4. Creator may remove the code afterwards.
- Badge reads "Verified" with "followers as of [date]". Ask creators to re-verify every few months.
- One verified Pitchype account per social handle. A second claim on an already-verified handle goes to a dispute review; the first claimer does not win by default.

**How the check runs (phased)**
- Launch: manual. An admin opens the profile, confirms the code, and records the count. This also fixes the follower count, which a bio code alone cannot do.
- Later: automate through official routes only. YouTube Data API (public, easy), TikTok Login Kit (can return follower stats), Instagram Graph API (needs a professional account and Meta app review).
- Do not scrape Instagram or TikTok server-side. They block it, markup changes often, and it breaks their terms.

**Table: `verification_requests`**
- id, user_id, platform, handle, code, status (pending / verified / rejected / expired), follower_count_seen, reviewed_by, reviewed_at, created_at, expires_at
- Unique constraint on (platform, handle) where status = verified.

## 2. Who can see the directory

**Decision:** public listing pages, with reduced detail for signed-out visitors.

- Signed out: display name, avatar, niches, city, platform icons, follower range
  (and since 2026-11-23 the bio, cover, work samples and track record; section 5).
- Signed in as a business: also handles, starting rate, links to sample posts, and the contact/hire action.
- **Exception (2026-12-03):** a creator who publishes a rate card has those prices public, on their Hub and on `/creators/<handle>`, for signed-out visitors too: the card exists to be seen, and a brand taps a line to request it. `public_rate_card()` returns lines only for a listed creator. The starting rate stays gated as above, and while a card has an active line it follows the cheapest one.
- Gating the handles and rates gives businesses a reason to sign up. Gating the whole directory would make the site invisible to search and look empty at launch.
- Every profile is hidden until the creator chooses to publish it (draft / published state).
- Creators can opt out of search indexing (`noindex`) for their own page.

## 3. What a profile holds

- Display name and short bio
- Profile photo (one avatar, see below)
- Platforms (Instagram, TikTok, YouTube, X) with handles
- Follower range per platform, with self-reported / verified status
- One to three niches from the fixed list
- City or state
- Starting rate in naira, shown as "from ₦X". Optional, or "negotiable".
- Published / draft flag

**Profile photos: included at launch, with mandatory compression**

Every image goes through one Pitchype processing pipeline on the server. Client-side checks can be bypassed, so the server pass is authoritative.

- Accept JPEG, PNG, WebP, up to about 5 MB. Check real file type, not the extension.
- Strip EXIF metadata (phone photos often carry GPS location).
- Crop to square, resize to about 512x512, convert to WebP at roughly 80% quality. Target 30-80 KB.
- Keep only the processed version. Discard the original.
- Use `sharp` rather than a custom algorithm.
- Storage: public-read avatars bucket, server-only writes. Name files by user ID plus version to avoid stale caches.
- Vercel serverless functions cap request bodies at about 4.5 MB. Downscale in the browser with a canvas first. This also helps creators on slow mobile data.
- Moderation: a report button and an admin takedown to start.
- ~~Defer portfolio galleries.~~ Built 2026-11-23 (section 5).

## 4. Niche list

Fixed list, stored as a database table (not hardcoded) so niches can be added without a deploy. Each creator picks up to three.

Food and drinks, Fashion, Beauty and skincare, Tech and gadgets, Lifestyle,
Travel, Fitness and wellness, Comedy and skits, Music and entertainment,
Education and career, Finance and business, Parenting and family, Faith and
inspiration, Gaming, Home and décor, Automotive, Sports.

No free-text "Other"; free-text niches break filtering.

## 5. Portfolio, track record, sorting and handle search (2026-11-23)

Owner decisions; design and reasons in
`docs/superpowers/specs/2026-11-23-creator-portfolio-design.md`.

- **The bio is public.** It is contact-checked when saved, like before.
- **Portfolio:** one cover (1600×900) and up to six work samples (picture,
  optional caption of up to 140 characters, where it ran, optional link to the
  post). Pictures go through the same server pipeline as the photo. Captions
  refuse contact details, in the app and in the database. A post link must be
  https on the chosen platform's site; with no platform chosen, the link picks
  it. **Only businesses and admins get the post link**: a post's address names
  the account. Positions run 0 to 5 and are unique per creator, so the cap of
  six holds in the database, also under two uploads at once.
- **Takedown:** an admin can take a sample down or remove a cover, from a
  report, with a reason. Both are written to `moderation_events`, the file is
  deleted, and the creator is told with the reason (`portfolio_sample_hidden`,
  `cover_removed`; always emailed). A taken-down sample also shows its reason
  in the profile editor.
- **Storage folders:** a creator's pictures live under their random
  `media_key`, not their user id, and the public read functions send user ids
  only to businesses and admins (who message by them).
- **Track record:** jobs that paid the creator through Pitchype (an accepted
  or auto-released hire with money released; hidden at zero) and when they
  joined. Real records only; no engagement rates or analytics.
- **Sorting:** newest (default), most followers (the highest range on any
  platform, a verified count first at the same range), verified first.
- **Handle search:** businesses and admins can search by @handle; anyone
  else's search never matches a handle, so searching can't reveal one.
- **Layout:** the directory's grid stays equal-width on purpose: making some
  creators bigger by their place in the list would look like paid prominence.
- **Sharing:** each profile has a Share button (the phone's share sheet, or
  copy the link) and its own share image. Turning off search indexing doesn't
  stop sharing.

## 6. Audience check (2026-11-27)

Owner decisions and my calls; design and reasons in
`docs/superpowers/specs/2026-11-27-audience-check-design.md` (piece 1 of 4).
How it works is in CLAUDE.md §5, "Audience check".

- **Why:** a follower count alone can't tell a real audience from a bought
  one. Views on recent posts can: a creator whose posts reach about 3% of
  their followers looks very different from one whose followers watch.
- **Where the numbers come from:** an admin records them by hand now, from
  the creator's public profile, only on verified handles. Connected accounts
  (TikTok first, then YouTube and Instagram, through each platform's
  official login, built by us) replace that later; scraping stays ruled out
  (section 1). Clicks per 1,000 followers on settled pay-per-click hires come
  last.
- **What is checked:** the views of up to 10 recent posts from the last 90
  days, of one format per platform (TikTok videos, Instagram Reels, YouTube
  long videos, X posts), and the follower count seen. The **median** counts,
  so one viral post can't hide a dead account. Fewer than 5 posts is "not
  enough recent posts", never a flag. No likes, comments or engagement rate.
- **The flag:** "Views are low for this audience size", when the median is
  below the platform's cut-off (a share of followers). Cut-offs are per
  platform and set by an admin from real checks; until one is set, nothing
  on that platform is flagged. We show a gap; we never say "fake" or
  "bought".
- **Who sees it:** businesses and admins (profile, Find creators cards,
  applications) and the creator themself, with the reason in plain words.
  Never the public directory, share images or search engines: a public label
  could do real harm.
- **A check follows the platform and handle,** not one verification:
  re-verifying the same handle brings the latest check back, so it is never
  a way to shed a flag. A newer check's follower count becomes the verified
  count, even if that lowers the creator's range.
- **Filter and requirement:** businesses can hide flagged creators, and a
  campaign can require "views fit the audience" (off by default). Only an
  actual flag excludes; creators with no figures, or too few posts, stay in.
- **Recheck:** a creator can ask for a recheck of a checked platform, one open
  request per platform and one per 7 days. The next check answers it, an
  admin's or a connected read (§7), and the creator is told either way.

## 7. Connected accounts (2026-12-11)

Design and reasons in `docs/superpowers/specs/2026-12-11-social-connect-design.md`
(piece 2 of the audience check). How it works is in CLAUDE.md §5, "Connected
accounts".

- **Our own TikTok integration** (owner), not a creator-data service: no
  monthly fee and no other company holding creator data.
- **Optional.** An unconnected creator is treated exactly as before, and admin
  checks carry on.
- **For campaign results, only the posts a creator submits are read** (owner),
  and a link is trusted only when TikTok returns the video to the creator's own
  sign-in. Separately, an audience check reads their recent public videos and
  keeps only the view counts of up to 10 from the last 90 days.
- **A connected read is an ordinary audience check,** so the same cut-offs and
  flag apply; one with too few videos can't clear a flag.
- **Disconnecting deletes the tokens and keeps the figures already read:**
  they record what was seen.
