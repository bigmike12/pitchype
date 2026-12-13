# Clicks per 1,000 followers (piece 4 of the audience check)

Date: 2026-12-13. Status: built 2026-12-13. Deviations: the database function is the batched `creator_click_rates(creators uuid[])`, not `creator_click_rate(creator uuid)`; the migration is `20261213100000_creator_click_rates.sql` and its test `supabase/tests/creator_click_rates.test.sql`; the gate is the no-argument `viewer_sees_creator_details()` (not `(creator)`); clicks are counted from the `tracked_links.billable_clicks` counter of settled, started hires rather than `link_clicks` rows; 3 or more hires under 1,000 verified followers reads "Not enough followers yet" (a ruling); admins see the figure in the `/admin/verification` list, not on `/creators/<handle>`. Builds on the audience check (`docs/superpowers/specs/2026-11-27-audience-check-design.md`), the connected accounts (`docs/superpowers/specs/2026-12-12-youtube-connect-design.md`) and pay per click (`docs/superpowers/specs/2026-11-18-pay-per-click-design.md`).

## Intent

On a settled pay-per-click hire, the business pays for billable clicks on the creator's tracked link. Clicks per 1,000 followers tells a business how many billable clicks a creator's audience produces for every 1,000 followers. It lets a business compare a 2,000-follower creator with a 200,000-follower creator on one scale.

## Goals

- One number per creator: billable clicks per 1,000 followers, across all their settled per-click hires.
- Visible to signed-in businesses and to admins, and nobody else.
- Honest about small samples: no number until there is enough to mean something.

## Non-goals

- No public figure: not on the Hub, `/creators/<handle>`, signed-out pages, share images, `llms.txt` or JSON-LD.
- No sorting or filtering by the figure, in Find creators or anywhere else.
- No money effect. Nothing here touches a hire, a wallet, escrow or a fee.
- No stored table. The figure is computed on read.
- No new wording such as "good", "fake" or "bought". The figure is a plain number with a plain explanation.

## Anti-goals

- A score that a creator can see and game by changing their follower count, or a number a business mistakes for a grade.

## Definitions (my calls, marked)

- **Clicks:** rows in `link_clicks` with `is_billable = true`, on a tracked link belonging to a **settled** per-click hire (`engagements.status` in `accepted`, `refunded`, or `auto_released`) of this creator. Bots, previews, blocked channels and over-cap hits are already excluded by `is_billable`. Clicks on unsettled hires are left out so the figure cannot move after settlement. *(My call: settled only, because the hold window is when clicks still count.)*
- **Followers:** the creator's current verified follower count, summed over the platforms they have a verified count on. Self-reported ranges do not count. A creator with no verified count gets no figure. *(My call: verified only, so the denominator is never a guess.)*
- **Rate:** `billable clicks × 1000 / followers`, shown to one decimal place and rounded half-up. Computed in integers in the database (no floats).

## Minimum sample

A figure shows only when the creator has **at least 3 settled per-click hires** and **at least 1,000 followers** in their verified counts. Below that: "Not enough hires yet", with no number. *(My call: 3 hires and 1,000 followers. The cost if wrong is a noisy figure shown early; both are constants in one place and easy to move.)*

## Where it shows

- **Business:** on the creator's profile as the business sees it (`/business/creators/[slug]`), and on the applications list beside the creator's other figures. Each figure has one sentence of explanation and the sample size ("From 4 settled hires").
- **Admin:** on the creator's admin view, with the same sample size.
- **Creator:** not shown on their own profile in this piece. *(My call: it's the business's comparison tool; creators can ask later.)*

## How it is enforced

- A database function `creator_click_rate(creator uuid)` returns the clicks, the hire count, the follower total and the rate, or null when the minimum isn't met. It is `security definer` with `set search_path = ''`, and grants `execute` to `authenticated` only through a visibility check inside the function: it answers only when `viewer_sees_creator_details(creator)` is true, else it answers null. It must be the same gate that protects the creator's audience figures and ratings.
- The app reads it only through `src/lib/db/click-rate.ts` (the one data-access file, per CLAUDE.md §2a) and never builds the number in the UI.
- Signed-out visitors, the Hub and `llms.txt` never call it.

## Files

- Create: `supabase/migrations/<timestamp>_creator_click_rate.sql` (function and grant).
- Create: `supabase/tests/creator_click_rate.test.sql` (pgTAP: rate arithmetic, minimum sample, billable-only, settled-only, verified-only, visibility for signed-out, creator, other business, admin).
- Create: `src/lib/click-rate.ts` (pure: the words and the rounding of a figure that already came back as integers, unit tested).
- Create: `src/lib/db/click-rate.ts` (the only caller of the function).
- Modify: the business creator page and the applications list to show the figure. Modify the admin creator view the same way.
- Modify: `CLAUDE.md` §5 (one short paragraph under pay per click) and `docs/PROVIDERS.md` only if a provider dependency is added (none expected).

## Tests that matter

- A creator with 2 settled hires shows no figure; with 3 it does.
- Unsettled hires and non-billable clicks never count.
- A creator with only self-reported counts shows no figure.
- A signed-out visitor, a creator viewing their own figure and an unrelated business all get null from the function.
- The rate is exact: 300 billable clicks on 10,000 verified followers is 30.0.

## Open for the owner

- None blocking. The calls above (settled only, verified only, 3 hires and 1,000 followers, no creator view) are mine and are easy to change before the plan is written.
