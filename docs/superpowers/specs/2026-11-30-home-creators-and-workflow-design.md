# Home page creators (admin picks) and the workflow section

Date: 2026-11-30. Branch: `hero-search` (builds on the dark hero from the same
day). Owner's references: Collabstr's hero and its "Everything in One
Workflow" section.

## Why

- The new hero shows four creator cards, chosen automatically (verified
  first). The owner wants admins to choose who appears there, because those
  four faces are the first impression of the marketplace.
- Below the hero, the owner wants a section like Collabstr's step-by-step
  workflow, with a twist: the step changes as the visitor scrolls, not only
  when they click. It has to work well on phones.

## Goals

- Admins pick up to four creators for the hero, in order, from one admin
  page. Empty places fill automatically, verified first (owner's decision).
- A workflow section that shows how a job runs on Pitchype, step by step,
  for both sides, changing as you scroll.
- Both work at 390px, with motion off, and without JavaScript.

## Non-goals

- Paid placement. Picks are an admin's free choice, so they carry no label.
  If a creator or business ever pays to appear there, CLAUDE.md §10 requires
  a visible "Featured" label and a cap; that's a separate decision.
- Features that aren't built: no teams, no AI briefs, no analytics beyond
  click tracking, no tax documents.

## Anti-goals

- A hero card that names a creator who is no longer listed.
- Anything on the hero that reveals a rate or handle to a signed-out visitor.
- A scroll effect that traps the page or feels broken on a phone.
- Copy that claims something the product doesn't do (CLAUDE.md §3, §4a).

## Approaches considered (scroll effect)

1. **Stacking cards and a sticky tab bar (chosen by the owner).** Desktop:
   each step's panel sticks below the tab bar and the next one slides up
   over it. Phones: panels stack normally; the tab bar sticks and tracks.
   CSS for the motion, a small script only to highlight the current tab.
2. A pinned stage like Collabstr's: the section freezes and its content swaps
   while the page scrolls for about six screens. The closest match, but
   heavy, awkward on phones and needs its own reduced-motion version.
3. Plain stacked steps with sticky tabs: simplest, but barely different from
   any other section.

## Part 1: admin picks for the hero

**Data** (new migration):

- `home_creator_picks`: `user_id` (primary key, references
  `influencer_profiles`, cascade on delete), `position` (smallint, 1 to 4,
  unique), `picked_by` (references `users`), `picked_at`. Row level security
  on; admins may read; nobody writes directly.
- `set_home_creator_picks(creators uuid[])`, security definer, admins only
  (`current_user_role()`, like the other admin functions): replaces the whole
  list in one transaction, in the given order. Refuses more than four,
  duplicates, and anyone who isn't in `listed_creators` with a photo.
- `home_creators()`, security definer, granted to `anon` and
  `authenticated`: the picks still listed and with a photo, in order, then
  automatic places (listed, with a photo, verified first, then newest, the
  same order as the directory's "Verified first"), four in all. Same columns
  as `search_creators` minus rates and handles: it always reads as a
  signed-out visitor (`creator_platforms_json(user_id, false)`), whoever
  calls it.
- A pick who unpublishes, is hidden, is suspended or removes their photo
  simply stops being returned; the row stays, so they come back if that
  changes. An admin can remove them.

**App:**

- `listHeroCreators()` in `lib/db/creators.ts` calls `home_creators()`
  (anonymous client, `"use cache"`, a `home-creators` cache tag, still an
  hour at most). The hero keeps its rule: four creators, or the sample cards.
- New admin page `/admin/home-creators` ("Home page creators"), linked from
  the admin home and the admin sidebar like the others:
  - **Preview:** the four cards as the home page will show them, each marked
    "Picked" or "Automatic".
  - **Picks:** up to four rows (photo, name, city), each with Move up, Move
    down and Remove.
  - **Add a creator:** a search box (name, city, niche) over listed creators
    with a photo; each result has Add, disabled once four are picked or if
    already picked.
  - Every change is a Server Action (authenticate → admin → validate → call
    `set_home_creator_picks`) and then refreshes the `home-creators` cache
    tag, so the home page updates straight away.
- Works at 390px: rows stack, buttons stay 44px tall.

**Tests:** pgTAP for the two functions: only admins can set picks; more than
four, duplicates, unlisted and photo-less creators are refused; order is
kept; a hidden or suspended pick drops out and the place fills
automatically; `anon` can call `home_creators()` and never gets a rate or
handle. No money paths, so no race script.

## Part 2: the workflow section

**Placement:** straight after the hero. It replaces the "Every job is paid
through escrow" section, because step 4 says the same thing (my call; the
home page grows from about 270 to about 620 words, the price of the new
section; most of it sits inside the step panels, below the first screen). `MoneyPicture` and `HowMoneyMoves` are deleted.

**Heading:** "One job, start to finish" (my call; Collabstr's own line isn't
reused).

**Six steps** (business line, then a "For creators" line, then three chips,
then a picture). Amounts and rates come from `lib/fees.ts`:

| # | Tab | Title | Business line | For creators | Chips |
|---|---|---|---|---|---|
| 1 | Find creators | Find the right creator | Search by niche, place and platform, and see who's verified. | Get found by businesses, with no follower minimum. | Free to search · Verified badges · Filter by platform |
| 2 | Post a campaign | Post a campaign, let creators come to you | Write the brief, list the deliverables and set the price. | Apply to paid campaigns at the listed price or your own. | Clear deliverables · Your price · Pay per click option |
| 3 | Chat & agree | Agree before any money moves | Message creators and settle the details and the price first. | Chat stays on Pitchype, so the deal stays protected. | In-app chat · Agree first · Price locked when you hire |
| 4 | Pay into escrow | Pay once. We hold it. | Pay the agreed price plus our 5% fee. The money is held, not sent, until the work is done. | Start work only once the payment is held. | Held, not sent · Fee shown before you pay · Cancel before work starts |
| 5 | Review the work | Approve the work, or ask for changes | The creator sends proof. Approve it, or say what to change. | No reply within 7 days? The payment is released to you. | Proof of work · Reasons for changes · Dispute help |
| 6 | Get paid | Paid to your wallet, then your bank | Businesses see every payment in their wallet history. | Approved pay lands in your wallet, ready to withdraw to your bank. | Wallet · Bank payouts · Transfer fee shown first |

Step 6 leads with the creator. Its picture shows a payout to a bank
("Payout sent", "GTBank ••4821"), without an amount, so it never sits next
to step 4's ₦50,000 as a gap (the owner's earlier call on the money
picture).

**Pictures:** one per step, built from the design system's `ProductFragment`
style with fictional sample data and sample photos (`/hero/creator-*.webp`),
each one `role="img"` with a "Sample: …" label and no visible "Sample" tag
(§4a): a mini directory grid; a campaign card with applicant avatars; a chat
thread; a hire card marked "Held in escrow · ₦50,000"; a submission with
"Approve" and "Ask for changes"; a payout card.

**Look:**

- A dark (`bg-ink`) pill tab bar under the heading, numbered steps, the
  active one white with a violet number, echoing the hero.
- Each step is a pastel `rounded-frame` panel, one tone per step (lilac,
  mint, peach, sky, sun, rose), ink text: words on the left, the picture on
  the right from 1024px; words then picture below that.

**Scroll behaviour:**

- The tab bar is `sticky` just under the site header, on every width. On
  phones it's one swipeable row and the active tab scrolls itself into view.
- From 1024px, each panel is `sticky` just under the tab bar with the same
  height, so the next one slides over the last. Below 1024px panels flow
  normally (a pinned panel taller than a phone screen feels broken).
- A small client component (`IntersectionObserver`) marks the step in view
  as current (`aria-current="step"`). The tabs are plain links to each
  step's id, so they work without JavaScript and jump on tap.
- Nothing here is an animation, so reduced motion changes nothing; the
  tab's colour change is the only transition and it's off with reduced
  motion.

**Accessibility:** the tab bar is a `nav` of links, not ARIA tabs (every step
is on the page). Each step is a `section` with an `h3`. The sticky header's
height is accounted for, so a tapped tab never hides its step's title.

## Calls I made (check these)

- The workflow replaces "Every job is paid through escrow" and the money
  picture is deleted.
- Heading "One job, start to finish"; the six steps and their copy above.
- Step 6 shows no amount.
- The hero still needs four creators with photos before it shows real ones;
  picks plus automatic fill make that easier to reach, not different.

## Left to the builder

Exact paddings, the pastel order, picture details inside each fragment, and
the admin page's small copy, within the design system.
