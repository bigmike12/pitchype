# Start from a goal

Date: 2026-12-25. Status: approved by the owner and built on 2026-12-25.

## Why

"New campaign" asks a business to choose between an influencer campaign and a
UGC campaign, and later between a fixed price and pay per click. A first-time
business doesn't think in those words. It thinks "I'm launching something",
"I need videos for my ads" or "I want people on my website".

## Goals

- A business picks what it wants to achieve and lands in the right form with
  the right choices already made.
- Every choice stays visible and editable.

## Not in this change

- No database change. The goal isn't stored on the campaign, so we can't report
  which goals businesses pick.
- No change to money, fees, review rules or what creators see.
- No new campaign type, payment model or form step.
- No AI-written briefs.

**What would make this a failure:** a business publishing our example text as
its own, or being surprised at the last step by a rule the goal should have
mentioned at the start.

## What the business sees

`/business/campaigns/new`:

```
New campaign
What do you want to achieve?

[ Launch a product ]   [ Get content for your ads ]   [ Drive visits to your link ]

Or start blank: Influencer campaign · UGC campaign
```

| Card | Words under the title |
|---|---|
| Launch a product | Creators show what's new on their own accounts. You pay each one a fixed price. |
| Get content for your ads | Creators make videos you can use in your own ads. |
| Drive visits to your link | Creators share your link and you pay per real visit, up to a budget. |

After picking one, the usual form opens with the line "Set up to launch a
product. Change anything you like." (worded per goal) and a "Change goal" link
back to the cards.

## What each goal fills in

Anything not listed starts as it does today.

| Setting | Launch a product | Get content for your ads | Drive visits |
|---|---|---|---|
| Form | Influencer | UGC | Influencer |
| How you pay | Fixed price | Fixed price (UGC only has this) | Per click |
| Posts per creator | 1 Instagram reel, 1 Instagram story | n/a (1 piece) | 1 Instagram story |
| What is made | n/a | Video | n/a |
| Content style | Product demo | Creator decides | Creator decides |
| Usage rights | n/a | Paid ads | n/a |

**Never filled in:** price, cost per click, number of creators, dates, the link,
or any text. Those are the business's decisions.

Reasons for the narrow choices:

- **Instagram only.** Each platform listed is also a requirement to apply, so
  adding TikTok would shut out creators who only have Instagram.
- **Paid ads only.** Creators agree to the rights before applying. We shouldn't
  ask for more use than the goal needs.
- **A style on every goal.** Publishing refuses a campaign without one. The
  design first left it unchosen for ads, and testing showed the draft couldn't
  be published.
- **A story for visits.** A story can carry a tappable link; a reel caption
  can't.

## Guidance in the text fields

A hint stays under the field while the business types. A grey example shows in
the empty field and is never saved.

| Goal | Field | Hint | Grey example |
|---|---|---|---|
| Launch | Brief | Cover what's new, who it's for, where to buy it, and the one thing every post should say. | We're launching a ginger zobo in 500ml bottles. Show yourself trying it and tell your followers where to buy it. |
| Ads | What should it achieve? | What the ad should make someone do or understand. | Show how easy it is to open and drink. |
| Ads | Brief | Cover what to show in the first three seconds, what to say about the product, and what to leave out. | A short upright video of you opening and tasting our zobo, in good light, with no other brands in shot. |
| Visits | Brief | Cover what's behind the link and why someone should tap it. | Our online shop delivers zobo across Lagos. Tell your followers why you'd order and point them to your link. |

## The link warning for "Drive visits"

A campaign with a link can't be submitted unless the link is on a website the
business has verified, or on a platform we list. Today that refusal comes at the
end of the form. For this goal, a notice shows at the top:

> Your link has to be on a website you've verified, or on a platform we
> support. [Verify your website](/account#websites)

Verifying needs a DNS record, so a business may need to stop and ask whoever
manages its domain.

## Approaches

| Approach | What it means | Trade-off |
|---|---|---|
| **A. Pre-fill choices, guide the text (recommended)** | As above | Smallest. The business still writes its own brief. |
| B. Also type a brief template into the box | The field starts with text containing gaps to fill | Faster to write, but a trusted business skips review, so unfilled gaps could reach creators. It would need a check to block them. |
| C. Ask three or four questions and compose the brief | A new first step | Helps most with writing, but it is more code and more wording to maintain, before we know that writing the brief is the problem. |

This design takes A. My earlier summary said the launch goal would open "with a
launch brief"; A gives guidance for the brief instead of writing it.

## How it's built

- `src/lib/campaign-goals.ts` (new): the three goals as plain data, their
  starting values and words, and a function that reads `?goal=`.
- `campaigns/new/page.tsx`: the three cards and the blank links. `?goal=launch`,
  `?goal=ads` and `?goal=visits` open a form. `?type=influencer` and
  `?type=ugc` keep working and start blank.
- `campaign-form.tsx` and `ugc-campaign-form.tsx`: an optional `preset`, used
  only for a new campaign. Editing a saved draft ignores it.

The other "New campaign" buttons already lead to this page, so they need no
change.

## Done means

- Unit tests: each goal opens the right form with values the form's own lists
  accept, and an unknown goal falls back to the cards.
- Lint, type-check and the test suite pass.
- Seen in a browser at 390px and 1280px: each goal through to a saved draft,
  both blank links, and editing an existing draft.
