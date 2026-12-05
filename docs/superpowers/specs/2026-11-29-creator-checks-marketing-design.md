# Creator checks on the marketing pages (short design)

Date: 2026-11-29. Size: a small change (copy and two illustrations, no data).

## Intent

Businesses worry about paying a creator whose audience isn't real (the bought-followers case that
started the audience check). Pitchype now gives them four ways to judge a creator before paying:
verified handles, the views-against-followers check, ratings from businesses that hired them, and
a track record. The landing page and the For businesses page should sell that as one honest story:
"know who you're hiring".

## Goals, non-goals, anti-goals

- Goal: a business reading the landing page or For businesses understands what they can check about
  a creator before hiring, and that it's for signed-in businesses.
- Non-goals: a new page, a landing-page section of its own, any change to the creator pages or the
  app itself.
- Anti-goals (a failure even if it ships):
  - claiming more than we do: "vetted", "every creator checked", ID checks (identity is switched off)
  - the words "fake" or "bought"
  - real-looking statistics
  - copy that goes live before the audience check and ratings do

## Constraints

- Only true once PRs #42 (audience check) and #44 (ratings) are live, so this ships on the
  `hire-ratings` branch, in PR #44.
- What's true and must be worded as such:
  - Views are checked only for verified accounts our team has looked at, and nothing is flagged
    until an admin sets the cut-offs.
  - A creator's average shows only from 3 business ratings.
  - All of it is visible only to signed-in businesses.
- Illustrations use fictional sample data with a screen-reader label (the visible "Sample" tags were
  removed in PR #43).
- Design-system tokens and components only; curly apostrophes; check at 390px.

## Approaches

- **A. Work it into what's there (picked).** Change one landing-page feature card, and on For
  businesses add a Why row, a section of four short cards and an FAQ item. It's small, makes the
  claim where businesses decide, and doesn't stretch the truth.
- B. A landing-page section of its own, plus A. It's more prominent, but it lengthens the page and
  repeats "Why Pitchype".
- C. A standalone `/creator-checks` page. It has the most room, but it's the most to build and keep
  accurate.

## What changes

1. **Landing page features grid** (`src/components/landing/features.tsx`): the "Find the right
   creators" card (same one-column slot and mint glow) becomes **"Know who you’re hiring"**.
   - Text: "Filter by niche, platform, state, followers and rate, then check verified handles,
     recent views against followers, and ratings from businesses that hired them."
   - Illustration: one sample creator row, labelled for screen readers:
     - Amaka O., "Verified TikTok"
     - "18k followers · views fit the audience"
     - five stars, "4.8 from 6 businesses"
     - "12 paid jobs"
2. **For businesses, Why rows** (`for-business/sections.tsx` `WHY_ROWS`): a new row after "Finding
   creators".
   - Topic: "Knowing who you’re hiring".
   - Usual: "Follower counts you can’t check, and no one to ask what a creator was like to work
     with."
   - Pitchype: "Verified handles, recent views checked against followers, ratings from businesses
     that hired them, and their paid jobs on Pitchype."
3. **For businesses, new section** after "Find, brief and hire creators": **"Know who you’re
   hiring"**.
   - Lead: "Before you pay anyone, see what we know about them. All of this is visible once you’re
     signed in as a business."
   - Four cards in the page's existing card style:
     - **Verified handles:** a creator puts a one-time Pitchype code in their bio, our team confirms
       it and records the follower count, and you can limit a campaign to verified creators.
     - **Views against followers:** on verified accounts, our team compares recent posts' views
       with the follower count. When views are low for the audience size, you'll see it. You can
       hide those creators in search, or accept only creators whose views fit. Not every account has
       been checked yet.
     - **Ratings from businesses:** after a finished job both sides rate each other. Ratings stay
       hidden until both have rated or 14 days pass. An average shows once 3 businesses have rated.
     - **Track record:** paid jobs finished on Pitchype, when they joined, and their work samples.
4. **For businesses FAQ:** a new item, "How do I know a creator is real?", answering with the same
   four facts in two or three sentences.

## Left to the builder

- Exact icons from Lucide, and tones from the existing palette.
- Whether the four cards carry small illustrations or icons only (lean towards icons only, to keep
  the page light).
- Small wording trims for fit at 390px, as long as each fact and qualifier stays.

## Calls I made

- It ships in PR #44, not a new PR, so the copy can't go live before the features.
- The landing FAQ (which also feeds `llms.txt`) is unchanged; only the For businesses FAQ gains an
  item.
