# Creator Hub: bold restyle and "view on your phone" QR (design, 2026-12-05)

## Why

The owner finds the Hub page (`pitchype.me/<handle>`) plain: not interesting
enough for a creator to want to share it. Reference: Linkme profiles
(full-bleed photo, big picture cards, an atmospheric desktop backdrop), taken
as a direction only; nothing of theirs is copied. On desktop a QR code lets a
visitor carry on on their phone.

## Goals, non-goals

- Goal: every existing Hub looks markedly richer the day it ships, with no
  new work for creators and no database change.
- Goal: a desktop visitor sees a QR code that opens the same page on a phone.
- Non-goals (option C, later and one at a time if wanted): gallery, email
  subscribe, posts feed, follower totals (counts are self-reported ranges;
  CLAUDE.md §3 forbids unverified figures).
- Anti-goals: unreadable text on photos; JavaScript or heavy media just for
  decoration; a slower page on a phone.

## Approaches

- **A. Restyle with today's data (chosen).** Hero photo with the name over it,
  picture cards for links that have a picture, section headings, a blurred
  backdrop and QR on desktop. No migration.
- B. A plus per-link "card or row" and headed link groups as carousels: needs
  a migration and editor controls, about twice A. Natural next step after A.
- C. B plus gallery, subscribe and posts: separate features.

Picked A because it fixes "plain" for every creator at once and its picture
cards are what B would build on.

## The design

```
 desktop ≥1024px                         phone
┌──────────── blurred cover, fading into the theme background ───────────┐
│ ┌──────────┐      ┌──────────────────┐                     ┌────────┐ │
│ │ [QR]     │      │  photo, full     │                     │ photo  │ │
│ │ View on  │      │  bleed           │                     │        │ │
│ │ your     │      │ ▓ Name ✦         │                     │▓ Name  │ │
│ │ phone    │      │ ▓ @handle · bio  │                     │▓ @hndl │ │
│ └──────────┘      │ ▓ (o)(x)(f)(in)  │                     │▓ icons │ │
│                   ├──────────────────┤                     ├────────┤ │
│                   │ LINKS            │                     │ LINKS  │ │
│                   │ ┌──────────────┐ │                     │ [card] │ │
│                   │ │  picture     │ │                     │ [row ] │ │
│                   │ │▓ Title     ↗ │ │                     │ RATES  │ │
│                   │ └──────────────┘ │                     │  ...   │ │
│                   │ [ row        ↗ ] │                     │ [Hype] │ │
│                   │ RATE CARD …      │                     └────────┘ │
│                   └──────────────────┘                         [Hype] │
└────────────────────────────────────────────────────────────────────────┘
```

- **Hero.** The column's top is one tall picture (about 4:5 on phones, capped
  on desktop) with rounded bottom corners: the cover, else the profile photo,
  else the accent gradient. A dark fade covers its lower part, and the name
  (Bricolage), handle, bio and the round social icons sit on it in white.
  The fade is at least 60% black behind any text, so white text reaches 4.5:1
  on any photo; this replaces the rule "no text sits on the cover". With a
  cover, the round profile photo shows small beside the name; with no cover
  the photo is the hero, so it isn't repeated.
- **Below the hero** everything keeps the theme's (or the creator's own)
  colours, as now.
- **Section headings.** "Links", "Rate card", "Work with me", "Supporters":
  small uppercase labels in the theme's muted colour, so the page reads as
  sections rather than a stack of buttons.
- **Links.** A link with a picture is a big card: the picture at 1.91:1
  (the shape sharing pictures are made for), the title on a dark fade at the
  bottom in white, an arrow at the corner. The featured link is the same card,
  first and slightly taller. A link without a picture stays a row (brand mark
  or icon, title, arrow), restyled with more presence: a soft card with the
  theme's hairline instead of a solid accent slab.
- **Rate card, Work with me, supporters, footer** are restyled to sit in the
  same cards; no change to what they show or do.
- **Desktop backdrop (≥1024px, public page only).** The hero picture, blurred
  heavily and faded into the theme background, fills the top of the window
  behind the column (CSS `filter: blur` on the image we already load; no new
  image). With no picture, a soft accent glow.
- **QR card (≥1024px, public page only).** A small white panel fixed at the
  left, vertically centred: the QR code, "View on your phone", "Scan with your
  camera to open this page." It encodes the plain canonical address
  `HUB_URL/<handle>` (no tracking parameters, like the share button). Hidden
  below 1024px, in the editor preview and in print. Dark modules on white
  always, so every phone can scan it whatever the theme.
- **Motion.** One CSS entrance (the hero settles, sections rise 8px in turn),
  under `motion-safe` only; the page is complete with motion off.

## How it's built (calls made by Claude)

- The QR is drawn on the server as SVG with the `qrcode` package (small, no
  dependencies, widely used): the page is server-rendered and cached per
  handle, so the visitor downloads no QR code. Hand-writing a QR encoder isn't
  worth it (CLAUDE.md §2: a dependency that replaces substantial code).
  Recorded in `package.json`; it isn't a provider, so not in PROVIDERS.md.
- Changes stay in `src/components/hub/hub-page.tsx` (hero, links, headings),
  a new `src/components/hub/hub-qr.tsx` (server component) and the Hub's
  public page; theme variables in `globals.css` only if a needed one is
  missing.
- The editor's live preview uses the same component, so it shows the new
  look; it gets no backdrop and no QR.
- Docs: CLAUDE.md §5 "The page", DESIGN_SYSTEM.md "Creator Hub", and the
  header comment in `hub-page.tsx`.
- Checked at 390px and 1440px in headless Chrome for every theme, with and
  without a cover, and with the creator's own colours.

## Left to the builder

Exact sizes, radii and fade stops within the tokens; the entrance timing;
how the hero caps its height on desktop.

## Known limit

Locally the QR points at `hub.localhost:3030`, which a phone can't open; in
production it's `pitchype.me/<handle>`.
