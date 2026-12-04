# Rate card: creators list fixed prices, brands request a service, the creator accepts, the brand pays

Date: 2026-12-03. Builds on the Creator Hub (`2026-12-02-creator-hub-design.md`) and its redesign (`2026-12-03-hub-redesign-design.md`). Branch `creator-hub`, not yet merged.

## 1. Intent and why

Creators want to sell what they do at a price, and brands want to see that price and act on it without a campaign. The owner's words: a creator creates a rate card; it is public on their Hub; prices are a fixed default; a brand that taps a line signs up or signs in as a business, lands on the creator's profile with that service already selected, and completes payment like a normal campaign. Because a creator may not want to work with certain brands, the brand makes a **request first**, the creator accepts or declines, and **payment comes after acceptance**.

Why it matters: it turns the Hub from a link page into a storefront, and it gives businesses a second way in (influencer-led, CLAUDE.md §1), which today exists only as chat.

## 2. Goals, non-goals, anti-goals

**Goals**
- A creator builds a rate card (up to 12 lines) on their profile and it shows, publicly, on their Hub and their public profile.
- A brand taps a line, signs up or in as a business, and sends a request (a short brief and a quantity) from the creator's profile with the line preselected.
- The creator accepts or declines. An accepted request becomes a normal hire waiting for payment (48 hours to pay), then everything is as today: escrow, work, submission, review, auto-release, disputes, payout.
- The price on a request is frozen when it's sent. A brand can't haggle on it.

**Non-goals (decided)**
- Hires that don't need a campaign (see §4, approach B). Several different lines in one request, counter-offers, custom quotes, packages and discounts, revision counting, tips on orders.
- Pay-per-click orders, attachments on requests.
- A creator's "brands I won't work with" list (idea for later; declining covers it).
- Showing the card for a creator whose marketplace profile isn't published.

**Anti-goals** (a failure even if it technically works)
- Any change that lets money move on a request before the creator accepts, or that skips escrow.
- Any change to the behaviour of existing money functions (`start_payment`, `record_card_payment`, `settle_money`, `settle_engagement_internal`, `approve_application`, `start_engagement`).
- Rate-card orders showing up where businesses and creators browse campaigns, in admin review queues or in campaign counts.
- Spam: a creator's inbox flooded by one brand, or by many.

## 3. Constraints

- CLAUDE.md as ever: plain functions in `lib/db/<domain>.ts`, business rules in the database for anything two people can race on, RLS on every table, integer kobo, no new dependencies, design-system tokens, 390px first, skeleton loaders.
- Fees as §6.1: the creator's price is what they earn before our 5%; the business pays price plus 5% on top (minimum ₦500 each side). A rate card changes no fee rule.
- Notifications as §8: a new emailed kind needs a case in `src/lib/notifications.ts` and `src/lib/notification-email-copy.ts`.
- Identity gates (switched off for the MVP, §5) apply as for applying and hiring when switched on.
- The campaign constraints the hidden campaign must satisfy: title 5–100 characters, brief 20–3,000, fixed price ≥ ₦5,000 in whole naira, one place, dates in order.

## 4. Approaches considered

- **A. An accepted request becomes a private, one-place campaign created behind the scenes (chosen by the owner).** One database function, called by the creator, creates the campaign, its platform and deliverable rows, an approved application and the hire waiting for payment, mirroring what `approve_application()` does. Everything after is today's code. New code sits at the edges: the card, the request, the hiding of these campaigns from listings and queues.
- **B. Hires without a campaign.** Cleaner long term, but every page and function that reads a hire's title, brief, deliverables and dates through its campaign (11+ migrations, 11 data-access modules) would need to change, on live money paths. Not needed for anything asked.
- Creating the campaign at request time instead of at acceptance was dropped: declined and lapsed requests would leave junk behind.

## 5. The design

### 5.1 The rate card (data and editing)

`rate_card_lines`: `id`, `user_id` (the creator's profile), `platform`, `kind` (the existing deliverable kinds: Instagram reel, post, story; TikTok video; YouTube video, Short; X post, via `deliverable_kind_allowed`), `price_kobo` (whole naira, ₦5,000 to ₦1,000,000), `turnaround_days` (1–30, default 7), `note` (optional, 1–120 characters, contact details refused like briefs), `position` (1–12), `active`. One line per creator, platform and kind. A line's platform must be one the creator has on their profile. Written only through the creator's own session under RLS (or functions, builder's call); read through the public function below.

- **Editing:** a "Rate card" section on **Your profile** (`/profile`), beside About. Add, edit, reorder, switch off, remove. My page links to it.
- **The starting rate:** while a creator has at least one active line, `influencer_profiles.starting_rate_kobo` is set to their cheapest active price by the database (a trigger on the lines), and the About form shows it read-only ("Set by your rate card"). With no lines, the typed value is used as before.
- **Public read:** one `security definer` function returns the active lines for a handle whose marketplace profile is listed (`listed_creators`), and nothing for anyone else. **Rates are public for creators who publish a card**, overriding the directory decision that hides rates from signed-out visitors (`docs/creator-directory-decisions.md` §2, to be updated). The existing starting-rate gating is otherwise unchanged.

### 5.2 Where it shows

- **The Hub:** a new "Rate card" section (`rate_card` added to `HUB_SECTIONS` and to `hub_sections_valid()`), after Links by default, orderable like the others and drawn in the page flow. A migration appends `rate_card` to every existing `hub_sections`, so existing creators get it, and it draws nothing unless they have an active line and a listed marketplace profile. `hub_page()` returns the lines (one new `rateCard` key, another `create or replace` that keeps everything else exactly as it is). Each line is a card: platform mark (the Hub's `BrandMark`), "Instagram reel", the price, the turnaround, the note, and a Request button that goes to the creator's profile with the line selected.
- **The public profile** (`/creators/<handle>`): the same lines, with `?line=<id>` highlighting one.
- **Previews:** the editor's preview shows the card inert, like the rest.

### 5.3 Requesting

On the creator's profile, a "Request this" panel:
- **Signed out:** shows the line and a sign up / sign in button as a business. The sign-up and sign-in flows carry a validated relative `next` (starts with a single `/`, no scheme or `//`, never an open redirect) and the role preselected (`?role=business`), and return to the same profile with the same `?line=` after. The builder adds only the smallest return path the auth flow lacks.
- **Signed in as a creator or admin:** told to use a business account.
- **Signed in as a business:** a form: the line (changeable among the creator's active lines), quantity 1–5, and a brief of 20–2,000 characters (contact details refused as everywhere; not a strike). It shows the creator's price, quantity × price, our 5% on top, and the total the brand will pay *if accepted*, with the line "You pay only after they accept."
- **Limits:** one open request per brand per creator; at most 5 open requests per brand overall. A brand that is suspended, blocked by or blocking the creator, or has failed `check_standing()` is refused. When identity checks are switched on, the brand must be verified to send.

### 5.4 The request's life

`rate_card_requests`: `id`, `business_id`, `creator_id`, `line_id` (null if the line is later deleted), the frozen copy `platform`, `kind`, `quantity`, `unit_price_kobo`, `turnaround_days`, `brief`, `status` (`pending`, `accepted`, `declined`, `lapsed`, `withdrawn`), `decline_reason` (optional, 2–200 characters, contact details refused), `expires_at` (5 days after sending), `decided_at`, and, once accepted, `campaign_id` and `engagement_id`. Changes go through database functions only, which check the caller and lock the request row first: `send_rate_request()`, `accept_rate_request()`, `decline_rate_request()`, `withdraw_rate_request()`, and `lapse_rate_requests()` (run by the daily `review-deadlines` job, and applied lazily whenever a request is read or acted on, as engagement lapses are, so the stored status never lags what a person sees).

```
pending ──creator accepts──► accepted ──► hire awaiting payment (48h) ──► as today
   ├─creator declines (optional reason)──► declined
   ├─business withdraws──► withdrawn
   └─5 days, no answer──► lapsed
```

**`accept_rate_request(request)`** (the creator; the creator is listed, not suspended, in standing, not blocked with the brand; the brand not suspended; identity gates when on) in one transaction, under the request lock, creates:
1. a `campaigns` row owned by the business: title like "Instagram reel × 2 for @handle", the brief from the request, fixed price `quantity × unit_price` (the price per creator), one place, status such that no campaign list can show it (never `open`; the builder confirms which status the hire functions need and that `start_engagement()`, submissions, disputes and settlement don't test the campaign's status), `source = 'rate_card'` (a new column, default `'campaign'`), dates set so the campaign's own checks hold: applications close and post-from today (Lagos), **deliver-by = today + 2 days (the pay window) + the line's turnaround**, ends-on = deliver-by; no checkpoints;
2. its `campaign_platforms` and `campaign_deliverables` rows;
3. an application for the creator, already `approved`, inserted (not updated into approved, so the application triggers don't tell the creator they were hired by themselves);
4. the hire (`engagements`) with the same columns and snapshots `approve_application()` writes, `agreed_price_kobo` = the request's frozen total and `pay_by` = 48 hours from now; then stores `campaign_id` and `engagement_id` on the request and notifies the brand.

`approve_application()` and every money function stay as they are; the builder reads the former and mirrors its insert, never calls or edits it. The first-campaign admin review is skipped: the creator has read and accepted this exact brief, and it is seen by nobody else.

After this the brand pays from the hire's existing pay page, with today's non-refundable-fee notice. If they don't pay in 48 hours the hire lapses as any unpaid hire does; the creator can't be hired again through the same request (the brand sends a new one).

### 5.5 Where it appears for each side

- **Creator:** a "Requests" tab in their work area (`/applications` family, builder's call on placement) listing pending requests with the brief, quantity, price and expiry, and Accept / Decline; decided ones as history. After acceptance the hire is in Your work as any hire.
- **Business:** "Requests" under Hires or Campaigns: each request's state, a Withdraw button while pending, and, once accepted, a button to the hire's pay page.
- **Hidden from campaign surfaces:** creator browse, the business campaign list (the hire appears under Hires like any other), the admin campaign review queue and open-campaign counts all filter on `source = 'campaign'`. Admin money, dispute and escrow pages show these hires as normal ones.

### 5.6 Notifications (§8)

`rate_request_received` (to the creator, with the line, quantity and total), `rate_request_accepted` (to the brand, with a link to pay), `rate_request_declined` (to the brand, with the reason if given), `rate_request_lapsed` (to the brand). All emailed `always` (acting on them is time-sensitive and money-related). Sent by the database functions that make the change, never to the person who acted; the creator isn't told about a lapse or a withdrawal beyond the request leaving their list.

### 5.7 Security and abuse

RLS on both tables: a creator manages their own lines and reads requests addressed to them; a brand reads its own requests; admins read all; nobody writes requests directly. Functions are revoked from `public` and `anon` and granted to `authenticated`, checking role and ownership inside. The brief and the note are checked for contact details; the public function exposes no email, id of a user, or hidden-profile data. Requests aren't sent to hidden, suspended or unpublished creators (the same 404-without-hints stance as the Hub).

## 6. Documentation to update with the change

CLAUDE.md §5 (a "Rate card" subsection), §8 (the four notification kinds), §12 (decisions below); `docs/creator-directory-decisions.md` (rates public for creators with a card); `docs/DESIGN_SYSTEM.md` (the Hub's rate-card cards and the request panel); `docs/TODO.md`.

## 7. Testing and checks

- **pgTAP** `rate_card.test.sql`: constraints (price, kind allowed for platform, one line per kind, 12 lines, a platform the creator doesn't have); RLS and grants (who reads and writes what; `anon` sees only active lines of listed profiles); send, accept, decline, withdraw, lapse and their refusals; a frozen price survives a card edit or delete; accepting makes exactly one campaign, application and engagement with the right amounts and a 48-hour pay window; none of it is listed or counted anywhere campaigns are; one open request per brand per creator and the cap of 5; blocked, suspended and unlisted parties refused; the starting-rate trigger.
- **Race script** (`scripts/money-race.mjs`, new scenarios): accept twice at once, accept against withdraw, accept against the lapse job, one brand sending two requests at once.
- **Unit tests** for the pure rules in `src/lib/rate-card.ts` (price, quantity, turnaround, brief and note checks, the total and fee preview, expiry and deliver-by dates) and for the new notification and email cases.
- **Real browser, 390px and desktop, throwaway database only:** card editing; the Hub and profile display; signed-out tap → sign-up → back on the profile with the line selected → request; creator accepts; the brand lands on the pay page with the right total; decline and lapse messages; a creator account tapping a line.
- Full unit, lint, type, pgTAP and a production build as before. Existing money tests untouched and green.

## 8. Left to the builder

Table and function names beyond those given; the exact status the hidden campaign uses and any trigger that needs a dedicated internal path (never by weakening a trigger for ordinary callers); the request panel's layout; where the Requests tabs sit; the profile's Rate card editor layout; whether the hub function and the profile function are one; the exact auth return mechanism. Anything touching money functions, fees or what a decline or lapse does to money (nothing: none has moved) is not the builder's call.

## 9. Calls made without the owner (check these)

1. **Deliver-by is fixed at acceptance** (today + 2 days + the turnaround), not at the creator's start, because a campaign's dates are locked once it exists and changing the start function is out of bounds. A creator who starts at once gets a little longer than the turnaround.
2. A request lasts **5 days**; the limits are **1 open per brand per creator, 5 open per brand**; a quantity of **1–5**; at most **12 lines**; a line price from **₦5,000 to ₦1,000,000**.
3. **The starting rate follows the cheapest active line** and is read-only while a card exists.
4. **Existing creators get the `rate_card` section appended** to their Hub sections by a migration; it shows only once they have a line.
5. **Skipping the first-campaign admin review** for these orders.
6. **Rates are public for creators with a card**, though the plain starting rate stays gated.
7. A creator isn't notified when a request lapses or is withdrawn.
8. The request page is the creator's profile, not a separate page, as the owner described.
