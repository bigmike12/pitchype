# Creator Hub redesign: cover header, coloured social logos, floating Hype

Date: 2026-12-03. Builds on `2026-12-02-creator-hub-design.md` (the Hub as built). Branch `creator-hub`, not yet merged.

## 1. Intent and why

The Hub works but looks plain: a small round photo, grey pill links, an in-page Hype card. The owner wants the public page to look modern and beautiful, in the way of two Linkme/Linktree-style pages they shared (a dark, cinematic full-bleed photo header; a round row of coloured social icons; large, roomy link cards). They also want:

- Hype to be a button floating at the bottom-right of the screen (like the Next.js dev badge at bottom-left). Clicking it opens the Hype checkout in a modal, where the fan completes the payment.
- Real, coloured social-media logos instead of single-colour line icons.

The reason: a creator's Hub is the page they put in their bio, and fans and brands judge them by it. It should look like something a creator is proud to share, and Hype should always be one tap away without taking up page space.

Borrow structure and feel only from the references (CLAUDE.md §4a): no names, copy, artwork or typefaces from them.

## 2. Goals, non-goals, anti-goals

**Goals**
- A new header: a full-width cover (the creator's marketplace cover image) fading into the page, or, with no cover, a gradient made from the creator's accent. A round photo overlaps its bottom edge.
- A row of round, brand-coloured social logos under the name and bio.
- Link rows that are roomier, with the site's brand logo when the link is to a known platform; the featured link is a big card.
- Hype as a floating bottom-right button that opens the checkout in a modal (a bottom sheet on phones).
- The editor's live preview shows the same new look.
- The four themes, eight accents and their contrast tests keep working unchanged.

**Non-goals (decided, out of this change)**
- **The rate card** is a separate project with its own brainstorm after this ships (public on the Hub, fixed default prices, a way to hire from it). The "Work with me" card stays as it is and is where it will attach.
- A work gallery (the screenshots have one), a verified badge, link thumbnails, new themes or layouts, new fonts, video or animated backgrounds.
- A "pick your own cover for the Hub" control: the Hub uses the marketplace profile's cover.

**Anti-goals** (would make this a failure even if it technically works)
- A page that is slow on a phone on a bad network (no video, no heavy image beyond one cover, no JavaScript except the Hype launcher).
- Any text that fails the existing contrast rules, on any theme or accent.
- Any change to Hype money rules, amounts, fees or the checkout's behaviour.

## 3. Constraints

- Stack and rules as in CLAUDE.md: tokens only (brand logo colours are the one documented exception, §5.2), no new dependencies, CSS-only motion under `motion-safe`, mobile and 390px first, native `<dialog>` is fine for a modal.
- The page stays statically cached per handle (`hub:<handle>`); nothing on it may read cookies or per-visitor data.
- One component renders the public page and the editor preview (`hub-page.tsx`); `mode="preview"` stays inert (nothing navigates, submits or opens).
- Hype checkout code (`HypeCheckout`, `startHypeAction`) is reused unchanged.

## 4. Approaches considered

- **A. Restyle the Hub we have (chosen by the owner, "proceed with your pick").** Keep the 4 themes and 8 accents; every creator gets the new layout. Smallest change; existing choices carry over; one component. Limit: stays a single column, and the themes bound how far it can go from the references.
- **B. New layout variants** (e.g. "Cover" and "Classic", chosen per creator). More variety, but two layouts to build, test at 390px and keep matched in the preview. Not needed yet; easy to add later if creators ask.
- **C. Replace the themes.** Freest look, but throws away the contrast tests and creators' existing choices; riskiest.

## 5. The design

### 5.1 Header

One layout, two backdrops:

```
┌────────────────────────────┐
│  cover image, full width,  │   ~18rem tall on a phone, rounded bottom
│  fading into the page      │   corners; fades out at the bottom
│            ╭────╮          │
│            │photo│  (overlaps the bottom edge, 96px, ring in --hub-bg)
│            ╰────╯          │
│        Display name        │   text-display-md, theme ink
│          @handle           │
│     bio, up to a few lines │
│   ◉  ◉  ◉  ◉  ◉  ◉        │   coloured logos
└────────────────────────────┘
```

- **With a cover:** the marketplace profile's cover (WebP at `coverUrl(mediaKey, coverVersion)`), `object-fit: cover`, a bottom fade into the page (`mask-image`, so it works over aurora's gradient too).
- **Without a cover (owner's choice):** a gradient behind the round photo, built from the creator's accent and the theme background with `color-mix`, same height. No text sits on the backdrop, so contrast always comes from the theme's ink on the theme's page, which the existing tests already hold. (My call: name and bio go below the backdrop, not over it, because text over an arbitrary photo can't be tested; the cinematic feel comes from the tall, full-width cover and the fade.)
- On desktop the column stays max ~30rem, centred, the header the same width; the page background is the theme's.
- The photo falls back to initials as today (`CreatorPhoto`).
- The cover loads with `priority` on the public page (it's the largest image above the fold) and with a width-appropriate `sizes`.

### 5.2 Coloured social logos

- A new `src/components/hub/brand-logos.tsx`: a `BrandMark` component for instagram, tiktok, youtube, x, facebook, threads, snapchat, linkedin and spotify, each a static inline SVG (official mark, single path) in a round tile. Tile colours are the brands' own (Instagram's gradient, YouTube red, Facebook/LinkedIn blue, Spotify green, Snapchat yellow with a dark ghost, TikTok/X/Threads black with white glyphs). A "website" entry uses the accent tile with the Lucide globe.
- Artwork: take the official single-path marks from Simple Icons (CC0) as static SVG paths; **no package**. The builder checks each mark renders correctly at 44px and 20px.
- These brand hex values are a documented one-off exception to "no new hex in components" (CLAUDE.md §4a); they live only in this file and the design system says so.
- Black tiles get a 1px `--hub-hairline` ring so they don't vanish on Midnight.
- The social row: 44px round tiles (a proper touch target), wrapping and centred, each an `<a>` with `aria-label` = the platform name (the logo carries no text). In preview they're inert `<span>`s.
- `PlatformIcon` (the mono line glyphs) stays; the marketplace still uses it.
- Link rows use `BrandMark` (small) for a link to a known platform (`linkIcon(url)` already detects instagram, tiktok, youtube, x), and keep Lucide for shopping, calendar, music and generic links.
- A test requires every marketplace `Platform` and every `HubSocialPlatform` to have a logo and a name, so adding a platform without one fails.

### 5.3 Links

- Rows: min height 56px, icon tile at the left, title centred as today, theme radius, `--hub-link-*` colours. More vertical space between rows (12px).
- **Featured link:** a big card (min height ~7rem), accent background with `--hub-accent-text`, larger title, an arrow-up-right icon at the right. Contrast holds because accent/button-text pairs are already tested at 4.5:1. The card's radius is the theme radius, capped at 1.75rem so Aurora's pill radius doesn't make it a stadium.
- Only one link can be featured (unchanged). No images on links (non-goal).
- Hover/press lifts 1px under `motion-safe`, as today.

### 5.4 Hype: floating button and modal

- **The button** (when `hypeEnabled`): fixed bottom-right, 16px from the edges plus the safe-area inset, 48px high pill, accent background, `--hub-accent-text`, a heart icon and the word "Hype", a faint shadow so it separates from any page. It stays above the page content but below the modal. The page gets extra bottom padding when it's shown so it never covers the footer or the last link.
- **Opening:** a small client component, `HypeLauncher`, holds the button and a native `<dialog>`; `showModal()` gives focus trapping, Esc to close and the backdrop for free; a click on the backdrop closes it; a visible close button too. Focus returns to the button on close (native).
- **The dialog's content:** the same words as the old box ("Send {name} a Hype", "A tip to say thanks. No account needed.") and `HypeCheckout` unchanged. On phones the dialog is a bottom sheet (full width, rounded top, `max-height: 90dvh`, scrolls inside); from `sm` up it's a centred card (max ~26rem). It slides up with a transform/opacity transition under `motion-safe` only. The dialog is inside the themed wrapper so it inherits `--hub-*`; the backdrop is a dim ink at ~50%.
- **Errors and state:** the dialog's open state lives in the launcher, so a failed submit (validation, rate limit) re-renders the form inside the open dialog and shows the error there. A successful submit redirects to Paystack as today; the thank-you page is unchanged.
- **Without JavaScript** the button does nothing (accepted: the checkout was already a JavaScript form; the page's links still work).
- **Preview mode:** an inert pill, positioned `absolute` at the bottom-right of the preview frame (the preview container becomes `relative`), not a button and not focusable. No dialog.
- **The editor:** Hype is no longer an ordered section. The stored `hub_sections` array may still contain `hype` (no migration; `checkSections` still accepts it) and it remains the on/off switch behind `hype_enabled`, but the page renders nothing for it in the flow and the editor's section list shows it as a switch labelled "Hype button (bottom-right of your page)" without move up/down controls. (Builder's call on the exact control; it must not change what is stored.)
- Hype money, amounts, copy of the fee, receipt and thank-you stay exactly as they are.

### 5.5 Data

- `hub_page()` returns the cover too: a new migration `create or replace`s it adding `'cover', jsonb_build_object('mediaKey', p.media_key, 'coverVersion', p.cover_version)` (a null version when there's no cover). Nothing else in the function changes; it stays `security definer`, visible hubs only.
- `HubPageData` gains `coverUrl: string | null`; `toHubPageData` builds it with `coverUrl()` from `src/lib/storage.ts`. The editor builds its preview's `coverUrl` from the profile it already loads (`getMyHub` adds the cover) and says "The cover comes from your profile" with a link to the profile page.
- **Cache refresh (a gap found while checking):** changing or removing a cover on the profile page doesn't call `refreshHubOf()` today (`src/app/(portal)/(influencer)/profile/actions.ts`, the cover save and remove), so the cached Hub would show the old cover for up to the cache's minutes. Add it in both places. An admin removing a cover (`clearCover`) leaves the page to catch up within the cache's lifetime (same as other admin changes); the builder may call the refresh there too if it's one line.

### 5.6 Everything else on the page

- "Work with me" and "Supporters" keep their card style and order logic; the Hype card leaves the flow.
- Footer: "Made with Pitchype" becomes a small outline pill ("Get your own page" is the builder's wording call if it reads better; link unchanged), then "Report this page" as today.
- Skeleton and 404 pages unchanged, except the hub page's loading state if one exists should keep its shape (cover band + round photo); the builder checks.

## 6. Documentation to update with the change

`docs/DESIGN_SYSTEM.md` ("Creator Hub": the header, logo row, featured card, floating Hype button and modal, the brand-colour exception); `CLAUDE.md` §5 "Creator Hub and Hype" (the page description and that Hype floats), and `docs/TODO.md` (rate card as the next project; verified badge and gallery as ideas).

## 7. Testing and checks

- Unit tests (`npm test`): the logo coverage test (§5.2); `hub.test.ts` contrast tests unchanged and passing; a small test for the section handling if the editor's switch logic gets a pure helper.
- pgTAP: `hub_page()` returns `cover` with the key and version, and a null version for a creator with no cover; hidden or unpublished hubs still return null.
- Typecheck, lint (`--ignore-pattern '.claude/**'`), Prettier on changed files.
- A real-browser check (headless Chrome, as before): at 390px and desktop, each of the 4 themes, with a cover and without, a 20-link page and a 0-link page; the Hype button opens and closes (click, Esc, backdrop), focus returns, the sheet scrolls on a short phone, and the page is complete with motion reduced. The editor preview shows the same header and an inert pill.
- No money code changes; the existing Hype tests must still pass untouched.

## 8. Left to the builder

Exact sizes and spacing within the ranges above; the cover `sizes` value and whether to use `next/image`; exact SVG artwork and the Snapchat mark's treatment; the editor's wording and control for the Hype switch; the footer wording; whether `HypeLauncher` and the dialog markup live in `hype-box.tsx` (renamed) or their own file. Anything touching Hype payments, themes' contrast numbers or what's stored is not the builder's call: ask.

## 9. Calls made without the owner (check these)

1. Name and bio sit below the header, not over the cover (testable contrast).
2. The Hub uses the marketplace cover; there's no separate Hub cover upload.
3. `hype` stays a valid stored section (no migration); the editor presents it as a switch.
4. Brand colours are an allowed hex exception, confined to `brand-logos.tsx`.
5. The button does nothing without JavaScript.
6. Rate card, gallery, verified badge: later.
