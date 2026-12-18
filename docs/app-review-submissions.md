# App review submissions: Instagram (Meta), TikTok, YouTube (Google)

Drafts for the three platform reviews that gate Connected accounts (CLAUDE.md §5, "Connected accounts"). Each section has the text to paste into the platform's form, the demo-video script, and what the reviewer needs to test. **Nothing here has been submitted, and nothing in the app has run against TikTok, Google or Meta**, so every claim about what a platform accepts is marked _to confirm_ until the owner checks it in that platform's dashboard.

The text describes only what the code does today. If the code changes, change the text in the same commit: a reviewer who sees behaviour the submission didn't mention can revoke access.

## Facts shared by all three

| Item | Value |
|---|---|
| App / site name | Pitchype |
| What it is | A marketplace where businesses hire micro and nano creators, with payments held in escrow until work is accepted |
| Production site | `https://pitchype.com` (_confirm the exact production host before submitting; every redirect URI below must use it_) |
| Contact for reviewers | `hello@pitchype.com` |
| Privacy policy | `https://pitchype.com/privacy` (must include the Connected accounts text from [docs/legal/connected-accounts.md](legal/connected-accounts.md), which is **removed from the live page until launch**: restore it before submitting) |
| Terms | `https://pitchype.com/terms` (same note) |
| Data deletion | Disconnect on the creator's profile (Platforms tab) deletes the stored tokens at once; deleting figures already read is by email to `hello@pitchype.com`. _Meta needs a deletion URL or callback: see the Meta section._ |
| Who uses the connection | Creators only, and only if they choose to. Never needed to apply or be hired |
| What we never do | Post, edit, delete, message, read private messages, read demographics, or read the text of comments. All three connections are read-only |
| Where tokens live | Sealed with AES-256-GCM in `social_connections`; no signed-in or anonymous role can read the table; the creator reads only a status |
| Who sees the figures | The creator; businesses that could hire them, and Pitchype admins, see audience figures and whether views look low for the audience size; a business sees post figures only for videos the creator submitted on that business's own hire. Never on public pages |
| Why we read it | (1) Verify the creator owns the handle on their profile; (2) an audience check (follower count and views of recent posts) so businesses can see whether views fit the audience size; (3) figures of the specific posts a creator submits as proof of work on a hire, for the business's results table |

One sentence for every "why do you need this" box: _Creators on Pitchype prove they own the account on their profile and show businesses real follower and view figures, instead of typing numbers in by hand; we read only what the creator's own account returns and never post or change anything._

## 1. Meta: Instagram API with Instagram Login

### App setup (owner, in the Meta App Dashboard)

- Use case: Instagram API with Instagram Login (business login), not Facebook Login for Business (decided 2026-12-13, no Facebook Page needed).
- OAuth redirect URI: `https://pitchype.com/api/connect/instagram/callback` (exact match).
- App icon, category, privacy policy URL, terms URL, and a **user data deletion** instructions URL or callback. We have no deletion page yet: add one (or point to a section of `/privacy` that says "disconnect on your profile, or email hello@pitchype.com and we delete what we read from your account within 30 days" — _the 30 days is a placeholder: confirm what the owner will commit to_).
- Business Verification (required for Advanced Access): _to confirm what Meta asks for a Nigerian business; likely company registration documents and a domain._
- Environment variables: `INSTAGRAM_CLIENT_ID`, `INSTAGRAM_CLIENT_SECRET`, `SOCIAL_TOKEN_KEY`.

### Permissions requested

| Permission | Why we need it (paste) |
|---|---|
| `instagram_business_basic` | Lets a creator sign in with their professional Instagram account so we can confirm the username matches the handle on their Pitchype profile, read their follower count, and list their recent media so we can tell which posts belong to the connected account. Without it we can't verify ownership. |
| `instagram_business_manage_insights` | _Name to confirm in the dashboard (docs have named it differently across product versions)._ Lets us read the views, likes, comments and shares of the creator's Reels and of the specific posts they submit as proof of work. Without it we would have to accept numbers the creator types in, which is what the connection replaces. We never use it to read audience demographics. |

We request no messaging, publishing, comment-moderation or content permissions.

### Use-case description (paste)

> Pitchype is a marketplace where businesses hire creators for paid campaigns. A creator can optionally connect their professional Instagram account (Business or Creator). When they do, we (1) confirm the username matches the Instagram handle on their Pitchype profile, which marks the handle as verified; (2) read their follower count and the view counts of their newest Reels from the last 90 days, so a business can see whether views look reasonable for the account's size; and (3) when the creator submits an Instagram post or Reel link as proof of work on a campaign, read that post's views, likes, comments and shares so the business sees real results. We only read; we never post, edit, delete or message. We read a post's figures only if the post belongs to the connected account. The creator can disconnect at any time from their profile, which deletes the stored token.

### Reviewer test instructions (paste, then fill the credentials)

1. Go to `https://pitchype.com/login` and sign in as the test creator: `<test creator email>` / `<password>`. _Create a creator account in the review environment with an Instagram handle on its profile matching the test Instagram account; give Meta a professional Instagram test account that has at least 5 Reels._
2. Open **Profile → Platforms**. The Instagram card shows a **Connect Instagram** button.
3. Press it. You are sent to Instagram to sign in and allow the two permissions above. Allow both.
4. You return to Pitchype. The card now says the account is connected and the handle is verified.
5. Press **Update figures**. The card shows the follower count and the audience check (median views of the Reels read).
6. To see post figures: open the test hire at `<hire link>` as the creator, add an Instagram Reel link from the connected account as proof of work and submit. Sign in as the test business `<email>` / `<password>`, open the campaign page: the results table lists the Reel's views, likes, comments and shares marked "Connected".
7. Press **Disconnect** on the profile card. The token is deleted and the card returns to **Connect Instagram**.

Personal (non-professional) Instagram accounts are refused with "Instagram needs a professional account. Switch in Instagram settings, then try again." and nothing is stored: mention it so a reviewer who tries a personal account is not surprised.

### Screencast script (about 3 minutes, real professional account, browser URL bar visible)

1. Pitchype profile → Platforms tab, Instagram card disconnected.
2. Press Connect Instagram; show Instagram's own consent screen listing both permissions; allow.
3. Back on Pitchype: connected card, verified handle.
4. Press Update figures; show the follower count and audience check appear.
5. Submit a Reel link on the test hire; switch to the business account and show the results table row.
6. Disconnect; show the card reset.
7. Show `/privacy` scrolled to the Instagram bullets and the deletion instructions.

### To confirm before submitting

- The exact insights permission name and whether it needs Advanced Access for accounts that are not app testers (real creators will not be testers).
- What Business Verification requires and how long it takes.
- Whether Meta requires a deletion **callback** (a URL Meta calls) rather than instructions.
- Whether the privacy notice needs wording of Meta's.
- App Review typically needs a working screencast per permission and test credentials that stay valid during review (keep the test accounts alive).

## 2. TikTok: Login Kit and Display API

### App setup (owner, in TikTok for Developers)

- Products: **Login Kit** and **Display API** (both need approval).
- Redirect URI: `https://pitchype.com/api/connect/tiktok/callback`.
- Website URL, privacy policy URL, terms URL, app icon, category.
- TikTok checks that the domain in the demo video matches the registered URL.
- Environment variables: `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `SOCIAL_TOKEN_KEY`.

### Scopes requested

| Scope | Why (paste) |
|---|---|
| `user.info.basic` | Identify the connected account (open id) so one TikTok account can belong to only one Pitchype creator. |
| `user.info.profile` | Read the account's username so we can confirm it matches the TikTok handle on the creator's Pitchype profile. Without it nothing is saved. |
| `user.info.stats` | Read the follower count, shown to businesses as the verified follower figure and used in the audience check. If a creator declines this scope the connection is kept but no audience figures are read. |
| `video.list` | Read views, likes, comments and shares of the creator's public videos: the recent ones for the audience check, and the specific videos they submit as proof of work on a hire. If declined, post figures aren't read. |

TikTok wants every selected scope shown in the demo: all four appear on the consent screen and in the flow below. Drop any scope you don't show.

### Use-case description (paste)

> Pitchype is a marketplace where businesses hire creators. A creator can optionally connect their TikTok account to prove they own the handle on their profile and to show businesses real figures: follower count, and views of their recent public videos, so businesses can tell whether views fit the audience size. When the creator submits a TikTok video link as proof of work on a campaign, we read that video's views, likes, comments and shares so the business sees real results. We only read. We never post, edit, delete or message, and we read a video's figures only if it belongs to the connected account. The creator can disconnect at any time, which deletes the stored tokens.

### Reviewer test instructions

Same shape as Instagram, with the TikTok card: Profile → Platforms → **Connect TikTok** → TikTok consent screen (four permissions) → connected and verified → **Update figures** → submit a full-form video link (`tiktok.com/@name/video/<id>`) on the test hire → business results table shows the figures → **Disconnect**. Provide a TikTok test account whose username equals the handle on the test creator's profile.

### Demo video (TikTok: up to 5 videos, 50 MB each, end to end)

1. Open `https://pitchype.com/profile` (domain visible), Platforms tab.
2. Press Connect TikTok; show TikTok's authorization screen with all four scopes; accept.
3. Show the connected card and the verified handle.
4. Update figures: follower count and audience check appear (proves `user.info.stats` and `video.list`).
5. Submit a video link on a hire; show the business results table (proves `video.list` post reads).
6. Disconnect.

### To confirm

- Whether `user.info.profile` and `user.info.stats` need a separate justification or are approved with Login Kit.
- Current review time (reported as days to two weeks) and whether a sandbox/target-user step is needed first.
- Short links (`vm.tiktok.com/...`) and photo posts are not read; say so if a reviewer asks.

## 3. Google: YouTube Data API v3 (read-only)

### App setup (owner, in Google Cloud Console)

- OAuth consent screen: app name Pitchype, support email, authorized domain `pitchype.com`, links to privacy policy and terms, logo.
- Scope: `https://www.googleapis.com/auth/youtube.readonly` only (a sensitive scope, so verification is needed before real users can consent without the "unverified app" warning).
- Authorized redirect URI: `https://pitchype.com/api/connect/youtube/callback`.
- Enable YouTube Data API v3. Environment variables: `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `SOCIAL_TOKEN_KEY`.
- The app asks for offline access (`access_type=offline`, `prompt=consent`) with PKCE; say so, since the reviewer sees a consent screen every time.

### Scope justification (paste)

> We request only `youtube.readonly`. Pitchype lets creators optionally connect their YouTube channel so we can (1) confirm the channel handle matches the one on their Pitchype profile, (2) read the channel's subscriber count (if public) and the views of recent long videos for an audience check shown to businesses, and (3) read the views, likes and comments of specific videos the creator submits as proof of work on a campaign. These are read operations on the creator's own channel and videos. A narrower scope isn't available: `youtube.readonly` is the narrowest scope that lets us read a channel's own statistics and its video list (_to confirm: check whether `youtube.force-ssl` is not needed and whether any scope below `youtube.readonly` gives channel and video statistics_). We never post, edit or delete, and we never read comment text or messages. We keep the refresh token, encrypted, only so figures can be read again when the creator asks or while a hire is open. The creator can disconnect from their profile, which deletes the tokens, and can revoke access at myaccount.google.com/permissions.

### Reviewer test instructions

As Instagram, with the YouTube card: Profile → Platforms → **Connect YouTube** → Google consent screen → connected and verified (the channel handle equals the profile's YouTube handle; a Google account with several channels keeps only the matching one) → **Update figures** (needs at least 5 long videos in the last 90 days to be able to clear a flag; fewer still writes the follower count) → submit a `youtube.com/watch?v=...` link on the hire → results table → **Disconnect**.

### Demo video (unlisted YouTube video)

1. Start on `pitchype.com/profile`, showing the domain.
2. Press Connect YouTube; the Google consent screen must show the **client ID in the address bar** and the app name; read-only scope visible; allow.
3. Connected card, verified handle, Update figures, the post-figures row on the business results table.
4. Disconnect, then show `myaccount.google.com/permissions` listing the app.
5. Show the privacy page's YouTube section, including the YouTube API Services terms and Google privacy policy references.

### To confirm

- Whether Google requires linking to the YouTube API Services Terms of Service and the Google Privacy Policy on the privacy page (typical for YouTube API apps) and whether a **YouTube API Services compliance audit** or quota extension is needed (default daily quota is 10,000 units; the daily `social-reads` job spends it).
- Review time (reported as roughly 3–5 business days once the video and justification are right).
- The scope-narrowness question above.

## Owner checklist (in order)

1. Decide the production host and make sure it is live over HTTPS with the privacy, terms and contact pages.
2. Restore the Connected accounts text from `docs/legal/connected-accounts.md` onto `/privacy` and `/terms`; add the Google/YouTube and (if Meta requires it) Meta wording; add the deletion instructions page or section.
3. Create the test accounts (one creator and one business in the review environment, plus a TikTok account, a professional Instagram account with 5+ Reels, a YouTube channel with 5+ long videos; each handle set on the creator's profile) and keep them alive during review.
4. Create each developer app, enter the redirect URIs and variables above, and run the dev tests with real accounts (Platforms tab at 390px, connect, update figures, submit a post, disconnect).
5. Record the three videos from the scripts above.
6. Start Meta Business Verification early: it is the slowest step.
7. Submit, answer reviewer questions fast, and keep this document in step with anything promised.

## Sources

- Meta, Instagram platform App Review: <https://developers.facebook.com/documentation/instagram-platform/app-review>
- TikTok app review guidelines: <https://developers.tiktok.com/docs/en/app-review-guidelines>
- Google sensitive scope verification: <https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification>
- Google demo video guidance: <https://support.google.com/cloud/answer/13804565>
