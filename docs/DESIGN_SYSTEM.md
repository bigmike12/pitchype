# Pitchype design system

One system for every page: the landing page, sign-in, onboarding, the portal,
and everything built after them.

**The look ("porcelain and aurora", since 2026-11-10):** futuristic but calm.
A soft off-white page; white cards lifted by a hairline and a shadow you feel
more than see; ink for type and primary actions; soft aurora gradients (rose,
peach, lilac, sky, mint) with a fine grain for illustrated panels; one
saturated accent (violet) used sparingly; and motion that is smooth, short and
always optional. References: Passionfroot (split onboarding with an aurora
panel, the "why we ask" card) and Clay (sidebar app shell, quick-action cards
with 3D-style tiles). Borrow structure and feel only, never their names,
logos, copy, illustrations or typefaces.

It has three layers:

| Layer | Where | What |
|---|---|---|
| Tokens and utilities | `src/app/globals.css` | Colours, type, radii, page width, section rhythm, links, focus, motion |
| UI components | `src/components/ui/` | Button, form fields, choice pills, form messages, notices |
| Brand kit and shells | `src/components/brand/`, `src/components/shells/` | Wordmark, product fragments, stickers, illustrations; page layouts |

Use these before writing new styles. If a page needs something the system
doesn't have, add it here (and to the code) only once it's needed in two or
more places; otherwise style it locally.

## Colour

| Token (Tailwind class) | Value | Use |
|---|---|---|
| `canvas` | #F8F8F6 | Porcelain page background everywhere; the portal sidebar sits on it |
| `surface` | #FFFFFF | Cards, panels, fields, the portal work area (`bg-white` is the same colour) |
| `surface-soft` | #F2F2EE | Hover fills, table heads, quiet boxes inside cards |
| `surface-card` | #EBEBE6 | Stronger quiet fill: draft/closed pills, progress tracks, sample tags |
| `ink` | #0E0E10 | Headings, primary buttons, text on pastel fills |
| `body` | #3B3B42 | Running text |
| `muted` | #63636B | Secondary text, hints (white, canvas and the two greys only) |
| `hairline` | #E6E6E1 | 1px lines and card outlines |
| `hairline-strong` | #D6D6D0 | Secondary-button outline, hovered card outline |
| `field` | #85858D | Borders of fields and pills (3:1 on white, canvas and surface-soft; WCAG 1.4.11) |
| `danger` | #B3261E | Error text and error borders |
| `success` | #15803D | The good answer in a field: green border, tick and words (the handle box when the handle is free) |
| `brand-coral` | #FF6B57 | The mark. A fill, never a text colour |
| `brand-violet` | #5B3DF5 | The one saturated accent: active nav icon, progress, live dot, glows, the end of `text-gradient`. Text-safe on white (6.1:1) |
| `brand-green` | #0F3D2E | The escrow sticker and success text |
| `brand-lilac`, `brand-sun`, `brand-peach`, `brand-mint`, `brand-sky`, `brand-rose` | see `globals.css` | Pastel fills: pills, tiles, avatars, aurora stops |
| `attention`, `attention-ring` | #FFF1BF, #F3DC8C | The `attention` callout's tint and outline (warmer than `brand-sun`) |
| `ink-hover` | #26262B | Hover of the primary (ink) button |

Contrast rules (checked against WCAG AA):

- Ink or body text on every pastel. White text only on ink and brand green
  (add the `on-dark` utility, which also turns links and focus rings white).
- `muted` only on white, canvas, `surface-soft` and `surface-card`, never on
  a pastel or an aurora.
- `text-gradient` (coral to violet) only on display-size type; both ends pass
  3:1 on the canvas and the auroras. On ink use `text-gradient-light` (coral,
  pink, lilac), whose stops all pass 4.5:1 there.
- Text never sits on a shape of another colour.

## Type

- **Display:** Bricolage Grotesque 600, tight tracking (kept from the first
  design; it is the brand's voice). Utilities: `text-display-xl` (hero h1,
  40px to 84px), `text-display-lg` (section, auth and onboarding headings),
  `text-display-page` (portal page titles, 28px to 36px), `text-display-md`
  (card and sub-section titles).
- **Accent:** `text-gradient` on one or two words of a big heading ("gets
  paid."), at most once per screen.
- **Text:** Inter. `text-lg` for lead paragraphs, `text-base` for body,
  `text-sm` for hints, notes and footers, `text-xs` inside product fragments.
  `tabular-nums` for money in tables and receipts.
- Sentence case everywhere. No all-caps labels.

## Space and layout

- **Page width:** `container-page` (max 1280px; 16 / 24 / 32px gutters).
- **Section rhythm:** `section-y` (64px between sections on phones, 112px on
  desktop; margins collapse so gaps never double).
- **Form columns:** `max-w-sm` in the auth shell, `max-w-md` on the account
  page. Fields stack with `space-y-5`.
- 4px base grid (Tailwind's spacing scale).

## Shape and depth

| Radius | Class | For |
|---|---|---|
| 12px | `rounded-control` | Buttons, form fields |
| 16px | `rounded-card` | Cards, product fragments, stickers, callouts, notices |
| 24px | `rounded-panel` | Feature and pricing cards |
| 28px | `rounded-frame` | Big framed shells: the onboarding frame, the portal work panel, the auth art, the creator and business sections, the calculators, the closing band |
| full | `rounded-full` | Choice pills, chips, badges, avatars, the header's nav links |

`rounded-lg`/`rounded-xl` (8–12px) are for small details inside fragments and
nav links.

Depth is a hairline plus a soft shadow, never a heavy drop:

| Utility | What it is | For |
|---|---|---|
| `panel` | White, 1px hairline ring, `shadow-card` | The default card. Replaces `bg-white ring-1 ring-hairline` |
| `shadow-card` | Barely-there shadow | Buttons, pills, chips |
| `shadow-lift` | Softer, deeper | Hover state of linked cards, open FAQ items |
| `shadow-pop` | Floating | Stickers, toasts, the drawer, the hero window, cards on an aurora |
| `shadow-button` | Lit top edge and drop | The ink button only |
| `glass` | 72% white, 16px blur | Things that float over content: the landing header, portal top bar, cards on an aurora |

Surfaces with colour:

- `aurora` (rose and sky) and `aurora-warm` (peach and lilac): soft colour
  fields with a fine grain. The hero, the auth panel, onboarding's "why we
  ask" panel (alternating per step), the creator and business sections, the
  closing band. Add `motion-safe:animate-aurora` for a slow drift.
- `aurora-dark`: the same grain and drifting fields on ink (violet, pink and
  coral, dimmed), with `on-dark`. Only the landing hero's inset panel
  (since 2026-11-30).
- `dot-grid`: a faint dot pattern that fades towards the edges; behind the
  hero and the closing band.
- `beam`: a thin violet-to-coral light that travels round a card's edge. The
  hero window only; one per page at most.

## Interaction

- **Focus:** a 2px ink outline, 3px offset, on every focusable element (white
  on dark surfaces). Never remove it. Fields add a faint violet glow on focus.
- **Tap targets:** at least 44px (buttons are 44 or 48px; fields 48px).
- **Hover:** buttons rise 1px and press to 98% on click; linked cards rise
  1px and move to `shadow-lift`; nav links get a 4% ink wash.
- **Triangle pointer (marketing pages only):** the marketing layout adds
  `triangle-cursor`, which swaps the hand cursor on links, buttons, tabs,
  FAQ questions and choice pills for a small coral-to-violet triangle (ink
  while pressed). Plain CSS at the end of `globals.css`, so it beats
  `cursor-pointer`. Text fields keep the text cursor; the portal keeps the
  normal hand.
- **Loading:** every portal and onboarding page's Suspense fallback is a
  skeleton of that page in `PageLoading` (one "Loading…" message for screen
  readers, fading in after 120ms so quick loads don't flash). The sidebar
  and top bar have their own skeletons, and a nav link shows a violet dot
  while its page is on the way. `loading.tsx` in `(portal)` and
  `(onboarding)` is a generic safety net.

## Motion

CSS only (no animation library): keyframes and utilities live in
`globals.css`. Everything moves only under `prefers-reduced-motion:
no-preference`; with reduced motion the page is complete and still.

| Utility | What it does | Where |
|---|---|---|
| `enter` | Rise 8px, fade in, a touch of focus (0.7s, ease-out-expo). Stagger 50–60ms with `style={{ "--delay": "60ms" }}` | Hero lines, auth and onboarding content, the portal's `<main>` |
| `motion-safe:animate-aurora` | Very slow drift (40s) of the aurora's colour fields | Hero, auth panel, closing band |
| `motion-safe:animate-marquee` | Endless, slow (90s) horizontal scroll; pause on hover; with reduced motion the row wraps instead | The niches and kinds-of-work rows |
| `motion-safe:animate-marquee-y` | The same loop, upwards. Both read `--marquee-duration` and `--marquee-direction` (`reverse` runs a lane the other way) from the element, because they are `@theme inline`. The track holds its items twice, with padding (not a gap) between the copies, so sliding by half has no seam | The Hub claim page's card lanes |
| `motion-safe:animate-float` | A 4px bob with a tilt (9s) | Stickers |
| `motion-safe:animate-pulse-dot` | A violet ring pulsing out | The "Early access" dot |
| `beam` | A faint light round a card's edge (14s a lap) | Hero window |
| `animate-[fade-up_…]`, `animate-[drawer-in_…]` | One-off entrances | Tab panels, FAQ answers, the toast, the portal drawer |

| `skeleton` | A soft light sweeping across a grey block (1.8s) | Loading placeholders (`ui/skeleton.tsx`) |

Keep it subtle (the 2026-11-10 tune-down): entrances move 8px at most and
blur 2px at most; hovers lift 1px; ambient loops take 9s or longer and stay
faint. Rules: durations 0.3–0.7s for entrances, 9s+ for ambient loops; ease
`var(--ease-out-expo)`; animate `transform`, `opacity` and `filter` only;
never animate layout; never hide information behind an animation; nothing
loops faster than every few seconds. If a later need (gestures, shared
layout transitions) can't be met with CSS, the candidate is `motion`; name
the need before adding it (CLAUDE.md §2).

## Components

| Component | File | Notes |
|---|---|---|
| `Button`, `buttonVariants` | `ui/button.tsx` | shadcn/ui's Button, restyled. `default` (ink, `shadow-button`), `secondary` (white, `hairline-strong` outline, `shadow-card`), `light` (on dark surfaces), `ghost` (4% ink wash). Sizes `default` (44px), `lg` (48px), `icon`, and `sm` (44px on touch screens, 36px from 1024px: for buttons inside rows and the top bar). Use `buttonVariants` to style links as buttons. |
| `TextField`, `SelectField`, `TextAreaField` | `ui/field.tsx` | Visible label, optional leading `icon` (not on text areas), `hint`, `error`, `labelAside` (e.g. "Forgot your password?"); `TextAreaField` also takes `optional`. `SelectField` takes `compact` (44px control, `text-sm` label) for filter toolbars. It is a Radix select (see `Select`), started with `defaultValue` or controlled with `value` + `onValueChange`; `name` and `required` work as they did with the native select. |
| `FilterBar`, `filterHref` | `ui/filter-bar.tsx` | The toolbar above a list (campaigns, creators, the admin ledger; also the public directory): one slim `panel` (12–16px padding), the fields in a row with the submit button (`size="sm"`, filters icon) at the row's end from 1024px and full width under the fields below it. Filters that are on show under a hairline as chips (`surface-soft`, each a link that drops just that filter) with "Clear all" at the right; with none on, there is no second row. A plain GET form: works without JavaScript and every filtered view is a URL. Fields inside it take `compact` (13px muted label; 44px control on touch, 36px from 1024px). Never name a field `style`, here or in any form: it shadows `form.style`, and the form then stays on screen after you leave the page (`lib/form-field-names.test.ts`). |
| `PasswordField` | `ui/password-field.tsx` | Adds a Show button. |
| `ChoiceGroup` | `ui/choice-group.tsx` | One choice from 2–3 options, on real radio buttons. `variant="pills"` (compact, label only; the rating report's reasons) or `variant="cards"` (stacked, with icon, tone and a one-line description; the sign-up account type). Controlled (`value` + `onValueChange`) or not (`defaultValue`). |
| `FormMessage` | `ui/form-message.tsx` (client) | The form's overall result. Each new result is a toast (success or error); an error also stays just above the submit button while the form is fixed. A result is new when its words change or the form finishes submitting, so saving twice says "Saved." twice. Forms get toasts by using it; nothing else to wire. |
| `Toaster`, `toast` | `ui/sonner.tsx` (shadcn/ui's Sonner, restyled), mounted once in the root layout | Short notes that an action worked or didn't: top centre, 72px down (under the top bar), a white `panel` with `shadow-pop`, `rounded-card`, a green check or red cross (Lucide). Sonner announces each in a live region and keeps still under reduced motion. Outside forms call `toast.success()` / `toast.error()` from `sonner`. Not for anything someone must read later (use a `Notice` or words on the page). |
| `ImageCrop` | `ui/image-crop.tsx` (client), maths in `ui/image-crop-math.ts` | Crops a chosen picture to the shape it's shown in, before upload: a frame of that shape (`aspect`) with the picture always covering it; drag to move, a pinch or the Zoom slider (1–4×) to zoom, arrow keys and + / − on the focused frame. "Use this" draws the framed part to a canvas (at most `output`, never enlarged) and hands back a JPEG at 0.9; "Choose another" reopens the file picker; "Cancel" closes it. Guides: `circle` (a dimmed corner around a round photo) and `hub` (the fade into the page and a dashed "Your name and bio go here" band, where the Hub hero dissolves). If the browser can't read or draw the picture it hands back the original file and the server crops it. Hand-written (pointer events, a range input, a canvas), no package. Used by the profile photo (1:1, 1024px), the cover (16:9, 2000×1125) and the Hub background (4:5, 1200×1500); the server's checks, metadata stripping and WebP encoding still run on what arrives. |
| `Notice` | `ui/notice.tsx` | Replaces a form when it's done ("Check your email"). Takes focus. |
| `link` utility | `globals.css` | Inline text links. |
| `Wordmark`, `PitchypeMark` | `brand/wordmark.tsx` | Also used by the social image and app icon. |
| Product fragments | `brand/fragments.tsx` | `ProductFragment` (labelled as a sample image for screen readers; no visible tag), `Avatar` (initials, never photos), `Chip`. Fictional data only. |
| Stickers | `brand/stickers.tsx` | `EscrowSticker` (`tone="light"` on dark backgrounds), `ApprovedBadge`, `clay()` shading for shapes. |
| `ClayTile` | `brand/stickers.tsx` | A glossy rounded square in a pastel (`Tone`: sun, lilac, mint, peach, coral, sky, rose): `clay()` gradient, lit top edge, soft drop, an ink Lucide icon; `md` 36px, `lg` 48px. Our stand-in for 3D icons: onboarding's why-card, action cards, empty states, the creators band. Decorative. |
| `PageHeader` | `ui/page-header.tsx` | The top of every portal page: optional breadcrumbs (ancestors only, each truncated), the `text-display-page` title with an optional `badge`, a 15px muted lead, and `actions` (right from 640px, below on phones). |
| `Popover` | `ui/popover.tsx` | shadcn/ui's popover (Radix), restyled: a white card floating over the page (hairline and `shadow-pop`, `rounded-card`), aligned to the end of its trigger, kept 16px from the screen edges. Focus the panel itself on open (`onOpenAutoFocus`), so a mouse click doesn't ring the first button. Used by the notifications bell. |
| `Select` | `ui/select.tsx` | shadcn/ui's select (Radix), trimmed and restyled: a 44px field-style trigger (`rounded-control`, `border-field`, chevron) and the list as a white card under it (hairline and `shadow-pop`, `rounded-card`, 44px rows, a violet tick on the chosen one), kept 16px from the screen edges. Radix brings arrows, type-to-jump, Escape and focus return, and a hidden native select so a `name` submits with the form. Radix allows no empty value, so a "no choice" option uses a stand-in value and the caller submits nothing for it (`landing/platform-picker.tsx`). It needs JavaScript to open. Every form dropdown is this select through `SelectField` and `SelectInput` (`ui/select-input.tsx`, since 2026-12-04): the "no choice" placeholder is written back as an empty value, so the form submits `""` as the native select did; `SelectContent` takes a `container`, so a list opened in the directory's filter sheet (a native `<dialog>`) is drawn inside it. A required select left empty keeps focus on its visible trigger, not on Radix's hidden select (`e2e/select.spec.ts`). Used by the hero's platform choice. |
| `Callout` | `ui/callout.tsx` | One style for every status message in the portal. Tones `info` (a `panel`), `attention` (pale butter with a sun outline), `success` (mint), `danger` (white, danger outline and icon). Icon, bold title, text, optional `action`. Quote an admin's note on its own line, so a note ending in a full stop doesn't get a second one. |
| `Skeleton` and friends | `ui/skeleton.tsx` | shadcn/ui's Skeleton, restyled (`skeleton` utility). `PageLoading` (the fallback wrapper with its screen-reader label), `HeaderSkeleton` (crumbs, action), `SectionTitleSkeleton`, `PanelSkeleton`, `FormSkeleton`, `FiltersSkeleton`, `CardGridSkeleton` (`action`, `creator`, `campaign`), `TableSkeleton` (like `CampaignTable`). Compose them to match the page's real layout so nothing jumps when it arrives. `OnboardingStepSkeleton` (in `onboarding-step.tsx`), `SidebarSkeleton` and `TopBarSkeleton` (in `portal-shell.tsx`). |
| `BoardToolbar` | `board/board-toolbar.tsx` | The search and filters above a Kanban board (the hiring board, "Your work"): a `FilterBar` holding Search, an optional Campaign select, and the people stack (the first 8 avatars, then a "+N" chip; tap one to narrow the board to them), with active filters as chips and "Clear all". A GET form, so every filtered board is a URL (`q`, `who`, `campaign`, `col`); the page filters the cards on the server with `matchesBoardFilter`. |
| `BoardCardHeader`, `BoardCardAmount` | `ui/board.tsx` | The anatomy every Kanban card shares, after the landing page's board: an avatar, a bold name or title and one muted line (`BoardCardHeader`); then the amount with a pastel pill for where it stands (`BoardCardAmount`, tones neutral, lilac, mint, sun, coral, always ink text); then what matters in this column and its buttons. On the hiring board the line is "Food and drinks · Instagram · 5K–10K" (`creatorDetailLine`: first niche, biggest platform, verified count or self-reported range). |
| `Tooltip` | `ui/tooltip.tsx` | shadcn/ui's tooltip, restyled: a small ink label with white text, opened by hover and keyboard focus, kept inside the window by Radix. Used for the people stack's names. Touch screens don't hover, so a tooltip never carries information that isn't also in the page's text. |
| `EmptyState` | `ui/empty-state.tsx` | What a list shows when it has nothing yet: large clay tile, title, one line, optional action. With no results, keep the results count for screen readers only (`sr-only`) so the message isn't repeated. |
| `StatusPage` and `ErrorStatus` | `ui/status-page.tsx`, `ui/error-status.tsx` | A whole page that says one thing: a large gradient code (`404`, `500`), a heading, one or two plain lines, actions and, for errors, the error's reference (`digest`). `StatusPage` is the layout (on the public site a `main` on the hero's aurora and dot grid; with `inPortal` a plain block inside the portal's own `main`). `ErrorStatus` is the client component every `error.tsx` renders: it adds a retry, a way home, the support email and `noindex`, and never shows the error itself. Used by `not-found.tsx` (the public one brings the header and footer itself; `(portal)/not-found.tsx` stays in the shell), the `error.tsx` files (root, `(marketing)`, `(portal)`, `creators`) and `global-error.tsx`. Say nothing about money or what was saved: the page can't know. |
| `ActionCard` | `ui/action-card.tsx` | A quick action (Clay-style): a `panel` with a large clay tile, title and one line; the whole card is one link. Lifts on hover; a small round arrow chip in the corner turns ink on hover. |
| `TABLE` | `ui/table.ts` | Class names for the one table look, so each table keeps plain markup: `frame` (white `panel`, clipped), `head` (`surface-soft/60`), `th` (40px tall, 11px semibold capitals, 0.06em tracking, muted), `body`, `row` (hover wash), `td` (16px sides, 20px at the row's ends, 12px top and bottom), and `list`/`listRow` for the stacked list a table becomes under 640px. Every table uses these; don't restyle one table on its own. |
| `Pagination` | `ui/pagination.tsx` | The pager for every list: "49–72 of 222 campaigns" at the left; Previous, numbered pages (first, last, the current one and its neighbours, "…" for gaps) and Next at the right. The current page is an ink square; steps are 44px on touch, 36px from 1024px; Previous/Next show only their arrows on phones. Links only (`hrefFor`), so every page is a URL. With one page it shows just the count; with nothing, nothing. `framed` puts it in the foot of a table or `SectionCard` (`surface-soft/60` strip); without it, it stands 24px under a card grid. Page maths is in `lib/paging.ts` (`parsePage`, `pageOf`, `pageWindow`, `pagedHref`). |
| `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` | `ui/tabs.tsx` (client, Radix) | Tabs that switch panels on one page, in the same `surface-soft` track and white current pill as `FilterTabs`. Radix gives the roles and arrow-key movement; the track scrolls sideways on phones. Use it when the panels are parts of one thing the person is editing; use `FilterTabs` when each group is its own URL. Used on `/profile` (`profile-tabs.tsx`): the open tab is the URL hash, so `/profile#cover` opens Details and scrolls to the cover; every panel stays mounted so unsaved typing survives a switch. |
| `FilterTabs` | `ui/filter-tabs.tsx` | A segmented row of links that narrows a list to one group, each with its count ("Live 1"): a `surface-soft` track, the current tab a white pill with a lilac count. Used on a business's campaign list (All, Live, Drafts, Ended), the applicants page, admin reports and admin payouts. Scrolls sideways on phones. Use it for a handful of fixed groups; use `FilterBar` for fields. |
| `CreatorCard` | `creators/creator-card.tsx` | One creator in the directory (public and portal; rebuilt 2026-11-23). A `rounded-panel` `panel`; the picture leads, inset 8px at 4:3: the creator's cover with their photo set into its bottom-left corner (72px, white ring), or with no cover the photo or initials filling the frame; a white "Verified" pill over its corner when any account is verified. Then the name (Bricolage 18px, one line, an `h3`), place, the first two lines of the bio, up to two niche chips and "+n" (`surface-soft` pills), and a footer strip under a hairline with the platforms (`PlatformSummary`) and, for viewers who may see it, the rate. The picture zooms 1.02 on hover. The name link stretches over the card. Cards differ by what the creator added, never by rank. |
| `CampaignCard` | `app/(portal)/(influencer)/campaigns/campaign-card.tsx` (`UgcCard` beside it in `ugc/ugc-card.tsx`) | One open campaign for a creator, laid out 2026-12-22 as a card with room to breathe. A 16:7 cover band (`CoverImage`, the business's first name set large on a colour fixed by name) with the "Pay per click" or "You qualify" pills (white, `shadow-card`) over its top edge. Then the business's tile, name, place and rating; the title (18px semibold, two lines at most); the niche and platform chips; "What you post"; and the first reason when they don't qualify. A pay row under a hairline: "Per creator · places left" on the left, the price in display type on the right with "You receive …" under it. A footer strip: where (anywhere in Nigeria or the states) and the application deadline on the left, a `secondary` "View" button on the right. The whole card is one link. |
| Search field | `ui/field.tsx` (`TextField compact type="search" icon={Search}`) | The first field in a `FilterBar`, name `q`, wider than the selects. Words are trimmed and capped at 60 characters (`lib/search.ts`) and show as a "Search" chip. Creators: name, city, state, niche names. Campaigns: title, brief, business name. Matching is in the database (`search_pattern`, migration `20261116100000`). |
| `QueueCard` | `app/(portal)/(admin)/admin/queue.tsx` | One admin queue: a `SectionCard` with the count as a pill, an optional one-line note, hairline-divided rows and a framed pager (10 a page). |
| `CampaignTable` | `campaigns/campaign-table.tsx` | A business's campaigns, in the shared table look (`TABLE`, below): a table from 640px, a stacked list on phones; the title is the link and the whole row follows it. `footer` takes a `<Pagination framed />`. |
| `LedgerTable` | `money/ledger-table.tsx` | A person's wallet history (the business and creator wallets). Takes ledger rows as stored and words them with `describeLedgerRow` (`lib/ledger-words.ts`): date, what happened, and the amount with a green `+` or ink `−` sign in `tabular-nums`. Same pattern as `CampaignTable`: a table from 640px, a stacked list on phones. Show `EmptyState` instead when there are no rows. |
| `AdminLedgerTable` | `money/admin-ledger-table.tsx` | The whole ledger for admins, one line per row: time, event (with who and why), raw account name, owner, a link to the hire's money trail and the amount **as stored** (wallets, escrow and revenue are negative when money is owed or earned), with `+`/`−` and screen-reader words. Table from 640px, stacked list on phones. Admin pages only. |
| `NichePicker` | `creators/niche-picker.tsx` | Niche pills (checkboxes named `niches`), up to three; controlled. Profile editor and onboarding. |
| `Directory`, `DirectoryFilters`, `CreatorProfileView` | `creators/directory.tsx`, `creators/directory-filters.tsx`, `creators/creator-profile-view.tsx` | The creator directory and a profile, shared by the public pages (`basePath="/creators"`) and the business portal (`/business/creators`, denser: smaller search, `inPortal`). See "Directory pages" and "Creator portfolio" under Page patterns. |
| `FilterSheet`, `SubmitOnChange` | `creators/directory-controls.tsx` (client) | `FilterSheet`: one native `<dialog>` inside the directory's GET form; a bottom sheet (`rounded-t-frame`, backdrop `ink/60`) opened by a Filters button with a count below 1024px, and an ordinary row of fields in the page from 1024px (a closed dialog shown with author styles). `SubmitOnChange` submits the form when a select inside it changes (Sort and the filters); without JavaScript the Search button still applies it. |
| `PortfolioGallery` | `creators/portfolio-gallery.tsx` (client) | A creator's work samples: 4:5 tiles (2 across, 3 from 640px), each a `figure` with a button that opens the picture whole in `Dialog`, and the creator's caption as `figcaption` with the platform icon. The lightbox has Previous/Next (and the arrow keys), "1 of 3, on Instagram", and "See the original post" only when the database sent a link (businesses and admins). Tiles zoom 1.03 on hover. |
| `CoverImage` | `creators/cover-image.tsx` | The band across the top of a profile (`rounded-frame`): the cover, or with none a flat pastel picked from the name (`toneFor`, the same as `CreatorPhoto`) with the first name set huge in Bricolage in the bottom-right corner, clear of the photo. Decorative (`aria-hidden`). |
| `TrackRecord` | `creators/track-record.tsx` | Real facts only, as a `dl` with small icon tiles: paid jobs on Pitchype (left out at zero), "On Pitchype since" (month and year, Lagos), and how many accounts are verified (left out at zero). |
| `ShareProfileButton` | `creators/share-profile-button.tsx` (client) | `secondary` button: the phone's share sheet when there is one, else copies the canonical page address (no tracking parameters). Says "Link copied" on the button for 4 seconds; if copying fails it shows the address to copy by hand. Feedback is in an `aria-live` region on the button, not a toast. |
| `Analytics` (cookie banner) | `analytics/analytics.tsx` (client) | The public pages' cookie choice: a `glass` card with `shadow-pop` and a hairline ring, fixed 16px from the bottom (full width on phones, 384px at the right from 640px), `enter` on arrival. One sentence and a Privacy notice link, then "No thanks" (`secondary`) and "Allow" (ink) side by side at the same size, so saying no is as easy as yes. Doesn't take focus. Shows only when `NEXT_PUBLIC_GTM_ID` is set and no choice is saved; the footer's "Cookie choices" reopens it. |
| `Dialog` | `ui/dialog.tsx` | shadcn/ui's dialog (Radix), trimmed and restyled: a white `rounded-panel` card with `shadow-pop` over an `ink/60` overlay, a 44px round close button top right (`closeLabel` names it), a short fade (motion-safe). Focus trap, Escape and focus return come from Radix. Used by the portfolio lightbox. |
| `DirectorySkeleton`, `ProfileSkeleton` | `creators/directory-skeleton.tsx`, `creators/profile-skeleton.tsx` | The loading shapes of the directory (search, niche index, toolbar, card grid) and a profile (band, overlapping photo, name, bio lines, sample tiles, facts card), for the public pages and the portal. |
| Illustrations | `landing/hero-illustration.tsx`, `brand/auth-scene.tsx` | Built from the fragments and stickers. Stickers sit only over empty areas. |
| `Rounds`, `ProofFields` | `engagement/rounds.tsx`, `engagement/proof-fields.tsx` | `Rounds` lists a job's submitted rounds as hairline-divided rows for a `SectionCard`: "Round 2 · Sent back" and the date, links (new tab, `nofollow`), 96px screenshot thumbnails from signed URLs, the note, and for a sent-back round a `surface-soft` box of reasons. `ProofFields` (client) is the links textarea and a multiple screenshot input shared by every proof form; `formDataWithShrunkScreenshots` shrinks pictures to 2,000px JPEG in the browser before upload; the links box is capped at ~5,000 characters and `onScreenshotsChange` lets a form clear a "too big together" message when the choice changes. |
| `DisputeForm` | `engagement/dispute-form.tsx` | The "Open a dispute" disclosure shared by both sides: a reason (20 to 2,000 characters) plus `ProofFields`. The page passes its own Server Action (`action`, which calls `openDisputeFromForm` in `lib/open-dispute.ts`) and the `intro` sentence that says what the dispute is about. |
| `ProofLinks`, `ProofShots` | `engagement/proof-list.tsx` | The links and screenshots on a round or a dispute statement, shared by `Rounds` and `DisputeThread`; same rules (new tab, `nofollow`, 96px thumbnails from signed URLs; `label` starts each picture's alt text). |
| `DisputeThread` | `engagement/dispute-thread.tsx` | One dispute for the creator, the business and admins: a `Callout` (how it stands, with the expectations sentence, or how it ended, worded by `describeDisputeEnd` in `lib/dispute-words.ts`), "What the job was" (terms and brief), "The work sent in" (`Rounds`), then "Statements" oldest first with "Creator" / "Business" / "Pitchype" labels and, while open, the add-a-statement form (`StatementForm`, client) and, for the opener only, `WithdrawDisputeForm` (client disclosure). Each page passes its own role's Server Actions. `DisputeSkeleton` is its loading state. The admin page adds a `SectionCard` with the decision form (`admin/disputes/decide-form.tsx`, same preview as the escrow `SettleForm`, both through `describeSettlePreview`). |
| `StatusPill`, `DeliverableList`, `RequirementList` | `campaigns/campaign-facts.tsx` | A campaign's status; what each creator posts and when; who can apply. Given a creator's `problems`, each requirement shows a tick or a cross (with words for screen readers). |
| `CampaignAttachmentsCard`, `RemoveAttachmentForm` | `campaigns/campaign-attachments.tsx`, `campaigns/remove-attachment-form.tsx` (client) | What a business attached to a campaign, as an "Attachments" `SectionCard` of hairline rows: "Open PDF" with "name, N pages, 1.8 MB" under it; each link by its label (or "Link") with its host in muted text; then the images in a three-column grid of square thumbnails (plain `<img>`, `loading="lazy"`, signed 10-minute URLs), each opening full size and with a "Download" link. Links and the PDF open in a new tab with `noopener noreferrer`. Renders nothing when nothing is attached or the viewer may not see it. Used on the creator campaign page, the job page and the business campaign page. Given `removeAction` (admins only), each item gets a red "Remove" disclosure asking for the reason the business sees (2 to 200 characters); the images' Removes sit below the grid, where the field has room. |
| `CreatorPhoto` | `creators/creator-photo.tsx` | A real creator's square photo (`rounded-card`), or their initials on a brand colour picked from their name. Decorative: the name is always beside it. Not `Avatar`, which is for fictional people. |
| `PlatformIcon` | `creators/platform-icon.tsx` | Line glyphs for Instagram, TikTok, YouTube and X in Lucide's style. Always next to the platform's name (visible or `sr-only`). |
| `PlatformSummary`, `PlatformDetails`, `VerifiedMark` | `creators/platform-list.tsx` | Followers as "10K–50K" or a verified count, labelled "Self-reported, updated …" or "Verified, as of …". `VerifiedMark` is the mint "Verified" pill; on cards (`PlatformSummary`) a verified platform gets a solid `brand-coral` seal with a white tick. For businesses and admins only (the platform's `audience` is null for everyone else, and then nothing shows): cards add one `text-xs` line per platform, "≈1.3K views/post" (muted) or "Views are low for this audience size" (ink, medium), and nothing for no check or too few posts; profiles add the figures (`audienceText`), "Checked by Pitchype on …", "No view figures yet", and for a flag an `info` `Callout` restyled as a `bg-canvas` well inside the row. Never red. |
| `SectionCard` | `ui/section-card.tsx` | A titled card: a 48px header strip (15px semibold title, then `aside` on the right for a count pill, a status pill or a link) over content that runs edge to edge. Lists inside it are `divide-y divide-hairline` rows with `px-4 sm:px-5`; never put another card inside one. `padded` pads the content for forms and prose; `anchor` puts an id on the section for jump links. Used by "Needs you", "Your profile", the hiring pipeline, and the sections of the wallet, account and profile pages. |
| `StatCard`, `TILE_TONES` | `ui/stat-card.tsx` | One figure about the account: a flat 32px pastel icon tile and a 13px muted label, the figure in display type (28px, `tabular-nums`), and one muted line saying what it means. `href` makes the whole card a link that lifts on hover. `emphasis` turns it into the page's one ink card (white text), for the money someone can act on; use it at most once per page. Real figures only: no trend arrows, percentages or sparklines until there is stored history to draw them from (CLAUDE.md §3). `TILE_TONES` maps a `Tone` to its flat fill class, for small icon tiles elsewhere. |
| `TaskList`, `Task` | `(portal)/home/task-list.tsx` | "Needs you": a `SectionCard` listing the specific next steps waiting on this person, most urgent first. Each row is an icon tile, a bold title, one muted line and one `sm` button (ink for the first thing to do, `secondary` for the rest). The header shows the count in a lilac pill. With nothing to do it says "Nothing is waiting on you right now." Tasks are built from real records in the home page, never invented. |
| `HomeGreeting` | `(portal)/home/task-list.tsx` | The top of a home page: "Hi Ada" in `text-display-page`, one muted line worded from what is actually waiting, and the page's buttons on the right (below on phones). |
| Hiring pipeline | `(portal)/home/business-home.tsx` (`Step`) | A `SectionCard` with four stages side by side (two by two on phones): To review, To pay, In progress, Completed. Each is a coloured dot and label, a display-type count and one line. To review and To pay link to where the work is when their count is above zero. Counts come from `hirePipeline` in `lib/home.ts`, which reads `listMyHires` (`lib/db/applications.ts`). |
| `Board`, `BoardColumn`, `BoardCard`, `BoardTabs` | `ui/board.tsx` (client), column rules in `lib/board.ts` | The Kanban board. Columns are `canvas` wells with an inset hairline (a coloured dot, 13px title, count pill and a one-line hint), side by side from 1024px in a row that scrolls sideways if it must; below 1024px one column shows at a time, chosen with `BoardTabs` (links carrying `?col=`, so it works without JavaScript). Cards are white `panel`s on `rounded-xl` with `sm` buttons. **Dragging has no rules of its own:** a card may hold elements marked `data-drop-action="<column key>"` (a button, a submit button or a link); it can be dropped on exactly those columns, and dropping clicks that element. So a drag does what the visible button does, with the same confirmation and server checks, and a card changes column only when the page returns with the new state. Never add a drop that skips a confirmation or moves money by itself. Droppable columns get a violet ring while a card is held and a lilac wash under it; draggable cards show a grip icon and a grab cursor from 1024px. Buttons stay for keyboards and touch screens (native drag and drop doesn't run there). An empty column says "Nothing here". `BoardSkeleton` (in `ui/skeleton.tsx`) is the loading shape. |
| Home pages | `(portal)/home/` | See "Home pages" under Page patterns. |
| `Stars` | `ratings/stars.tsx` | A hire rating as five Lucide `Star`s (16px), filled ink up to the value and outlined in `field` grey after it, read as one image ("4 out of 5 stars"). Never coloured gold or yellow; stars are always drawn with the icon, never the "★" character. |
| `RatingSummary` | `ratings/rating-summary.tsx` | "★ 4.6 · 12 ratings" (`ratingSummaryText`), the star drawn as a filled ink icon at the text's size, `tabular-nums`, read as "Rated 4.6 out of 5 from 12 ratings". Under 3 raters it is "Not enough ratings yet" in muted text, never stars. One line under a name (applicants, the board card for a business with an average), or larger (`text-lg font-semibold`) at the top of a ratings section and on `/ratings`. |
| `RatingList` | `ratings/rating-list.tsx` (client) | The ratings others see, one per rater, newest first, as hairline-divided rows: `Stars`, the comment (if any), "{rater} · Nov 2026" muted, and the rated person's reply indented under a 2px hairline rule ("Reply from …"). The first 5 show; "Show all N ratings" (`secondary`, `sm`) opens the rest in place and moves focus to the first new one. Star-only ratings are listed too, so the list matches the count. Nothing renders for an empty list (the database sends none under 3 raters). |
| `RateHirePanel` | `ratings/rate-hire-form.tsx` (client) | Rating the other side on a hire page: a star picker on real radio buttons (44px targets, outline star turning ink on hover and choice), an optional comment with a counter, then the person's own rating with Edit and Remove and "Hidden until …" until the reveal, and both ratings read-only after it. The panel keeps the last answer in one `FormMessage` at its top, because the page refreshes after each save. The `/ratings` page (`(portal)/ratings/received-rating.tsx`) uses the same pieces for the ratings a person received: reply (a `surface-soft` box "Your reply" with "You can change this until …"), "Report this rating" in a `<details>` disclosure (pill reasons, optional note), and "Removed by Pitchype" for a hidden one. |
| `UgcTermsCard` | `ugc/ugc-terms-card.tsx` | A UGC campaign's whole offer in one `SectionCard`, grouped under small headings (The content, What each creator makes, Who it's for, The pay and dates, Usage rights) as label and value rows (`dl`, 11rem labels from 640px, stacked on phones; a row with no value is left out) and short bulleted lists for talking points, dos and don'ts. Ends with the `RightsSummary`, the portfolio line and the licence sentence. `viewer` (`business`, `creator`, `admin`) changes only the title ("What you asked for", "What the business asks for", "What the business asked for") and the lines that say "you"; the licence sentences come from `UGC_LICENCE_WORDS`. On a creator's job page it sits above the apply form at every width. |
| `RightsSummary` | `ugc/rights-summary.tsx` | The ticked usage rights as a wrap of `surface-soft` pills, one word each ("Organic social", "Paid ads", "Reposting by other creators", "For 12 months" or "No end date", the territory, and, when the business asked creators to also post, "Creator also posts on TikTok or Instagram"). The words come only from `rightsSummary()` in `lib/ugc.ts`, so the form's preview, the terms card, the apply box, the agreement card and the job pages say the same thing. |
| `RightsFields` | `ugc/rights-fields.tsx` (client) | The rights part of the UGC form: an info `Callout` ("What you get": a licence for what is ticked once payment is released; the creator keeps the copyright), a fieldset of checkbox cards (2 columns from 640px; reposting by other creators carries a muted explanation), "For how long?" (3, 6, 12, 24 months or "No end date") and "Where?" selects, a "Should creators also post it?" fieldset (optional; the same checkbox cards, one per platform: TikTok, Instagram, YouTube, X; repeated checkboxes named `postOn`, none ticked means delivery only; `showPostOn={false}` hides it, as the rehire offer form does, which carries the source campaign's choice as hidden `postOn` inputs and still shows it in the summary), portfolio use as a Yes/No `ChoiceGroup` (Yes preselected), and a live `RightsSummary` preview. Fields are named like the database columns, except `postOn`. |
| `DraftsField` | `drafts/drafts-field.tsx` (client) | The approval-before-posting switch on a campaign form (`defaultChecked`, `disabled`, `error`): one hairline `canvas` card with a checkbox named `draftsRequired` ("Creators send a draft for my approval before they post", a muted one-line explanation) and, directly beneath it **whenever it is ticked** (also when a saved draft opens already ticked), the one notice `DRAFT_SILENCE_NOTICE` in a `surface-soft` box (indented 2rem from 640px, full width on phones; announced politely when it appears). A refused save is shown under it in the `FieldMessages` danger style. A disabled field isn't sent with the form. Not rendered for a pay-per-click campaign (the influencer form leaves it out, which clears it: `parseDraftsRequired()`). Used by the rate-card request form (`rate-card/request-form.tsx`, above the total) and the rehire offer form (in "The job"), where the choice is frozen on the request or offer and the creator's card says `DRAFT_CREATOR_TERM`; and by `campaign-form.tsx` (last step, before the timeline; the last look repeats the notice as "Drafts first") and `ugc-campaign-form.tsx` (usage rights step); a draft campaign's page repeats the notice in an info `Callout`, and creators see `DRAFT_CREATOR_TERM` ("You send a draft for approval before you post") in the campaign's terms before applying. |
| `UgcCampaignForm` | `(business)/business/campaigns/ugc-campaign-form.tsx` (client) | The UGC campaign builder: the same `StepProgress`/`BuilderStep` frame and spend summary as the influencer builder (`campaign-form.tsx`), in four steps: The brief, Who can apply, The work and the pay, Usage rights. Repeated fields (talking points, dos, don'ts) are add/remove rows. The type is chosen on `/business/campaigns/new` with two `ActionCard`s (Clapperboard, Megaphone); a UGC campaign is edited only while it is a draft. |
| `SampleLinks` | `ugc/sample-links.tsx` | An applicant's sample links as a short list: the site (host without `www.`) as a link that opens in a new tab with no referrer, then the caption in muted text; only an https address becomes a link. Used on the business's applications screen and the creator's own application. |
| `ApplyUgcForm` | `(influencer)/campaigns/[id]/apply-ugc-form.tsx` (client) | The apply box on a UGC job: up to 3 sample link rows (link and an optional short caption), an optional price of your own with what you'd receive after our fee, a short pitch, the ticked rights again in short, and the one required checkbox that accepts the business's usage terms, in the consent words of `UGC_LICENCE_WORDS.creator`. Refusals appear under the field they belong to. |
| `AgreementCard` | `ugc/agreement-card.tsx` | A hire's recorded usage agreement in a `SectionCard`: when the creator accepted the terms, when the business approved the hire ("Not recorded" if missing), the licence line from `licenceWindow()` (Starts if the payment is released in full / Active from … until … / Ended / No licence: the work was not released in full), then "What was ticked" as a `RightsSummary` and the viewer's licence sentence. Shows the terms the creator accepted, frozen, not the campaign's current ones. Says what was ticked and when, and makes no claim about legal effect. On the creator's job page, the business's hire page and the admin's dispute page (`viewer` picks the words). |
| `DeliverableLinks` | `ugc/deliverable-links.tsx` | The links delivered on a UGC hire, an ordered list "Piece 1 · host". A YouTube, Vimeo or Google Drive file link plays in a 16:9 `rounded-lg` frame with a hairline (a sandboxed lazy iframe; the address is built from the parsed id, `deliverableLinkView()` decides); every playable or plain link also has "Open link" (new tab, `noopener noreferrer nofollow`, the real host named for screen readers). A link nobody could scan says "Not scanned: we couldn't check this link, so open it with care." in muted text; a flagged one has no player and no anchor and says so in `text-danger`. One line, "Download your copy now; Pitchype doesn't store the video.", sits under the list (only under the newest round). With `kind="post"` it draws a creator's live posts instead ("Live post 1 · tiktok.com", no reminder line); `Rounds` shows them under a "Live posts" label after the pieces when the campaign also asks creators to post (`pieceCount`), and the business's review panel puts an "Approved draft" block above the round when the pieces are the approved draft's. The creator's UGC submit form (`UgcSubmitForm`) shows, by `ugcSubmissionPlan()`: the piece link boxes, a "Your live post" fieldset (one box per chosen platform, at least one filled) and/or a `surface-soft` line saying the pieces are the approved draft's. |
| `DraftList` | `drafts/draft-card.tsx` | A hire's drafts (approval before posting) as rows for a `SectionCard`, newest first: "Draft 2 · Waiting for approval" (`DRAFT_STATUS_WORDS`: Waiting for approval, Approved, Approved automatically, Changes asked for, Closed) with the send time at the right, the links, the caption, one line on where it stands and what silence does ("Answer by 23 Dec, 10:00 am (Lagos time). If it isn't answered by then, it's approved automatically…"), and for a draft sent back a `surface-soft` "What to change" box with the reasons. With `scans` (the business's page) the links are `DeliverableLinks` previews; without it (the creator's own page, an admin) they are plain `ProofLinks`. `waitingActions` is drawn under the draft that is waiting: the business's `DraftReview`. A draft that lapsed reads "Approved automatically" before the daily job writes it. Read only, no frame (put it in a `SectionCard`, `anchor="drafts"`). |
| `DraftReview` | `(business)/business/engagements/[id]/draft-review.tsx` (client) | The business's answer to the waiting draft, in a `surface-soft` rounded box: an ink "Approve draft" button and a secondary "Ask for changes" toggle (`aria-expanded`) that opens a text area, one reason per line (1 to 5), with "Send it back" and "Not yet". The fourth and last draft shows only Approve, above it the words saying why (it can only be approved; talk to the creator in chat first; the final work is still reviewed). Results show through `FormMessage`; a draft answered first reads in words, not an error page. |
| `DraftForm` | `(influencer)/jobs/[id]/draft-form.tsx` (client) | The creator's draft form in a `panel`: one link field to start, "Add another link" up to five (all named `draftLink`, typed values come back after a refusal), an optional caption (1,000 characters), how many drafts are left and the 3-day rule in words. It stands where the final form would: until a draft is approved the final-submission form is replaced by an attention `Callout` "Send your draft for approval first", and the form shows only while a draft can be sent (none waiting, rounds left). |
| `AdminDrafts` | `drafts/admin-drafts.tsx` (server) | A hire's drafts as a read-only `SectionCard` "Drafts before posting" (`DraftList`, plain links) on the admin dispute and money-trail pages; nothing when the hire has none or the read fails. |
| `UgcResults`, `UgcResultsSkeleton` | `ugc/ugc-results.tsx` | The business's UGC campaign results: eight stat tiles (`rounded-card bg-surface-soft`: Creators hired, Paid for, Delivered, Approved, Sent back for changes, Average time to deliver, Spent so far, Average cost per approved deliverable; each a label, a tabular figure and an optional muted note), then one row per creator, stacked in a hairline-divided list below 640px and a table (`TABLE`) from 640px with the creator, status, delivered, rounds and a `RatingSummary`. No reach, views or clicks. Not drawn until a hire is paid; it loads in its own `Suspense` with its skeleton. |
| UGC job card | `(influencer)/ugc/ugc-card.tsx` | One open UGC job in `/ugc`: the business's initial tile and name (with its rating line), the title (two lines at most), a line saying what each creator makes and the rights, an eligibility note when the creator doesn't fit, and a footer strip with the pay, the closing date and the places left. Shaped like the campaign card but with no platform chips (a UGC job has none); the whole card is one link (`after:absolute`). `/ugc` has a search box, niche and content-style filters as chips that remove one at a time, and the usual paging. |
| Portal nav | `shells/portal-nav.tsx`, `lib/portal.ts` | Links sit under small uppercase captions (`group` on each `NavItem`; `navGroups` groups them): Work / Money / You for creators (Home, Campaigns, Your work, Inbox; Wallet; Your profile, Ratings), Hiring / Money / You for businesses (Home, Hiring board, Campaigns, Find creators, Inbox; Wallet; Ratings); both end with Help (Feedback). Rows are 38px from 1024px and 44px in the phone drawer. Active: a white `panel` pill, ink semibold text, violet icon. Hover: ink at 4%. Unread counts are a 20px ink pill. Above the account card sits `EscrowNote`, a lilac-to-sky tinted card saying what escrow means for that role (none for admins). The account card shows the name and the role. The sidebar ends with Help, Terms and Privacy in `text-xs` muted; the phone drawer has "Help: email us" above the account block. |
| Shells | `shells/auth-shell.tsx`, `shells/portal-shell.tsx` (+ `portal-nav.tsx`), `shells/onboarding-shell.tsx`, `app/(marketing)/layout.tsx` | See below. |

## Page patterns

- **Marketing pages:** a header attached to the top edge (a solid white `panel` bar with square top
  corners and `rounded-panel` bottom corners, inset 8–16px from the sides and
  sticky, after Clay’s nav: the links sit next to the wordmark, a hairline
  divider and the actions at the far right; 56px tall, 64px from 640px, which
  is the offset the heroes pull up by), sections using `container-page` + `section-y`, headings in
  `text-display-lg`, cards as `panel`s. Nothing on the marketing pages moves
  with the scroll. **The landing page is a front door, not a manual**
  (since 2026-11-29: a visitor should get Pitchype in 10 seconds, about 250
  words in all; design `docs/superpowers/specs/2026-11-29-simpler-landing-page-design.md`).
  It runs: hero (since 2026-11-30 an inset `aurora-dark` panel under the
  header, `rounded-frame`: centred "Brand deals that pay. Every time." with
  "Every time." in `text-gradient-light`, one sentence, a white search pill
  to `/creators` (platform select, search box, violet Search button), chips
  for real directory filters (Verified first, Most followers, four niches;
  one swipeable line on phones), then four creator cards (two by two below
  1024px): real listed creators with a photo, verified first, read as a
  signed-out visitor so no rate ever shows (`listHeroCreators`), with the
  lead platform and followers on a pill and a note that counts are
  self-reported unless verified. Until four creators have a photo the cards
  are sample photos linking to a niche search, with no name, followers or
  price. Under the cards: "Browse all creators" and "Are you a creator? Get
  paid for content"; the four creators are an admin's picks, in order, with
  empty places filled verified first, chosen on `/admin/home-creators`), the
  workflow (`Workflow`, since 2026-11-30: "One job, start to finish", six
  steps for both sides, each a pastel `rounded-frame` panel with a "For
  creators" line, three chips and a sample `ProductFragment`; the heading and
  a dark pill tab bar, `WorkflowTabs`, stick together under the header on the
  canvas, and marks the step in view
  with `aria-current="step"`, one swipeable row on phones; from 1024px each
  panel sticks a little lower than the last so the next slides over it,
  below that they stack; the tabs are plain links, so it works without
  JavaScript and nothing animates), a two-card split
  (`AudienceSplit`, "Start on your side", since 2026-11-30: the creators'
  card on `aurora-dark` with a coral button, the businesses' card on
  `brand-lilac` with an ink one; each has its lead, three coral-dot facts and
  a sample photo with a white chip, and links to its audience page), one fee line (`FeeLine`, linking to
  `/pricing`), four FAQs (one `panel` per question), the closing aurora band
  (join as a business or a creator, or log in), and the footer signing off
  with the name in giant faded type. New detail goes on an audience page,
  `/pricing` or `/how-escrow-works`, not on the home page. The header holds
  For creators, For businesses, How it works (`/how-escrow-works`), Pricing,
  Log in and Get started; its links collapse into the menu below 1024px.
- **Pricing** (`/pricing`): `AudienceHero`, both `FeeReceipt`s for the
  example job with the fee notes (`Pricing` in `landing/pricing.tsx`), the
  cost questions taken word for word from the audience pages' FAQs, and
  `AudienceCta`.
- **How escrow works** (`/how-escrow-works`): the four steps, the bento of
  features (`landing/features.tsx`, moved from the home page), the fees, the
  outcomes table, pay per click and its FAQ.
- **Audience pages** (`/for-business`, `/for-creators`; `app/(marketing)/`):
  one in-depth page per side, so each side learns what Pitchype does for it
  and the home page stays a front door. Built from `AudienceHero` (the home
  hero's aurora and entrance, one sign-up button for that side, no
  illustration), `AudienceWhy` (the usual-way-against-Pitchype
  `ComparisonTable`, for one side), the shared "How it works" `StepList`,
  page-specific sections co-located in the page's `sections.tsx` (icon
  `ClayTile` cards with sample `ProductFragment`s; on `/for-business`,
  `CampaignTypesSection` compares the two campaign types as two `panel`
  articles side by side from 1024px, each with a sample fragment, numbered
  "How it works" steps and a "You set / You pay / Creators are paid" list
  pinned to the bottom so the two line up), the side's audience
  section with its calculator and sourced figures (`landing/audiences.tsx`),
  a `FeeReceipt`, a `Faq` with that side's questions, and `AudienceCta`.
  Every sign-up button on the page carries `?role=` (the header’s too, via
  `signupHrefFor`), so sign-up doesn’t ask which side again. Copy covers only
  what is built. A new product (UGC first) adds a section to the right page.
- **Figures from outside sources** (`landing/stats.tsx`, `StatGrid`): big
  number, one sentence, and a "Source:" link under each, plus a line saying
  they're global or US figures. Every number needs a public source and the
  date it was checked; never add one without (CLAUDE.md §3).
- **Calculators** (`landing/earnings-calculator.tsx`,
  `landing/budget-splitter.tsx`): a white card on the aurora, labelled
  `Slider`s (`landing/slider.tsx`, styled by `.range` in `globals.css`), the
  result in a `surface-soft` list announced with `aria-live`, and a line
  saying it's an example, not a promise. Fee maths comes from `lib/fees.ts`
  (`feeExample`, `pricePerCreatorWithin`), never re-implemented.
- **Auth pages** (`AuthShell`): wordmark top left, a narrow form column
  centred vertically (it enters with `enter`), `AuthHeading` (title plus
  one-line lead), the form, `AuthAlternative` ("New to Pitchype? Create an
  account"), Privacy and Terms at the bottom. On screens 1024px and wider, the
  aurora illustration panel (`rounded-frame`) fills the right half.
- **Onboarding** (`OnboardingShell`, `app/(onboarding)/`): the canvas, the
  wordmark centred (from 640px) and Sign out at the top, one question per
  screen in a framed card (`rounded-frame panel`, up to `max-w-6xl`). Each
  step (`OnboardingStep`) is a split: the question column (segmented progress
  and "Step N of M", a back link beside a `text-display-lg` question, a
  one-line lead, the field, an ink Continue and "Finish later") and an aurora
  panel holding the "why we ask" card (clay tile, title, two lines; copy in
  `steps.ts`, `why`). The panel is on the left from 1024px and after the
  question on phones, and alternates cool and warm aurora per step. The done
  step can pass `showcase` (the creator's directory card) to fill the panel
  instead. A 3px coral-to-violet progress bar runs along the top of the page
  (`aria-hidden`).
- **Portal pages** (`PortalShell`, every page under `app/(portal)/`): the
  layout draws the shell once. Since 2026-11-16 the portal follows a modern
  dashboard-kit look (structure borrowed from HeroUI Pro's dashboards; none
  of its code, and no new dependencies), on our own tokens. From 1024px, a
  248px sidebar on the canvas (wordmark; the role's links under captions,
  the active one a white `panel` pill with a violet icon; the escrow note;
  the account card) and the work area as one white panel inset 8px
  (`rounded-frame`, hairline, `overflow-clip` so the sticky glass top bar
  keeps working). The 60px top bar holds the section name on the left and,
  on the right, the role's main action (`sm` button, not on `/home`), a
  creator's wallet balance as an outlined chip, and the bell. Below 1024px,
  the work area is the whole white page under a 56px glass top bar whose
  menu button opens the same sidebar contents in a native `<dialog>` that
  slides in from the left. Density: controls inside the shell and inside
  rows are 36–38px from 1024px and at least 44px on touch screens. Pages
  start with `PageHeader`, keep reading and form pages to `max-w-3xl` and
  let tables and grids use the full width. Cards are `panel`s on
  `rounded-card`, 12px apart in a grid; a card with a title is a
  `SectionCard`; figures are `StatCard`s. Tinted fills are only for
  callouts, pills, icon tiles and quiet boxes. Status is a `Callout`, empty
  lists an `EmptyState`, quick actions `ActionCard`s. Filter forms are a
  `FilterBar`.
- **Campaign builder** (`/business/campaigns/new` and editing a draft;
  `campaigns/campaign-form.tsx`, rebuilt 2026-11-21): the one form split into
  four steps (Basics; Posts and creators; Pay; Dates and review), each a
  `rounded-panel panel` card headed by a `ClayTile`, a `text-display-md`
  title and one line of why. A segmented progress bar sits above (a step
  name under each segment from 640px, "Step 2 of 4: …" on phones); finished
  steps can be reopened. Continue checks the current step's fields in the
  browser (`required`, `minLength`) before moving on; every field stays in
  the form, so one save sends them all, and a refused save opens the first
  step with an error. Decisions are `ChoiceGroup` cards (how you pay); rules
  that bite later are `Callout`s (locked once live, review before going
  live). A sticky "Your campaign so far" panel sits beside the steps from
  1024px (below them on phones) with the most the business could spend. The
  last step shows "What creators will see" before Save draft. These two
  pages use `max-w-6xl` (the summary column needs it); the live-edit form
  keeps `max-w-3xl`.
- **Home pages** (`/home`, rebuilt 2026-11-16): `HomeGreeting`, any
  `Callout`s, then cards built only from the person's own records.
  **Creator:** four `StatCard`s (wallet balance as the ink `emphasis` card,
  earned in total after our fee, applications waiting, campaigns they
  qualify for; two across on phones, four from 1280px), the "Get listed"
  checklist while they aren't in the directory, then "Needs you" beside
  "Your profile" (photo, city, niches, starting rate, a Listed pill, and a
  row per platform with its verified count or self-reported range), then
  three campaign cards. **Business:** the hiring pipeline (To review links to the hiring board), then "Needs you"
  beside two `StatCard`s (wallet, live campaigns), then the recent
  campaigns table. The greeting row holds the page's main buttons (one for
  creators; "Find creators" and "Post a campaign" for businesses), and each
  task carries its own button, so the older "one action per home page" rule
  no longer applies. Home pages show no charts, trends or comparisons: we
  have no stored history, and we never show invented figures.
- **Boards** (added 2026-11-16): the two places people manage work in
  flight. Which column a card sits in is decided in `lib/board.ts` from what
  has really happened, with tests; cards outside every column (passed,
  withdrawn, lapsed, cancelled, refunded) sit in a "Closed" `<details>` list
  under the board.
  **Business, `/business/board` ("Hiring board"):** one card per creator.
  Columns Applied → Shortlisted → To pay → In progress → Completed, with
  campaign filter pills above ("All campaigns" reads the 12 most recently
  changed campaigns that have applications). Cards: Applied and Shortlisted
  show platforms, the asked price against the campaign's, Hire (the same
  fee-confirmation dialog as the applicants page), Shortlist or Message, and
  a link to the campaign's applicants page for the note, passing and
  blocking; To pay shows the deadline and Pay; In progress and Completed
  link to the hire. Drags: Applied → Shortlisted (shortlists), and Applied or
  Shortlisted → To pay (opens the Hire dialog). A hire that ended unpaid is
  back in Applied with "Hire again". The per-campaign applicants page
  (`/business/campaigns/[id]/applications`) stays as the detailed view.
  **Creator, `/applications` ("Your work" in the nav; the route is
  unchanged):** one card per campaign applied to. Columns Applied → Hired →
  Ready to start → In progress → Paid. Paid shows what reached the wallet
  after our fee. The one drag is Ready to start → In progress, which opens
  the job page where starting work is confirmed.
  Columns for submitted and reviewed work arrive with Stage 7.
- **Detail pages** (a campaign for its business or for a creator, a hire,
  a job; reworked 2026-11-16): two columns from 1280px, one below. The wide
  column holds the content as `SectionCard`s (what's posted, who can apply,
  the brief; or the status `Callout` and the "What's happened" timeline);
  the 22rem column holds the facts and the action (figures, the receipt, a
  creator's Apply form) and stays in view (`xl:sticky`). On phones the facts
  and the action come first on campaign pages, and the receipt sits between
  the status and the timeline on hire and job pages. Page wrapper
  `max-w-6xl` (campaigns) or `max-w-5xl` (hire, job).
- **The pay page stays a narrow single column** (`max-w-2xl`): it is a
  checkout, and nothing sits beside the amount.
- **Long forms** (the campaign form): one `padded` `SectionCard` per part,
  12px apart, at `max-w-3xl`. Boxes inside a card (a deliverable row, a
  checkbox row, a summary) are `bg-canvas ring-1 ring-hairline` wells, never
  a second `panel`.
- **Wallet pages** (`/wallet`, `/business/wallet`): the balance is the
  page's one `emphasis` `StatCard`, then `SectionCard`s 12px apart (a
  creator's "How it adds up" statement, Bank account, Ask for a payout, Your
  payouts), then History as a `LedgerTable`.
- **Long forms** also covers the live-campaign edit form ("Wording", then
  "Places and dates").
- **Settings-style pages** (`/account`, `/account/standing`, `/profile`):
  one `SectionCard` per part, stacked (`padded` for forms, unpadded for
  lists such as strikes).
- **Conversation** (`/inbox/[id]`): one `panel` card at `max-w-3xl`: the
  messages, then the composer on a `bg-canvas` footer strip under a
  hairline. Your messages are ink bubbles on the right; theirs are
  `bg-surface-soft` on the left (not a `panel`: no card inside a card).
  Bubbles are at most 85% wide on a phone, 70% from `sm`.
- **Admin pages.** One page per job, each in the sidebar. Review:
  `/admin` (overview: one `StatCard` per queue, each a link; nothing is
  decided there), `/admin/standing`, `/admin/campaigns`,
  `/admin/verification`, `/admin/reports` (creators and campaigns as
  `FilterTabs`), `/admin/hidden`. Money: `/admin/money` (the reconciliation
  callout and four `StatCard` links), `/admin/money/escrow`,
  `/admin/money/payouts` (waiting and decided as `FilterTabs`),
  `/admin/money/ledger`, `/admin/money/reconciliation`. A queue page is a
  `PageHeader` and one `QueueCard` per list; items are rows with no frame of
  their own; an empty queue is one muted line.
- **Lists are paged.** Every list ends in a `Pagination`: card grids
  (campaigns 24, creators), tables (a business's campaigns 10, wallet
  history 15, the admin ledger 50, reconciliation checks 15), row lists
  (inbox 20, applicants 10, a creator's payouts 5, admin queues 10). A page
  with two lists gives the second its own search param. The boards are not
  paged: a column is a stage, and "Completed" and "Closed" are already
  capped or folded away.
- **One main action.** The top bar already carries a role's main action
  ("New campaign", "Find campaigns"), so a list page does not repeat it in
  its page header; it appears in the page only inside an empty state.
- **Directory pages** (rebuilt 2026-11-23 as "the index"): the public
  page uses the marketing layout; the business portal has the same directory
  at `/business/creators` under its `PageHeader`. Public: no aurora; a
  left-aligned `text-display-xl` h1 and one lead line, then search as the
  page's main action (one 56px field and an ink button; businesses can type
  an @handle), then every niche as an index in Bricolage (one swipeable line
  below 1024px, wrapping words from 1024px; the current one ink with a violet
  underline, the rest `muted`). One GET form holds search, filters (a
  `FilterSheet`) and Sort (newest, most followers, verified first), so every
  view is a URL; the count sits left of Filters and Sort, filters that are on
  show as chips with "Clear all". Results: `CreatorCard`s in an equal-width
  grid (1/2/3/4 columns), never sized by rank (CLAUDE.md §10); a pager only
  with more than one page. Empty and no-match states are `EmptyState`s.
  Signed-out visitors get one `aurora-warm` prompt explaining what
  businesses see.
- **Creator portfolio** (`/creators/[slug]`, and the business portal's
  `/business/creators/[slug]`; built 2026-11-23): the creator's own space.
  `CoverImage` band (16:9 on phones, 5:2 from 640px, 3:1 from 1024px), the
  square photo (112/144px, `rounded-panel`, a canvas ring) overlapping its
  bottom edge; beside it from 1024px, starting below the band, the h1 and
  place, and on the right Share plus the viewer's next step (visitors: "Work
  with Tolu" to business sign-up; businesses: Message; the creator: Edit your
  page). One `enter` entrance on that block. Below, two columns from 1024px
  (`minmax(0,1fr)` and 20–22rem): niches, the bio at `text-xl` (60ch), Work
  (`PortfolioGallery`, left out when empty), Platforms (`PlatformDetails`);
  the sticky facts column holds `TrackRecord`, the rate for businesses, and
  one card for the viewer (visitors: what a business account shows;
  businesses: hiring note and Block). The report form ends the page. A page
  with nothing optional filled in still has the name band, niches and
  platforms. Its share image is `opengraph-image.tsx` beside the page.
- **Applications** (Stage 5): a creator's campaign page ends with the apply
  form (price and note) or, once applied, a panel with the status, a
  `<details>` to change price or note, and Withdraw. `/applications` lists
  them as `panel` rows with a status pill. The business's applicants page
  (`/business/campaigns/[id]/applications`) has pill tabs (To decide,
  Hired, Passed or withdrawn) over one `panel` card per creator: profile
  facts, "Asks ₦X · your price ₦Y", the note, then actions in one row
  (Hire, Shortlist, Message, Block; "Pass on this creator" in a
  `<details>`). Hire opens a native `<dialog>` showing price, fee and total
  before confirming. The pay page is a receipt `panel`, then an `attention`
  "Pay within 48 hours" callout and the non-refundable fee callout, then the
  pay button and "Cancel this hire" in a `<details>`.
- **Inbox** (`/inbox`, `/inbox/[id]`): the list is one `panel` of threads
  with an unread pill; the Inbox nav item shows the unread count. A thread
  is bubbles (own messages ink on the right, theirs white `panel` on the
  left, time under each), then the composer: a textarea, a one-line reminder
  to keep contact details out, and Send. A held-back message shows as a
  danger `Callout` above the composer with the sender's own text; when new
  activity is paused or blocked, a `Callout` replaces the composer.
- **Account standing** (`/account/standing`): one `Callout` for the state
  (success, attention, or danger for paused and suspended), the strikes as
  a `panel` list (the held-back text in a quote, struck through once
  removed), then the appeal form or the open appeal and past answers. When
  someone is paused or suspended, the portal layout shows a banner above
  every page linking here.
- **Notifications bell** (top bar, businesses and creators): a ghost icon button with a small `brand-coral` count (9+ past nine) and an aria-label carrying the count. It opens a `Popover`, up to 24rem wide: "Notifications" and "Mark all as read", then the latest 20 as full-width rows: a violet dot and bold title when unread, an optional muted second line (a note or message preview, two lines at most) and the time. Clicking a row marks it read and goes to its page.
- **Repeated forms on one page** (a decision per card, an admin action per
  row) pass their own field `id` (for example `` `note-${applicationId}` ``):
  ids default to the field name, and duplicates break label links.
- **Forms:** one column, labels always visible (no placeholder-only fields),
  a full-width primary button, errors under the field they belong to, the
  overall result in `FormMessage` (a toast, errors also inline), and a `Notice` when the form is finished.
- **Forms that hold their own state** (inputs with `value`/`checked` from
  `useState`, such as the campaign form's deliverable lines or the niche
  pills) submit from `onSubmit` with `startTransition(() => formAction(data))`
  instead of only `action={formAction}`. React resets a form after its action
  runs, and controlled inputs would then show their first values while state
  holds the new ones, so the next save sends stale data. Plain uncontrolled
  forms can keep `action={formAction}`.

- **Creator Hub** (`pitchype.me/<handle>`, `src/components/hub/hub-page.tsx`;
  designs `docs/superpowers/specs/2026-12-02-creator-hub-design.md` §7 and
  `2026-12-03-hub-redesign-design.md`): a creator's own page, so it is the one
  place the look is theirs to choose, and only within presets. A centred
  column up to 30rem on the theme's background (full width on phones):
  Restyled 2026-12-05 (`2026-12-05-hub-bold-restyle-design.md`) so the page
  is worth sharing.
  - **Hero:** the column's top is one tall picture, exactly 4:5 at every
    width (since 2026-12-05, `2026-12-05-hub-background-and-crop-design.md`,
    so a creator's crop shows edge to edge): the creator's **Hub background**
    (a 4:5 picture of its own, added under My page → Look), else the
    marketplace profile's cover, else the profile photo, else (no picture) a
    soft glow of the accent. It has no hard bottom edge: a
    mask dissolves it, solid down to 18rem above its foot and gone 7rem above
    it, so the page shows through. The name (`text-display-md`), `@handle`,
    bio and social icons start in that last 7rem, where no picture is left,
    **in the theme's own ink on the page background**, so the theme's tested
    contrast holds whatever the picture. Unless the photo is the hero picture
    a 64px round photo with a ring in the page colour sits above the name;
    otherwise it isn't repeated.
  - **Social icons:** a centred, wrapping row of 44px round tiles under the
    bio, each the brand's mark in its own colours (`BrandMark`,
    `src/components/hub/brand-logos.tsx`; marks and colours in
    `brand-marks.ts`, Simple Icons, CC0). **The brand colours are the one
    documented exception to "no new hex in components"**: they live only in
    `brand-marks.ts`. Every tile has a hairline ring so dark tiles show on
    Midnight; "website" is an accent tile with a globe. Each tile's link is
    named by the platform (`aria-label`).
  - **Section labels:** each section (Links, Rate card, Work with me,
    Supporters) opens with a small uppercase label in `--hub-muted`, so the
    page reads in parts.
  - **Links:** a link with a picture (`thumbnailUrl`) is a **picture card**:
    the picture filling a 1.91:1 card (4:3 when featured), the title in white
    on the fade at its foot and an arrow in a dark round chip at the top
    right. Without a picture, the featured link is a big accent card
    (`--hub-accent` / `--hub-accent-text`) with the title and an arrow, and
    other links are 56px rows (`--hub-link-*`): a 28px brand tile or line
    icon at the left, the title left-aligned, a small arrow at the right.
    Pictures are decorative (`alt=""`): the title names the link. Cards use
    `--hub-card-radius` (the theme's radius capped at 1.5rem, so Aurora's
    pills don't turn big cards into ovals); "Work with me" and supporters
    (with a small accent heart) are cards; "Made with Pitchype" is an outline
    pill at the foot.
  - **Wide screens (public page, from 1024px):** the column becomes a framed
    card (`rounded-[2rem]`, `shadow-pop`, the theme's background) 40px from
    the top, over a backdrop of the hero picture blurred (`blur-3xl`, 55%,
    fixed; the same file the hero loads) or, with no picture, a soft accent
    glow. A white QR card ("View on your phone", `hub-qr.tsx`) is fixed at
    the left, vertically centred: the page's plain address as dark modules on
    white whatever the theme, drawn on the server (`qr-path.ts`,
    `qrcode-generator`). Hidden on narrower screens, in print and in the
    editor's preview, which also has no backdrop.
  - **Motion:** under `motion-safe` only, the hero and then each section
    enter (`enter`, 60ms apart). The editor's preview doesn't animate.
  - **Hype:** while on, a 48px accent pill ("Hype", a heart) fixed at the
    bottom-right (safe-area aware), above the page; it opens the checkout in
    a native `<dialog>` (`hype-launcher.tsx`): a bottom sheet with a rounded
    top on phones (up to 90dvh, scrolls inside), a centred card up to 26rem
    from `sm`, a dim ink backdrop, an 8px slide-up under `motion-safe` only.
    Esc, the close button and a backdrop click close it. The page keeps
    `pb-28` so the pill never covers the end of it.
  - **Four themes** (`hub_theme`): Porcelain (the site's canvas, white cards),
    Aurora (pastel gradient, frosted pill-shaped cards), Midnight (ink page,
    raised dark cards), Bold (an orange page with ink link blocks and
    square-ish corners). Each is a `.hub-theme-<name>` class in `globals.css`
    setting `--hub-bg`, `--hub-ink`, `--hub-muted`, `--hub-card`,
    `--hub-hairline`, `--hub-link-*`, `--hub-radius` and `--hub-card-radius`; components read only
    those (and the brand tiles above).
  - **Eight accents** (`hub_accent`: violet, coral, lime, ocean, rose, amber,
    forest and ink, shown as "Mono"): the button colour and its text, set as
    `--hub-accent` and `--hub-accent-text` from `HUB_THEMES` in
    `src/lib/hub.ts`, a shade per theme (deep on the light themes, bright on
    Midnight, very dark on Bold). `src/lib/hub.test.ts` holds every pair to
    4.5:1 for button text, 3:1 against the page, and theme text to 7:1 (muted
    4.5:1). No font choice, and no Hub-only cover: the cover is the
    profile's. Fonts stay Bricolage Grotesque and Inter.
  - **Own colours** (since 2026-12-04, the one place a user picks colours
    freely): background, text, buttons and button text, over the theme,
    which still sets the shape. `hubColourVariables()` sets the `--hub-*`
    variables on the page's root: links and the featured card fill with the
    button colour, cards and lines are the text colour mixed 7% and 20% into
    the background (`color-mix`), and secondary text is the text colour
    itself so it stays as readable as the rest. Text and button text must
    reach 4.5:1 against what they sit on; the editor says so as they pick and
    offers white or black (`readableTextOn()`, which with pure black always
    reaches 4.58:1). The editor's picker is a native `<input type="color">`
    beside a hex box.
  - **Rate card** (`rate-card-list.tsx`, one component for the Hub and the
    public profile, `tone="hub"` or `"site"`): a list of rows, one per active
    line: the platform mark (`BrandMark` on the Hub, `PlatformIcon` on the
    profile), the line ("Instagram reel") in semibold, then the turnaround and
    the optional note in muted text, and at the right the price (tabular
    figures) over a small Request button. On the Hub a row reads only the
    `--hub-*` tokens (`--hub-card`, `--hub-hairline`, `--hub-card-radius`, the
    accent for the button); on the profile it is a `panel` with a normal
    button. The line a visitor arrived on (`?line=`) gets a violet ring. In
    the editor's preview (`mode="preview"`) the button is an inert picture.
  - **Request panel** (`request-panel.tsx`, `request-form.tsx`, on
    `/creators/<handle>` under the card, id `request`): a `panel` card titled
    "Request from <first name>". Signed out it shows the picked line and the
    sign-up and sign-in links; for a creator or admin one line of muted text;
    for a business a form: radio rows for the lines, a quantity select (1–5),
    a brief textarea with a live `n/2000` count, and a quiet total (price ×
    quantity, our 5% fee, the total if accepted). Refusals appear as words
    under the field or above the button (and as a toast, like every form).
  - **Claim page** (`pitchype.me/`, `src/app/hub/page.tsx`): the aurora
    theme in two halves. Left: the wordmark and "Log in", the heading
    (`text-display-lg`; the left half is centred on phones), one paragraph and the handle box with "Claim it"
    beside it (`HandleField`'s `action`; under it on phones). Right
    (`showcase.tsx`): two lanes of sample Hub cards drawn in HTML/CSS with
    fictional data (a page, a week's views, posts, the rate card, a Hype, top
    links, supporters, a brand's request) and one `role="img"` label for the
    lot. From `md` they're columns, the left drifting down and the right up,
    faded top and bottom; on phones they're two rows under the form moving
    opposite ways. 55s a loop, paused on hover; still with reduced motion.
  - **Fixed:** the layout, the header, sizes and motion (hover lifts 1px under
    `motion-safe`). The editor's preview renders the same component with
    `mode="preview"`, where nothing navigates or submits and the Hype pill is
    an inert picture stuck to the bottom of the preview frame.

## Inspiration, not copying

The 2026-11-16 portal rebuild borrows structure from HeroUI Pro's dashboard
templates (grouped sidebar, stat cards, titled cards, a "needs you" list,
compact desktop density). HeroUI Pro is paid, licensed software: we use none
of its code or components, and the portal stays on Tailwind, shadcn/ui and
our tokens. Colours, type, radii and shadows are unchanged.

The 2026-11-10 redesign borrows structure and feel from Passionfroot (the
framed, split onboarding with a gradient panel and a "why we ask" card; soft
aurora gradients) and Clay (the sidebar app shell, quick-action cards with
3D-style icons, the auth split screen). Nothing else is taken: no names,
logos, copy, illustrations, icons or typefaces. Earlier notes on Clay's
marketing site are in `docs/design-inspiration-clay.md`; its cream palette no
longer applies.
