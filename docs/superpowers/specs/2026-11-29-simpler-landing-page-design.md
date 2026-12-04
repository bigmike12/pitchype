# A simpler landing page

Date: 2026-11-29 · Branch: `landing-simplify`

## Why

A marketing friend's feedback: the home page has too much text. Most visitors
won't read it, and Nigerian audiences respond better to visuals than to
paragraphs. Goal: someone understands Pitchype in **10 seconds or less**, from
either side (creator or business). The detail moves to pages of its own.

Pitchype is both creator- and business-centric today. The long-term goal (a
full marketing suite for businesses, a "Chief Marketing Officer") is not
claimed on the page: copy covers only what is built (CLAUDE.md §3, §4a).

Research behind the copy (2026-11-29): the Nigerian market's trust problem
runs both ways (brands say creators take money and don't deliver; creators
say brands pay late, never, or in products), so the headline is about both
sides being safe, not about one side. Two-audience pages work best with one
shared message, then a clear split into each side's own page. Local rivals
(Tikora, Dyal, Hulia, Meso) also say "escrow", so the first screen says it
plainly and what sets Pitchype apart (7-day auto-release, no follower minimum,
fees shown up front) sits one tap away.

## Goals

- Home page around 250 words (today about 1,500).
- The first screen says what Pitchype is, for both sides, with the money flow
  shown as a picture, not explained in sentences.
- Every piece of detail that leaves the home page still exists somewhere a
  visitor can reach in one tap.

## Non-goals

- No change to `/for-creators`, `/for-business` or their copy, except where a
  removed home section's anchor pointed into them.
- No new illustrations, photos, video or animation library.
- No A/B testing or analytics events.

## Anti-goals (failure even if it "works")

- A first screen that still needs reading to understand.
- Content hidden behind tabs or toggles to look short.
- Anything that overstates: no promise that every deal pays out regardless of
  the work, no unverified figures, no brand logos (§3, §4a).
- Broken links: every header, footer and in-page link to a removed `/#…`
  anchor is repointed.

## Approaches considered

1. **Short home + a new `/pricing` page (chosen).** The home page keeps a hero,
   the creator search, two audience cards, one fee line, four FAQs and a join
   band. The rest moves or is already on the audience pages.
2. **Short home, no new page.** Less work, but fees would live only inside each
   audience page, and someone tapping "Pricing" couldn't see both sides at
   once. That undercuts "honest fees".
3. **One home page with an "I'm a business / I'm a creator" switch.** Needs
   client JavaScript, Google sees only one side, and the text is hidden, not
   removed. Works against the reason for the change.

The owner chose 1.

## The new home page, top to bottom

```
┌ Brand deals that pay. Every time.                         ┐
│ Businesses hire creators on Pitchype. We hold the payment │
│ until the work is done, so creators get paid and          │
│ businesses get the work.                                  │
│ [Hire creators]   [Get paid for content]                  │
│                                                           │
│ [🔒 ₦50,000 agreed ] → [📱 Creator    ] → [✅ Payment     ]│
│ [  held safely     ]   [  posts       ]   [  released    ]│
└───────────────────────────────────────────────────────────┘
  Find creators: the existing ring of sample creators around the search
  For creators → / For businesses →   (one line each)
  5% each side. Free to join.  → See pricing
  4 FAQs
  Join as a business · Join as a creator · Log in
```

1. **Hero** (`landing/hero.tsx`, rebuilt).
   - Headline, decided by the owner: **"Brand deals that pay. Every time."**
     Two lines on phones, one per sentence, the second in `text-gradient` as
     today.
   - Subhead: "Businesses hire creators on Pitchype. We hold the payment until
     the work is done, so creators get paid and businesses get the work." The
     "until the work is done" condition keeps "Every time" honest: a creator
     is paid for approved (or unreviewed) work, not for any deal.
   - Two buttons: **Hire creators** → `/signup?role=business` (primary) and
     **Get paid for content** → `/signup?role=influencer` (secondary).
   - **The money picture:** three `ProductFragment` cards joined by arrows,
     showing only the agreed price from `EXAMPLE_PRICE_KOBO` (never a
     typed-in amount): "₦50,000 agreed, held safely by Pitchype" (lock,
     mint) → "Creator posts, and sends proof" (phone) → "Payment released to
     the creator's wallet" (check). One screen-reader label for the whole
     picture. In a row from 640px, stacked with downward arrows below that.
     *Changed after review (owner, 2026-11-29):* the first build showed
     "Business pays ₦52,500" and "+₦47,500", which read as a ₦5,000 gap
     between the two sides; the fees stay on the fee line and `/pricing`.
   - The hero no longer holds the search (it moves to section 2).
2. **Find creators** (`HeroOrbit` + `HeroSearch`, unchanged components, in a
   section of their own under a short heading, e.g. "Find creators by niche,
   place and platform"). The ring of sample faces is the page's second visual.
3. **Two audience cards** (`AudienceSplit`, kept). Section intro and each
   card's lead cut to one short line; titles stay; each card keeps "See how it
   works for …" and "Join as …".
4. **One fee line**: "5% from each side, only on paid jobs. Free to join." with
   a link to `/pricing`. Rates come from `formatRate(BUSINESS_FEE_BPS)` and
   `formatRate(INFLUENCER_FEE_BPS)`; if the two ever differ the line names both.
5. **FAQ**, four questions: What is Pitchype?, How does escrow work?, What does
   it cost?, Do I need a lot of followers to join? Keeps the section `id="faq"`.
6. **Join band** (`GetStarted`, kept), paragraph cut to one line.

## What leaves the home page, and where it goes

| Section | Goes to |
|---|---|
| Niche marquee + "Built for micro and nano creators" (`CreatorsBand`) | Deleted. Niches show in the search chips; the audience pages cover the "why micro". |
| "Why Pitchype" table (`WhyPitchype`) | Deleted from home; each audience page has its own `AudienceWhy`. `ComparisonTable` stays (used by `AudienceWhy`). |
| "How it works", both step lists (`HowItWorks`) | Already on each audience page (`StepList`). The `HowItWorks` component is deleted; `StepList`, `BUSINESS_STEPS`, `CREATOR_STEPS` stay. |
| Six feature cards (`Features`) | Moved to `/how-escrow-works`, after its steps. |
| Pricing receipts and notes (`Pricing`) | The new `/pricing` page. |
| FAQ questions 2, 4, 5, 7 | Dropped from home; each is already answered on an audience page's FAQ. |

## The new `/pricing` page

`app/(marketing)/pricing/page.tsx`: `AudienceHero` (eyebrow "Pricing", title
along the lines of "Simple, honest fees", one line lead, sign-up button), the
existing `Pricing` section's content (both `FeeReceipt`s and `FEE_NOTES`), a
short pay-per-click note if it fits in one sentence, a small `Faq` (cost
questions only), and `AudienceCta`. Metadata with canonical `/pricing`. Added
to `sitemap.ts` and to `PAGES` in `lib/llms.ts`. A skeleton `loading.tsx` only
if the other marketing pages have one (they're static, so likely not).

## Links to repoint

- Header (`site-header.tsx`): For creators · For businesses · How it works
  (`/how-escrow-works`) · Pricing (`/pricing`). "Why Pitchype" is removed.
- Footer (`site-footer.tsx`): remove `/#why`; How it works → `/how-escrow-works`
  (drop the now-duplicate "How escrow works" entry, or keep one with the
  clearer label); Pricing → `/pricing`; FAQ stays `/#faq`.
- `contact/page.tsx` links `/#faq`: still valid.
- `audience-split.tsx`'s ids `for-creators` / `for-businesses` stay so old
  links still land.

## Data that follows the page

- `HOME_FAQ` (`lib/faq.ts`) shrinks to the four questions. The FAQPage markup
  and `/llms.txt` read it, so they stay in step with what's visible. The
  `/llms.txt` home description is reworded to match ("What Pitchype is and
  how the money is held").
- Root metadata and `SITE_DESCRIPTION` are not changed.
- `docs/DESIGN_SYSTEM.md` "Page patterns": the landing page paragraph is
  rewritten to the new order, and `/pricing` is added.

## Constraints

- Tokens and components from `docs/DESIGN_SYSTEM.md` only; no new hex values.
- CSS-only motion under `motion-safe` (the existing `enter` delays); the page
  is complete with motion off.
- Check at 390px: headline, subhead and both buttons on the first screen; the
  money picture may start just below it.
- Illustrations use fictional sample data, labelled for screen readers, no
  visible "Sample" tag (owner's decision 2026-11-29).
- Amounts only from `lib/fees.ts` + `formatNaira` (§6.1).

## Calls I made (for the owner to check)

- Hero buttons go straight to sign-up (the most direct path); the audience
  cards further down are the "learn more" path.
- The search moves out of the hero into section 2, so the first screen has one
  job.
- Features move to `/how-escrow-works` rather than a new `/how-it-works` page,
  and the header's "How it works" points there.
- `CreatorsBand` is deleted rather than kept unused.

## Left to the builder

Exact icon choices, card spacing, the "Find creators" heading wording within
the tone above, and the `/pricing` FAQ's questions (drawn from the existing
audience FAQs, never new claims).
