# Creator Hub on pitchype.me, with Hype

Status: design, 2026-12-02. Project 1 of 3 (owner's order: 1 Creator Hub and
Hype, 2 Packages with direct buy, 3 Social audience stats). Owner decisions are
marked **(owner)**; everything else is a proposal made while designing and can
be changed.

## 1. Why

Creators only have a reason to open Pitchype when a brand has a campaign for
them. The owner wants Pitchype to be useful to a creator on a day with zero
campaigns: a page they put in every bio, that earns them money from fans, and
that sends brands to their marketplace profile. Every creator who shares
`pitchype.me/<handle>` also advertises Pitchype for free.

**Success:** a creator signs up, picks a handle, sets up their page in the
dashboard with a live preview, publishes it, shares `pitchype.me/<handle>`,
and fans can send them Hypes that end up, after the hold, as a payout to their
bank through the existing wallet.

## 2. Goals, non-goals, anti-goals

**Goals**
- A public page per creator at `https://pitchype.me/<handle>`, served by the
  same Next.js app and database, the visitor staying on pitchype.me.
- Creators choose their handle at sign-up, with a live "taken" check.
- Page content: photo, name, bio, social icons, custom links, a Hype box, a
  "Work with me" button to the marketplace profile, an optional supporters
  list. Sections can be turned on and off and reordered.
- Appearance: one of 4 themes plus an accent colour **(owner: option A)**.
- An editor inside the existing creator dashboard with a live phone-sized
  preview.
- Hype: fans pay a creator once, as guests, with an optional message.
- Basic owner-only numbers: page views, link clicks, Hype totals.

**Non-goals (this project)**
- Packages / rate card / direct buy (project 2).
- Social audience stats on profiles (project 3; builds on `audience-check`).
- Subscriptions and exclusive content, digital products, classes, events and
  tickets, email collection, custom domains, fan accounts.
- Voluntary Hype refunds (a chargeback is the only reversal; §6.7).
- Link thumbnails uploaded by the creator, custom Hype preset amounts, custom
  fonts, background photos.
- Any change to how the marketplace profile at `/creators/<slug>` looks.

**Anti-goals (a failure even if it works)**
- Any change to the functions that fund, settle or pay out hires
  (`start_payment`, `record_card_payment`, `settle_money`,
  `settle_engagement_internal`) beyond what's in §6.8.
- Fan money that lives anywhere but the ledger, or a wallet that can go below
  zero.
- A public page that shows anything the creator didn't choose to show, or any
  private data (legal name, email, bank details, earnings, rates).
- A Hub that turns into a copy of the marketplace profile.
- UI for anything not built (no "coming soon" sections for products,
  subscriptions or events).

## 3. Constraints

- CLAUDE.md §2 (plain functions, no new layers, no new dependencies), §2a
  (portable: runs with `next build && next start`; no Vercel-only routing),
  §6 (money rules), §7 (RLS, server-side checks), §4a (design system).
- Next.js 16 with `cacheComponents: true`; the proxy (`src/proxy.ts`) only
  runs on the paths in its matcher so the landing page stays static.
- Paystack is the only provider. Its charge: 1.5% + ₦100, ₦100 waived under
  ₦2,500, capped at ₦2,000, plus 7.5% VAT (`src/lib/fees.ts`,
  `paystackCharge()`).
- Accounts are business or creator, fixed at sign-up. Sign-up creates only the
  Supabase auth record; the `users` row is made at first sign-in, and the
  `influencer_profiles` row during onboarding.
- **(owner)** Hypes are paid into the same Paystack merchant account as hire
  payments, with their own reference type (`pit_hy_…`), so they can be told
  apart in Paystack and in our ledger. The general compliance flag
  (CLAUDE.md §6, holding third-party money) still applies.

## 4. Approaches considered

For the money side (the only part with a real choice):

| | Approach | Trade-off |
|---|---|---|
| **A (chosen, owner)** | Hype is its own payment kind: a `hypes` table and its own functions, posting through the existing `post_ledger_group()`, with new ledger accounts for held money and creator debt. The webhook tells Hype references apart by prefix. | More new code, but hire-money code is untouched; reuses ledger, wallet, payouts, webhook, reconciliation. |
| B | Widen `payments` so a payment belongs to a hire or a Hype. | Less code, but changes the escrow-funding functions. |
| C | Paystack split payments straight to the creator. | No hold, no debt, no ledger, no reconciliation. Dropped. |

For appearance **(owner)**: A, themes plus an accent colour, over B, a fully
custom design (background photos, fonts, button styles), because every page
then stays readable and fast and the editor stays small.

For domain routing (proposal): host-conditioned rewrites in `next.config.ts`
rather than the proxy. Rewrites with `has: [{ type: "host" }]` are part of
Next itself (work under `next start` and in Docker) and don't force every
pitchype.com page through the proxy. The proxy would need a catch-all matcher
for `/<handle>`, making the static landing page dynamic.

## 5. Handles

**(owner)** A creator picks their handle when they create their account and is
told at once if it's taken.

- Format: the existing slug format, `^[a-z0-9]+(-[a-z0-9]+)*$`, 3–30
  characters, typed in any case and stored lowercase.
- The handle **is** `influencer_profiles.slug`: one value serves
  `pitchype.me/<handle>` and `pitchype.com/creators/<handle>`. No second
  column.
- Reserved words are refused: everything that is or may become a top-level
  path on either site (`admin`, `api`, `login`, `signup`, `hub`, `hype`,
  `creators`, `help`, `terms`, `privacy`, `settings`, `support`, `www`,
  `pitchype`, `r`, `l`, …). The list lives in one place in `src/lib/` and is
  checked in the database too.
- **Sign-up form:** a handle field appears when the account type is creator,
  prefilled from `?handle=` (the pitchype.me claim page sends people with
  it). As the person types (debounced), a rate-limited Server Action answers
  `available`, `taken`, `reserved` or `invalid`, shown under the field.
- **Holding the handle until the account exists:** sign-up writes a row to
  `handle_reservations (handle primary key, email, expires_at)` through a
  security-definer function, refusing if the handle is in `influencer_profiles`
  or held by an unexpired reservation for a different email (an expired one is
  replaced). The handle also goes into the auth metadata (`signup_handle`) next
  to `signup_role`. When onboarding creates the creator's profile, the slug is
  set from the reservation and the reservation is deleted, in one transaction;
  the unique constraint on `slug` is the final word. A reservation lasts 7 days.
  Sign-up still never reveals whether an email has an account: the reservation
  is written the same way either way.
- The existing slug trigger (slug made from the display name at first
  publish) stays as the fallback for profiles with no slug.
- **Existing creators (owner):** every creator whose account existed before
  this ships gets **one free handle change**, offered when they first open the
  Hub editor (published ones start from their current slug; unpublished ones
  without a slug must pick one before publishing the Hub). Same checker.
  `influencer_profiles.handle_change_used_at` records it.
- **Old addresses keep working:** a changed slug goes into
  `slug_redirects (old_slug primary key, user_id, created_at)`.
  `pitchype.com/creators/<old>` and `pitchype.me/<old>` answer a permanent
  redirect to the new handle. An old slug stays reserved for ever, so nobody
  else can take over links already shared; the availability check treats it
  as taken.
- Otherwise handles can't be changed once set, for now (links in bios would
  break).

## 6. Hype

### 6.1 Decided by the owner

- Smallest Hype ₦500.
- The fan pays the Hype amount **plus Paystack's collection charge only**,
  nothing else.
- Pitchype keeps **5% of the Hype amount, no minimum**. ₦500 → creator ₦475;
  ₦1,000 → ₦950.
- Each Hype is **held 7 days** before it can be withdrawn.
- A creator can **release held Hypes early for 3% of the held amount**.
- **Chargebacks:** the reversed amount comes out of the creator's balance as
  far as it goes, never below zero; Pitchype covers the rest, and the creator
  **owes Pitchype what it covered of the Hype money**. Paystack's chargeback
  fee is Pitchype's cost, not the creator's (owner, on Claude's
  recommendation: most chargebacks are stolen cards the creator had nothing
  to do with, the creator can't contest the dispute, and the 3% early-release
  fee prices the risk; repeat cases are handled by an admin turning early
  release or Hype off). Only future Hypes repay the debt
  automatically, and **withdrawals are blocked until it's cleared**.

### 6.2 Amounts

- `A` = the Hype amount the fan chose, whole naira, ₦500 to ₦500,000
  (proposal: the upper cap limits a stolen card's damage; in `fee_config`).
- `S` = the processing charge added for the fan: the smallest whole-naira
  amount such that `paystackCharge(A + S) <= S`. It handles the ₦100 flat part
  switching on at ₦2,500 and the ₦2,000 cap. Examples: ₦500 → about ₦509;
  ₦1,000 → about ₦1,017. Computed in SQL from the frozen `fee_config` and
  mirrored in `src/lib/fees.ts` (`hypeCharge()`), with a test that they agree
  for every whole-naira amount from ₦500 to ₦500,000.
- `F` = Pitchype's fee = `round(A × 5%)`, no minimum. `N = A − F` is the
  creator's credit.
- The fan pays `G = A + S`. If Paystack's actual charge differs (for example a
  foreign card), the difference is Pitchype's; the creator's `N` never
  changes.
- New `fee_config` columns, seeded and mirrored in `fees.ts` like the others:
  `hype_fee_bps` (500), `hype_min_kobo` (50,000), `hype_max_kobo`
  (50,000,000), `hype_hold_days` (7), `hype_early_release_bps` (300). Each
  `hypes` row stores the `fee_config_id` it used.

### 6.3 What the fan sees

On the creator's page, the Hype box shows ₦500 / ₦1,000 / ₦2,000 / ₦5,000 /
Other, then:
- name (or a "Hype anonymously" switch), an optional message of up to 280
  characters, and an email for the receipt;
- "You pay ₦1,017 (₦17 card processing). Hypes can't be refunded.", then
  "Send a Hype". Paystack's hosted checkout opens and returns to
  `pitchype.me/hype/return?reference=…`, which confirms the payment and shows
  the thank-you.

Messages and names with contact details are refused at checkout using the
existing `findContactDetails()` (no strike: the fan has no account). Starting a
Hype is rate-limited per IP and per email. No account is needed.

### 6.4 Paying

1. `start_hype(creator_id, amount, name, anonymous, message, email)`,
   security definer, called by the server with the service role: checks the
   creator's Hype is on and the page is live and not hidden, freezes `A`, `S`,
   `F`, `N`, `G` and `fee_config_id` on a new `hypes` row
   (`status = 'started'`), and returns a reference `pit_hy_<32 hex>`.
2. The server initialises the Paystack transaction for `G` with that
   reference.
3. The return page and the webhook both call `confirmHype(reference)` in
   `src/lib/payments.ts`. It verifies with Paystack (as `confirmCardPayment`
   does) and calls `record_hype_payment()` (service role). That function stores
   the event key first (duplicates are no-ops) and:
   - if Paystack collected exactly `G` in NGN: marks the row `held`, sets
     `clears_at = paid_at + hold_days`, and posts one `hype_received` group:
     `paystack +G`, `creator_wallet_held −N` (owner = creator),
     `platform_revenue −(F + S)`; plus the usual `paystack_fee` group for
     Paystack's actual charge;
   - otherwise: marks it `needs_review`, posts nothing, and logs one line (as
     card payments do today). An admin sees it on `/admin/money`.
4. `handlePaystackWebhook` gets one more branch: `charge.success` with
   `^pit_hy_[0-9a-f]{32}$` → `confirmHype`. Retry rules stay as they are.

Hype states: `started → held → cleared`, `held → released_early`,
`held | cleared | released_early → reversed`, `started → abandoned` (no
payment after 24 hours, tidied up by the daily job), `needs_review`.

### 6.5 The hold and clearing

- `clear_due_hypes()` (service role, run by the daily money job) moves each
  `held` Hype with `clears_at <= now()` to `cleared`, one `hype_cleared` group
  each: `creator_wallet_held +N`, `creator_wallet −N`. Debt repayment happens
  here (§6.7).
- `request_payout()` first clears that creator's due Hypes, so a creator never
  waits for the daily run once 7 days have passed.
- A Hype with an open Paystack dispute (§6.7) is skipped until it's resolved.

### 6.6 Releasing early

- `release_held_hypes_early()`, called by the creator: releases **all** their
  `held` Hypes at once (status `released_early`), in one
  `hype_released_early` group: `creator_wallet_held +H`,
  `creator_wallet −(H − E)`, `platform_revenue −E`, where `H` is the total held
  and `E = round(H × 3%)`. The creator then requests a payout as usual.
  Releasing everything at once avoids tracking part of a Hype as released.
- The wallet page shows "₦H is still on hold. Release it now for ₦E" with the
  exact amounts before they confirm, worded like the payout preview.
- Refused (`early_release_blocked`) when an admin has turned early release off
  for this creator (`influencer_profiles.hype_early_release_blocked_at` with a
  reason; set and cleared from the admin creator tools), and refused while the
  creator has debt.

### 6.7 Chargebacks and debt

- New ledger account `creator_debt` (owner = creator), an asset like
  `paystack`: positive means the creator owes us.
- Paystack dispute webhooks are verified like the others. On
  `charge.dispute.create` for a Hype, the Hype is marked `disputed_at` and
  stops clearing. The response to Paystack (accept or contest with evidence)
  is done by an admin in Paystack's dashboard for now. On
  `charge.dispute.resolve`:
  - won by us: `disputed_at` cleared, clearing resumes;
  - lost: `reverse_hype()` posts one `hype_reversed` group. It takes the
    creator's `N` back from where it is (held, else available wallet), each
    only down to zero. The rest of `N` goes to `creator_debt`. Pitchype's
    own part (`F + S`) is reversed against `platform_revenue`, and the
    chargeback fee Paystack actually took is booked to `paystack_fees`; both
    are Pitchype's loss. Cash leaves
    `paystack` for the full reversed amount.
- **Repaying:** when a Hype clears and the creator has debt, the
  `hype_cleared` group sends `min(N, debt)` to `creator_debt` instead of the
  wallet. The creator can also press **"Clear it from my balance"**
  (`pay_creator_debt()`), which moves `min(available, debt)` from
  `creator_wallet` to `creator_debt`. Settling hires never touches debt.
- `request_payout()` refuses `debt_outstanding` while `creator_debt > 0`.
- Notifications: `hype_reversed` to the creator (with what was taken and what
  they owe), emailed always.

**Assumption to check in Paystack's test mode before building §6.7:** the
dispute event names and payloads, whether the reversed amount and the
chargeback fee arrive in the event or must be fetched, and how a refund after
a lost dispute shows in the balance. `docs/TODO.md` gets the list.

### 6.8 Ledger and reconciliation changes

- Accounts check constraint gains `creator_wallet_held` (liability, owner
  required) and `creator_debt` (asset, owner required).
- Event types gain `hype_received`, `hype_cleared`, `hype_released_early`,
  `hype_reversed`, `hype_debt_paid`.
- `ledger_entries` gains a nullable `hype_id` (foreign key to `hypes`).
- `wallet_balance()` answers the two new accounts; the expected-cash formula
  in the money checks becomes
  `−(escrow + business_wallet + creator_wallet + creator_wallet_held +
  payout_in_flight + platform_revenue) − paystack_fees − creator_debt`.
- `request_payout()` changes only by the two lines above (clear due Hypes
  first; refuse on debt). Its locks and existing checks stay.
- Lock order for Hype functions: the creator's `users` row, then the Hype row,
  the same as the existing money functions take the person first.

### 6.9 What admins see (owner)

Finance must be able to follow fan money on its own, apart from hire money.
Each fan product gets its **own admin page** under the money tools, starting
with Hype; future products (subscriptions, digital products, tickets) each get
a sibling page when they're built. No generic "products" framework now (§2):
the pattern is the page, repeated.

- `/admin/money/hypes`, linked from `/admin/money` under a **Fan payments**
  heading:
  - Totals for a chosen period (default: this month, Lagos time): collected
    from fans (`G`), Paystack's charges, Pitchype's revenue (`F + S`, early-
    release fees, minus reversals), creator credits (`N`), and the balances
    right now: on hold, released early, reversed, creator debt outstanding.
  - A list of Hypes with filters (status, creator, date range, reference) and
    paging: reference, creator, amount, fan pays, our fee, creator gets,
    status, paid, clears, and a flag for `needs_review` and disputed ones.
  - CSV export of the filtered list (same approach as the ledger CSV).
  - A per-Hype view: its ledger groups (like the per-hire trail at
    `/admin/money/engagements/[id]`), which must add up.
  - Creators with debt, and the early-release switch per creator.
- `/admin/money/ledger` gains a filter for the Hype event types, and the CSV
  carries the `hype_id`.
- The daily reconciliation note shows the Hype accounts (`creator_wallet_held`,
  `creator_debt`) as their own lines.
- Reads go through plain functions in `src/lib/db/hypes.ts` that only admins
  can call (checked inside the database functions, as the existing admin money
  functions are).

### 6.10 What the creator sees

- Wallet page: **Available**, **On hold** (each Hype's release date), and,
  only when non-zero, **You owe** with "Clear it from my balance". History rows
  for each new event type are worded through `src/lib/ledger-words.ts`.
- A **Hypes** page in the dashboard: each Hype (name or "Someone", message,
  amount, the creator's ₦ after our 5%, status and release date) and totals.
  Fans' emails are never shown to the creator.
- `hype_received` notification to the creator. Emailed under a new fourth
  email switch, "Hypes", on by default, so a popular creator can turn the
  emails off.
- The fan gets one receipt email sent directly through `src/lib/resend.ts`
  (fans aren't users, so it doesn't go through `notifications`), guarded by
  `hypes.receipt_sent_at` so it's sent once.

## 7. The public page

### 7.1 Routing

- Env: `HUB_HOST` (e.g. `pitchype.me`; `hub.localhost:3030` locally, where
  browsers resolve `*.localhost` themselves) and `NEXT_PUBLIC_HUB_URL`.
- `next.config.ts` `rewrites().beforeFiles`, all with
  `has: [{ type: "host", value: HUB_HOST }]`:
  `/` → `/hub` (the claim page); `/hype/return` → `/hub/hype/return`;
  `/l/:id` → `/hub/l/:id`; `/robots.txt` and `/sitemap.xml` → hub-specific
  route handlers; `/:handle` → `/hub/:handle`. Anything else on the hub host
  is a 404.
- On pitchype.com, `/hub/*` answers 404 (checked in the hub layout by host),
  so the pages exist only on pitchype.me and there's no duplicate content.
- The hub host has no session: the pages are public, and editing happens on
  pitchype.com.

### 7.2 The page

Top to bottom: photo (the existing profile photo), display name, handle, bio
(the existing bio), then the creator's sections in their order:
- **Socials:** icons linking to each account the creator chose to show.
- **Links:** up to 20, each a title (1–60 characters) and an https URL; one
  can be marked featured (shown larger). Icons are picked automatically from
  known domains, else a generic link icon.
- **Hype** (§6.3).
- **Work with me:** a button to `pitchype.com/creators/<handle>`, shown only
  while the marketplace profile is published.
- **Supporters:** the latest non-anonymous Hypes as name and message, no
  amounts; the creator can hide any one.

A small "Made with Pitchype" link at the bottom goes to the pitchype.me claim
page.

**Visible only when:** the Hub is published (`hub_published`), the profile
isn't hidden by an admin (`hidden_at`), and the account isn't suspended. A
suspended creator keeps their held and available money (§6.5 of CLAUDE.md);
only the page and new Hypes stop. Otherwise the page is a 404 that doesn't say
whether the handle exists.

Reports: the existing report button and `profile_reports` work on the Hub
too, with the Hub's links in what an admin sees.

### 7.3 Themes

- `hub_theme`: `porcelain`, `aurora`, `midnight`, `bold`, as in the approved
  mockup. `hub_accent`: one of 8 preset colours, each checked for contrast
  against every theme (a unit test). No free colour picker.
- Built from tokens in `globals.css` (new `--hub-*` tokens) and documented in
  `docs/DESIGN_SYSTEM.md` as a new page pattern. Fonts stay Bricolage
  Grotesque and Inter.
- Mobile first; on desktop the page sits as a centred column with the theme
  background around it.

### 7.4 Socials

- The four marketplace platforms (`influencer_platforms`) get a
  `show_on_hub boolean default false`. **This is the creator's choice per
  platform.** The directory hides handles from signed-out visitors; a creator
  who shows a handle on their Hub gives that up for that platform, and the
  editor says so in one line.
- Other platforms (Facebook, Threads, Snapchat, LinkedIn, Spotify, a
  website) go in a new `hub_social_links (user_id, platform, url)`, since
  they have no follower ranges and mean nothing to the marketplace.

### 7.5 Contact details

**(owner's spec)** Personal phone numbers aren't exposed by default. Links and
bios refuse `tel:`, `wa.me`/WhatsApp links, `mailto:` and phone numbers, using
`findContactDetails()` plus a short list of blocked link hosts, the same as
campaign briefs. Social profile links are allowed. Chat rules are unchanged.

### 7.6 Speed, caching and SEO

- The page is cached per handle (`cacheTag("hub:<handle>")`) and revalidated
  when the creator saves; images go through `next/image`.
- Views are counted by a small `navigator.sendBeacon` to an API route after
  load, so the cached page stays cached. Link clicks go through
  `pitchype.me/l/<link id>`, a 302 that records the click and redirects, like
  `/r/[code]`. Both skip bots the way `src/app/r/[code]/redirect.ts` does and
  store visitors as an HMAC (reusing `CLICK_HASH_SECRET` with a different
  prefix), counted once per visitor per day. Tables: `hub_daily_visits
  (user_id, day, visitor_hash)` and `hub_link_clicks (link_id, day,
  visitor_hash)`, unique on all three columns.
- Metadata: title "Name (@handle) · Pitchype", the bio as description,
  canonical `https://pitchype.me/<handle>`, an Open Graph image built like
  `creators/[slug]/opengraph-image.tsx`, `noindex` when `allow_indexing` is
  off.
- pitchype.me has its own `robots.txt` and `sitemap.xml` listing published,
  indexable Hubs.

### 7.7 The claim page (`pitchype.me/`)

A short page: what the Hub is, the handle checker ("pitchype.me/[ yourname ]")
with the same availability answers, and a button to
`pitchype.com/signup?role=influencer&handle=<handle>`. No statistics or
testimonials (CLAUDE.md §3).

## 8. The editor (pitchype.com dashboard)

- A new sidebar group for creators, **Creator Hub**: **My page** (editor and
  preview) and **Hypes**. The wallet stays where it is. Nothing is shown for
  features not built.
- **My page:** a form on the left, a live phone-sized preview on the right
  that renders the same component as the public page, from the form's
  unsaved values. On phones, "Edit" and "Preview" tabs.
- Form sections: handle (read-only once set; a picker for creators without
  one), Hub on/off ("Published" with the public link and a copy button),
  theme and accent, sections (on/off and order, with up/down buttons, so no
  drag-and-drop library), socials, links (add, edit, delete, reorder,
  featured), Hype on/off, supporters on/off.
- Photo, display name and bio are the same fields as the marketplace profile:
  editing them here edits them there (one record). The editor says so.
- Overview numbers above the form: views and unique visitors (7 and 30 days),
  clicks per link, Hypes received (count, total, the creator's share).
- Saving goes through Server Actions → plain functions in a new
  `src/lib/db/hub.ts`. Loading skeleton per CLAUDE.md §4a.

## 9. Data

New or changed (one migration per concern, as usual):
- `influencer_profiles`: `hub_published`, `hub_theme`, `hub_accent`,
  `hub_sections text[]` (an ordered subset of `socials`, `links`, `hype`,
  `work_with_me`, `supporters`, distinct), `hype_enabled`,
  `hype_early_release_blocked_at` and reason.
- `influencer_platforms.show_on_hub`.
- `hub_links (id, user_id, title, url, featured, position, created_at)`,
  at most 20 per creator, at most one featured.
- `hub_social_links (user_id, platform, url)`.
- `handle_reservations (handle, email, expires_at)`;
  `slug_redirects (old_slug, user_id, created_at)`;
  `influencer_profiles.handle_change_used_at`.
- `hypes (id, creator_id, reference, amount_kobo, charge_kobo, fee_kobo,
  net_kobo, total_kobo, fee_config_id, supporter_name, anonymous, message,
  email, status, paid_at, clears_at, disputed_at, reversed_at,
  hidden_from_supporters, receipt_sent_at, created_at)`. The email is never
  returned to the creator.
- `hub_daily_visits`, `hub_link_clicks`.
- `fee_config` columns (§6.2); ledger changes (§6.8).
- Notification kinds `hype_received`, `hype_reversed`; preference `hypes`.

**RLS:** default deny. Public reads go only through security-definer
functions that return the published page's fields (`hub_page(handle)`) and
the supporters list. Creators read and write their own Hub rows; read their
own Hypes without the email. Admins read everything. `hypes`, the visits and
clicks tables are written only by functions. No anon access to any table.

## 10. Tests

- pgTAP: handle reservation (race, expiry, reserved words, the unique slug,
  old slugs stay taken), the one free change (once only, existing accounts
  only, redirect written),
  `start_hype` checks, `record_hype_payment` (duplicate event, wrong amount,
  wrong currency, Hype turned off after starting), clearing (due, not due,
  disputed, with debt), early release (fee, blocked, with debt), reversal
  (from held, from available, partly into debt), debt repayment both ways,
  `request_payout` refusing on debt, balanced groups, wallets never negative,
  RLS (no public table access, the creator never sees fan emails), the
  reconciliation arithmetic with the new accounts.
- `src/lib/fees.test.ts`: `hypeCharge()` against `paystackCharge()` for every
  amount, and equal to the SQL; the seed equals `fees.ts`.
- `scripts/money-race.mjs`: double webhook; clearing job against a payout
  request; early release against the clearing job; reversal against clearing;
  `pay_creator_debt` against a Hype clearing.
- Routing: pitchype.me/<handle>, `/`, unknown paths, reserved words,
  pitchype.com/hub/* 404, at 390px.
- Existing money, campaign and directory tests still pass.

## 11. Docs to update in the same changes

CLAUDE.md (§4 layout, §5 a Hub and Hype section, §6 the Hype money rules, §8
the new kinds), `docs/PROVIDERS.md` (the second domain), `docs/DESIGN_SYSTEM.md`
(Hub themes), `docs/TODO.md` (the Paystack dispute checks; the compliance
question; anything deferred).

## 12. Left to the builder

Component structure, file names under `src/app/hub/` and the dashboard,
exact reserved-word list, the 8 accent colours (passing the contrast test),
icon matching for links, skeleton shapes, migration split, the exact wording
(plain, CLAUDE.md tone), and the order of tasks, keeping Hype's money parts
behind the page and editor so the page can ship first if wanted.
