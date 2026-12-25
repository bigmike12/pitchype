# Cost per click by niche

Written 2026-12-25. Status: approved 2026-12-25 and built.

## Why

A business running a pay-per-click campaign can pay as little as ₦50 a click, and
₦50 is the only number the field shows (as its minimum and its example). Most
will type it. A click from a niche with more at stake, such as finance, is worth
more, and a low rate draws fewer creators.

## Goals

- The lowest price and the suggested price depend on the campaign's niche.
- An admin sets both, without a code change.
- The form leads the business to the suggested price, not the minimum.

## Not doing

- Working out prices from past campaigns. There is almost no click data yet.
- Prices by platform, content style or what the click is for.
- Any change to fixed-price or UGC campaigns, to the ₦5,000 minimum budget per
  creator, or to how clicks are counted and settled.

## Must never happen

- A submitted, waiting or live campaign's terms changing because an admin changed
  a price.
- A suggested price shown as a market rate or a promise of results. It is our
  suggestion.

## Approaches considered

| Approach | Good | Bad |
|---|---|---|
| **Price by niche (chosen)** | The form already asks for niches | A niche also limits who can apply (see below) |
| Price by what the click is for (sale, sign-up, install) | Tracks a click's value better | A new question, and a business can answer with whatever is cheapest |
| Price worked out from agreed rates | Follows the market | No data yet |

## How it works

### Prices

An admin keeps one **general** price and, optionally, one for any niche. Each is
a minimum and a suggested price, in whole naira. The minimum is never under ₦50
and the suggestion is never under the minimum. A niche without its own price uses
the general one.

With several niches chosen, the highest minimum applies, and so does the highest
suggestion.

Starting values (judgement, not data; change them on the admin page):

| | Minimum | Suggested |
|---|---|---|
| General | ₦50 | ₦100 |
| Finance and business | ₦100 | ₦200 |
| Tech and gadgets | ₦100 | ₦200 |

For scale: Nigerian agency blogs put ad-platform clicks at roughly ₦30–₦300
(Facebook) and ₦20–₦200 (TikTok), and disagree with each other. I found no figures
for creator clicks by niche.

### A per-click campaign needs a niche

Without this, leaving niches empty would be the way to pay the general minimum.

**The cost:** niches are also a requirement to apply. A per-click campaign can no
longer be open to creators of any niche. A business that wants a wider pool picks
more niches (up to the current limit) and pays the highest of their minimums.

A business can still pick a cheaper niche than its real one. Every per-click
campaign already goes to admin review, which is where that would be caught.

### The business's form

- The niche field says it is required once "per click" is chosen.
- The price field is filled with the suggested price for the chosen niches, and
  follows the choice until the business types its own. A saved draft keeps its
  saved price.
- Under the field: "At least ₦100 for Finance and business. We suggest ₦200."
- This replaces the line "We don't show a typical rate for your niche yet".
- The "lowest rate we allow" warning appears at the niche's minimum, not at ₦50.
- A price under the minimum, or no niche, is refused when the draft is saved and
  again when it is published.
- The budget per creator must still be a whole number of clicks. The message that
  offers prices that fit offers none under the minimum.

A higher price buys fewer clicks from the same budget: ₦5,000 is 100 clicks at
₦50 and 25 at ₦200.

### Freezing the minimum

When a campaign leaves draft, the minimum that applied is stored on it. Admin
price changes after that don't touch it. A campaign sent back to draft takes the
current price when it is sent again. Campaigns published before this have none
and keep ₦50.

### Creators proposing a rate

A creator's proposed rate must be at least the campaign's stored minimum, so the
floor can't be undercut at the last step. The apply form shows that figure. This
is new: today any rate from ₦50 is allowed. Rates already proposed stay.

### The admin page

"Click prices", beside "Platform links" under campaign review: a row for the
general price and one per niche, each with its minimum and suggestion. A niche's
price can be removed, which returns it to the general one. The general price
can't be removed.

### Public pages

The page for businesses says "from ₦50". It will stop naming a figure.

## For the builder

**Database (one migration, deployed before the code):**

- `click_prices` (niche, or null for general; `min_kobo`; `suggested_kobo`; who
  and when), with the starting values. Admins read the table. Businesses also read it (RLS).
  Writes go through admin-only functions.
- `campaigns.min_cpc_kobo`, which no business can write.
- A trigger on `campaigns` for leaving draft, like
  `campaigns_content_style_guard`: refuse a per-click campaign with no niche
  (`niche_required`) or a price under the minimum (`cpc_below_minimum`), else
  store the minimum. `transition_campaign()` is not re-created.
- `set_application_rate()` refuses a rate under the stored minimum
  (`rate_below_minimum`).
- `campaign_card()` and `my_applications()` return the stored minimum.

No ledger, escrow, settlement or click-counting function changes. Hires keep
reading their own agreed rate.

**Code:** one pure function picks the price for a set of niches, used by the form
and by the save check. `MIN_CPC_NAIRA` stays as the absolute floor.
`fittingRatesNear` and the creator's rate check take the minimum as an argument.

**Tests:** database (who can write prices, the publish refusals, the stored
minimum surviving a price change, the creator floor); unit (highest of several
niches, fallback to general, the form checks); a browser check of the form at
390px and 1280px.

**Docs:** the pay-per-click bullet in `CLAUDE.md` §5.

**Left to the builder:** exact wording, the admin page's layout, and file names.
