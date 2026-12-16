# Tracked links on fixed-price hires

Status: design, not built. Date: 2026-12-16. Source: `docs/TODO.md` §22.

## 1. Problem

On a fixed-price hire the business sees only what the creator reports: views, likes, comments and shares, labelled self-reported. The only connected figures are TikTok reads, and only where the creator connected. A business cannot tell whether a post sent anyone to its page.

A tracked link gives the business a count Pitchype made itself: clicks per day, where visits came from, and clicks per creator, for every platform.

## 2. Goal and non-goals

Goal: every fixed-price hire with a destination URL gets one tracked link, and its clicks show on the business campaign page and in the results CSV, measured by us.

Non-goals:
- No money. A fixed-price hire is still paid once, at the agreed price. Clicks never change the price, the fee, the escrow or a wallet.
- No effect on the hire's outcome. Clicks don't count toward checkpoints, final requirements, submission, review or auto-release.
- No replacement of self-reported figures. Clicks sit beside them.
- No change to the per-click product, its cap, hold or settlement.

## 3. Decisions

These were agreed on 2026-12-16:

1. **Per hire.** Each fixed-price hire gets its own link, so clicks attribute to one creator.
2. **Locked destination.** The business sets the destination URL on the campaign. It locks on submit, as it already does for per-click campaigns.
3. **Results only.** Clicks show in results and the CSV, never in a rule.
4. **Same privacy as today.** Visitors are an HMAC with `CLICK_HASH_SECRET`, never a raw IP. Retention is the same as per-click links, pending the open question in §10.

## 4. How it works

### 4.1 Reuse the tracked-link tables

`tracked_links` and `link_clicks` already count hits, filter bots and previews, and redirect through `/r/[code]`. Reuse them rather than add a second set of tables.

Today the rows are made only for per-click campaigns, in `start_engagement()` (`supabase/migrations/20261125100100_hire_checkpoints.sql`, around line 566). The change: make the row for any campaign with a destination URL, not only per-click ones.

The per-click rules are the risk. Four things must stay per-click only:
- the cap (`record_click` refuses past `cpc × budget`),
- billability (`is_billable` drives payment),
- settlement (`settle_click_hire`, `settle_due_click_hires`, the admin release preview),
- the "How it went" totals (`campaign_click_results`).

Each of these must filter on `payment_model = 'per_click'`. A fixed-price row must never be billable money. A migration adds that filter where it is missing and a test proves it.

### 4.2 Recording a hit

`/r/[code]` already records and redirects. For a fixed-price hire, `record_click()` applies the same filters:
- preview and bot hits are not counted,
- one count per visitor per link per 24 hours,
- at most 20 hits a minute per visitor (rate limit).

It skips these per-click rules: the cap, the hire-must-be-`in_progress` check, and the end-of-window check (see 4.3).

The redirect still happens if recording fails, as today.

### 4.3 When clicks count

From the hire's start (`started_at`) until the hire settles. A hire that never starts gets no link.

This differs from per-click, which stops at `deliver_by`. For a fixed-price hire the business may still be looking at results after the deadline, so the count runs until settlement. The end is the hire's settlement, so the number is fixed once money moves.

### 4.4 Where the creator sees the link

The creator's job page shows the link with a copy button and, once there are clicks, a count for their own link only. No per-visitor data and no source breakdown on the creator side in v1.

### 4.5 Where the business sees it

On the campaign page, a "Clicks" section sits beside "How creators are doing", with:
- total clicks and clicks per creator,
- clicks per Lagos day (CSS bars, as on the per-click pages),
- sources, where we know them (the same source list as `link_clicks`).

Labelled "Counted by Pitchype". The results CSV gains a `clicks` column and a `clicks_source` column, one row per creator.

Refunded hires stay out of the totals, as in the results table.

## 5. Data changes

- `campaigns.destination_url`: exists for per-click campaigns. Allow it on fixed-price campaigns too, optional, https only, same checks as now (`src/lib/campaign.ts`). Lock on submit.
- `start_engagement()`: create the `tracked_links` row when the campaign has a destination URL, for any payment model.
- `record_click()`: accept fixed-price links, with the filters in 4.2 and no cap or window checks.
- Money functions (`settle_click_hire`, `settle_due_click_hires`, `settlePreview`, `clickEarnedKobo`, `campaign_click_results`): restrict to `payment_model = 'per_click'`. Confirm each one by reading it.
- No new table. One migration, timestamped after the latest in `supabase/migrations/`.

## 6. Tests

- pgTAP: a fixed-price hire gets one link; a hit is counted and never billable; the cap, hold and settlement ignore fixed-price links; a campaign without a destination URL gets no link.
- pgTAP: `campaign_click_results` and settlement give the same numbers with and without fixed-price links present.
- Unit: the destination URL check accepts the same URLs as for per-click.
- Race (`scripts/money-race.mjs`): one scenario with a fixed-price click against settlement, to show it can't move money. Lock order is unchanged: hire, then link.

## 7. Build order

1. Migration: destination on fixed-price campaigns, link creation in `start_engagement()`, the filters on the money functions.
2. `record_click()` branch for fixed-price links, with tests.
3. Business campaign page section and CSV columns.
4. Creator job page link and own count.
5. Update `docs/TODO.md` §22 and CLAUDE.md §5 in the same change.

## 8. Not in this change

- Per-visitor analytics for creators.
- Using clicks in any rule, score or ranking.
- Clicks for hires in a rate-card campaign (`source = 'rate_card'`): they get a destination only once the business sets one on the hidden campaign, which needs its own decision.

## 9. Risks

- **A money path reads fixed-price links.** Mitigated by the `payment_model` filter in 4.1 and the race test. This is the one risk that matters.
- **Clicks read as performance.** A click count with no sale data can look like a conversion rate. The page says "Counted by Pitchype" and shows no rate.
- **Lock on destination.** A business with a broken URL can't fix it after submit. Support can, as for per-click, but this needs a note in the help copy.

## 10. Open questions

1. Retention for `link_clicks` on fixed-price hires: the same as per-click, or shorter? (Per-click retention is not yet written down.)
2. Should a creator see the count of clicks on their own link before the business does? Proposed: yes.
3. Rate-card hires (section 8): do they get a destination in v1? Proposed: no.
