# Creator Hub Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the public Creator Hub with a cover/gradient header, brand-coloured social logos, roomier links with a featured card, and a floating bottom-right Hype button that opens the checkout in a modal.

**Architecture:** `hub_page()` also returns the profile cover; `HubPageData` gains `coverUrl`. `hub-page.tsx` stays the one component for the public page and the editor preview; brand marks are pure data in `brand-marks.ts` rendered by `brand-logos.tsx`; a small client `HypeLauncher` wraps a native `<dialog>` around the unchanged `HypeCheckout`.

**Tech Stack:** Next.js 16 App Router (cached hub pages), Supabase Postgres + pgTAP, Tailwind v4 with the `--hub-*` theme variables, Node test runner.

**Spec:** `docs/superpowers/specs/2026-12-03-hub-redesign-design.md`

## Global Constraints

- No new dependencies. Brand SVG paths are copied in as static strings (Simple Icons, CC0).
- Tokens only; the brand tile colours are the one hex exception and live only in `src/components/hub/brand-marks.ts`.
- Text colours stay theme ink/muted or accent/accent-text: no text over the cover or the gradient. `src/lib/hub.test.ts` must pass unchanged.
- Motion is CSS only, under `motion-safe`, transform/opacity only; the page is complete with motion off.
- Mobile first: check 390px. One image (the cover) above the fold; no JavaScript except `HypeLauncher`.
- `mode="preview"` is inert: no links, no buttons that do anything, no dialog.
- No change to Hype money, `HypeCheckout`, `startHypeAction`, amounts, copy of fees or the thank-you page.
- `hub_sections` may still contain `hype`; nothing migrates stored arrays and `checkSections` keeps accepting it.
- Never use the user's DB (`supabase_db_pitchype`) for tests: pgTAP runs on the throwaway `pgcheck` instance (`$S/pgcheck sync|start|test|stop`, `S=/private/tmp/claude-502/-Users-bigmike-Documents-pitchype/2b39c433-3a22-42c6-b588-8cc24dc4dd34/scratchpad`), stopped right after.
- Unit tests: `PATH=/opt/homebrew/bin:$PATH npm test`. Lint: `npx eslint --ignore-pattern '.claude/**' .`. Types: `npx tsc --noEmit -p .`. Prettier on changed files.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. No cover **and** no photo: the gradient band with the initials circle must look intentional, not broken (Task 3 browser check).
2. Long content at 390px: a 40-character name, a 160-character bio, 10 social tiles wrapping, 20 links, a long featured title: nothing overflows horizontally (Task 3 browser check).
3. A checkout error (e.g. an amount below ₦500) keeps the Hype dialog open with the error visible; it must not close or reset to the button (Task 4 browser check).
4. Midnight theme with X/TikTok/Threads tiles (black on near-black) and Bold theme link rows: tiles stay visible via the hairline ring; featured card readable (Task 3 browser check).
5. Changing or removing a cover updates the public page without waiting for the cache to expire (Task 1, `refreshHubOf` in both cover actions; browser-checked in Task 6).

---

### Task 1: The cover reaches the Hub

**Files:**
- Create: `supabase/migrations/20261207101700_hub_page_cover.sql`
- Modify: `supabase/tests/creator_hub.test.sql` (plan count 42 → 45)
- Modify: `src/components/hub/types.ts`, `src/lib/db/hub.ts` (`HubPageRow`, `toHubPageData`, `MyHub`, `getMyHub` select), `src/app/(portal)/(influencer)/my-page/editor.tsx` (preview's `coverUrl`), `src/app/(portal)/(influencer)/profile/actions.ts` (cover save ~L295 and `removeCoverAction` ~L310), optionally `src/app/(portal)/(admin)/admin/actions.ts` after `clearCover` (~L150) if `refreshHubOf(creatorId)` is one line there.

**Interfaces:**
- Produces: `hub_page(h)` JSON gains `cover: { mediaKey: string, coverVersion: number | null }`. `HubPageData.coverUrl: string | null`. `MyHub.coverUrl: string | null`.

- [ ] **Step 1: Write the failing pgTAP tests** in `creator_hub.test.sql`, after the existing `hub_page` assertions; bump `plan(42)` to `plan(45)`:

```sql
select ok(public.hub_page('bayo-cooks') ? 'cover', 'the page has a cover field');
update public.influencer_profiles set cover_version = 3 where slug = 'bayo-cooks';
select is((public.hub_page('bayo-cooks') -> 'cover' ->> 'coverVersion')::int, 3,
          'the page carries the cover version');
select is(public.hub_page('bayo-cooks') -> 'cover' ->> 'mediaKey',
          (select media_key::text from public.influencer_profiles where slug = 'bayo-cooks'),
          'and the media key it lives under');
```

(Bayo has no cover in the seed, so before the update `coverVersion` is null; the first test is the one that proves the field exists.)

- [ ] **Step 2: Run to see them fail**

Run: `$S/pgcheck sync && $S/pgcheck start && $S/pgcheck test 2>&1 | tail -30`
Expected: `creator_hub.test.sql` fails tests 43–45 (no `cover` key); everything else as before (`clicks.test.sql` 36 is a known date-dependent failure on main).

- [ ] **Step 3: Write the migration.** `create or replace function public.hub_page(h text)` with the body of `20261207100200_creator_hub.sql` lines 173–219 unchanged plus one key after `'photo'`:
`'cover', jsonb_build_object('mediaKey', p.media_key, 'coverVersion', p.cover_version),`
Re-state the same `revoke`/`grant` lines for `hub_page(text)` (anon, authenticated, service_role). Header comment: why (the redesign's header shows the marketplace cover).

- [ ] **Step 4: Run to see them pass**

Run: `$S/pgcheck sync && $S/pgcheck reset && $S/pgcheck test 2>&1 | tail -30; $S/pgcheck stop`
Expected: `creator_hub.test.sql` 45/45; no new failures elsewhere.

- [ ] **Step 5: Thread `coverUrl` through the app.** `HubPageRow.cover: { mediaKey: string; coverVersion: number | null }`; `toHubPageData` sets `coverUrl: coverUrl(row.cover.mediaKey, row.cover.coverVersion)` (from `@/lib/storage`). `getMyHub` adds `cover_version` to its profile select and returns `coverUrl`. The editor's `preview` gets `coverUrl: hub.coverUrl`. In `profile/actions.ts` call `await refreshHubOf(user.id)` after `setCoverVersion` in the cover save (inside the `try`, after the old-cover delete) and in `removeCoverAction` after `setCoverVersion(user.id, null)`.

- [ ] **Step 6: Verify**

Run: `npx tsc --noEmit -p . && PATH=/opt/homebrew/bin:$PATH npm test 2>&1 | tail -5`
Expected: no type errors; all unit tests pass.

- [ ] **Step 7: Commit** (include the spec, still uncommitted)

```bash
git add docs/superpowers/specs/2026-12-03-hub-redesign-design.md docs/superpowers/plans/2026-12-03-hub-redesign.md supabase/migrations/20261207101700_hub_page_cover.sql supabase/tests/creator_hub.test.sql src/components/hub/types.ts src/lib/db/hub.ts "src/app/(portal)/(influencer)/my-page/editor.tsx" "src/app/(portal)/(influencer)/profile/actions.ts"
git commit -m "Give the Hub the creator's cover and refresh it when the cover changes"
```

---

### Task 2: Brand marks

**Files:**
- Create: `src/components/hub/brand-marks.ts` (pure data, relative `.ts` imports only so the Node test runner can load it)
- Create: `src/components/hub/brand-marks.test.ts`
- Create: `src/components/hub/brand-logos.tsx`

**Interfaces:**
- Consumes: `PLATFORMS` from `src/lib/creator-profile.ts`; `HUB_SOCIAL_PLATFORMS`, `HUB_SOCIAL_LABELS` from `src/lib/hub.ts`.
- Produces:
  - `export type BrandName = "instagram" | "tiktok" | "youtube" | "x" | "facebook" | "threads" | "snapchat" | "linkedin" | "spotify";`
  - `export type BrandMarkData = { label: string; path: string; background: string; glyph: string; darkTile: boolean };` (`background` is a CSS colour or gradient; `darkTile` true for black tiles that need the hairline ring)
  - `export const BRAND_MARKS: Record<BrandName, BrandMarkData>;`
  - `export function isBrandName(name: string): name is BrandName;`
  - `BrandMark({ name, size }: { name: BrandName | "website"; size: "tile" | "small" })` in `brand-logos.tsx`: `tile` = 44px round tile; `small` = 28px round tile for link rows. `"website"` renders an accent tile (`--hub-accent` / `--hub-accent-text`) with Lucide `Globe`. The SVG is `aria-hidden`; the caller provides the accessible name.

- [ ] **Step 1: Write the failing test** `brand-marks.test.ts`:

```ts
test("every marketplace platform and hub social (but the website) has a brand mark", () => {
  for (const name of [...PLATFORMS, ...HUB_SOCIAL_PLATFORMS.filter((p) => p !== "website")]) {
    assert.ok(isBrandName(name), `${name} has no brand mark`);
    const mark = BRAND_MARKS[name];
    assert.ok(mark.label.length > 0);
    assert.match(mark.path, /^M/);
    assert.ok(mark.background.length > 0 && mark.glyph.length > 0);
  }
});
test("labels match the hub's names for the same platforms", () => {
  for (const p of HUB_SOCIAL_PLATFORMS.filter((p) => p !== "website")) {
    assert.equal(BRAND_MARKS[p].label, HUB_SOCIAL_LABELS[p]);
  }
});
test("isBrandName refuses unknown names", () => {
  assert.equal(isBrandName("website"), false);
  assert.equal(isBrandName("myspace"), false);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `PATH=/opt/homebrew/bin:$PATH node --test src/components/hub/brand-marks.test.ts`
Expected: FAIL, module `./brand-marks.ts` not found.

- [ ] **Step 3: Write `brand-marks.ts`.** Paths (24×24 viewBox) and colours from Simple Icons (`https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/<slug>.svg`, CC0). Instagram's background is the gradient `radial-gradient(circle at 30% 107%, #fdf497 0%, #fdf497 5%, #fd5949 45%, #d6249f 60%, #285aeb 90%)`, glyph white. Snapchat: yellow `#fffc00` with a black glyph. TikTok, X, Threads: black `#000000`, white glyph, `darkTile: true`. YouTube `#ff0000`, Facebook `#0866ff`, Spotify `#1ed760` (black glyph), LinkedIn `#0a66c2`. If a mark is missing from Simple Icons (LinkedIn has been removed there), use the brand's own published SVG from its brand guidelines, or as a last resort a bold "in" drawn as a path; say which in a comment. Head comment: these hex values are the documented exception to tokens-only (DESIGN_SYSTEM "Creator Hub").

- [ ] **Step 4: Run to see it pass**

Run: `PATH=/opt/homebrew/bin:$PATH node --test src/components/hub/brand-marks.test.ts`
Expected: 3/3 pass.

- [ ] **Step 5: Write `brand-logos.tsx`** (`BrandMark` per Interfaces; `darkTile` adds `ring-1 ring-(--hub-hairline)`; glyph ~55% of the tile). Then `npx tsc --noEmit -p .` → no errors.

- [ ] **Step 6: Commit**

```bash
git add src/components/hub/brand-marks.ts src/components/hub/brand-marks.test.ts src/components/hub/brand-logos.tsx
git commit -m "Add coloured brand marks for the Hub's socials"
```

---

### Task 3: New header, logo row and links

**Files:**
- Modify: `src/components/hub/hub-page.tsx`
- Modify: `src/app/hub/[handle]/loading.tsx` (skeleton: a full-width band ~18rem with rounded bottom, the round photo overlapping it, then name/handle/bio bars and link rows)
- Modify: `src/app/globals.css` only if a utility is needed for the cover fade (prefer an inline Tailwind arbitrary `mask-image` class)

**Interfaces:**
- Consumes: `HubPageData.coverUrl` (Task 1); `BrandMark`, `isBrandName` (Task 2).

TSX is not reachable by the Node test runner; this task's proof is the type check and the browser check in Step 3. (Ruling for the executor: this is the TDD exception for visual markup; record it in the ledger.)

- [ ] **Step 1: Header.** Replace the current `<header>`: a band `h-72` (18rem) full column width with `rounded-b-[2rem] overflow-hidden`; with `coverUrl` an `<img>` (or `next/image` with `fill`, `priority` in public mode, `sizes="(min-width: 30rem) 30rem, 100vw"`) `object-cover` and a bottom fade `[mask-image:linear-gradient(to_bottom,black_55%,transparent)]`; without it a `div` with `background: linear-gradient(160deg, color-mix(in oklab, var(--hub-accent) 85%, white), var(--hub-accent) 55%, color-mix(in oklab, var(--hub-accent) 40%, var(--hub-bg)))`. The column loses its top padding (`pt-0`) so the band sits at the top; on phones the band is edge to edge (negative `-mx-5` or move the padding inside). `CreatorPhoto` `size-24` with `border-4 border-(--hub-bg)` and `-mt-12` overlapping the band, centred; then name (`text-display-md`), `@handle`, bio, all in theme ink/muted as today. Socials render directly under the bio when `"socials"` is in `sections` (the header owns them now; the `socials` case in the section switch returns null).
- [ ] **Step 2: Socials and links.** `Socials`: `flex flex-wrap justify-center gap-3`, each item a `Target` wrapping `BrandMark size="tile"` (or `"website"`), `aria-label={label}`, rounded-full focus ring. `Links`: rows `min-h-14 gap-3 px-3`, leading `BrandMark size="small"` when `isBrandName(linkIcon(url))`, else the Lucide icon inside a 28px `--hub-hairline` circle; title centred. Featured link: `min-h-28 px-5 py-5 bg-(--hub-accent) text-(--hub-accent-text) text-xl font-semibold`, radius `min(var(--hub-radius),1.75rem)`, `ArrowUpRight` at the right, title left-aligned. Gap between rows 12px. Hover lift 1px under `motion-safe` as now. Footer: "Made with Pitchype" as an outline pill (`border border-(--hub-hairline) rounded-full px-4 h-9 inline-flex items-center`).
- [ ] **Step 3: Verify in a browser.** Typecheck/lint first: `npx tsc --noEmit -p . && npx eslint --ignore-pattern '.claude/**' src/components/hub src/app/hub`. Then, against a throwaway data source (`pgcheck` seeded with a published hub; never the user's DB), run the app on port 3100 and screenshot with `cd $S && node cdp.mjs <steps>` at 390×844 and 1280×900 for: each of the 4 themes × {cover, no cover}; no cover and no photo; a 40-character name + 160-character bio + all 10 socials + 20 links + a long featured title; Midnight with X/TikTok/Threads tiles. Expected: no horizontal scroll (`document.documentElement.scrollWidth <= innerWidth`), every tile visible, featured card readable, loading skeleton shaped like the page. Stop the server and `pgcheck` afterwards.
- [ ] **Step 4: Commit**

```bash
git add src/components/hub/hub-page.tsx src/app/hub/[handle]/loading.tsx src/app/globals.css
git commit -m "Restyle the Hub: cover header, coloured logos, roomier links"
```

---

### Task 4: Floating Hype button and modal

**Files:**
- Create: `src/components/hub/hype-launcher.tsx` (`"use client"`)
- Modify: `src/components/hub/hype-box.tsx` → becomes `HypeButton` (server component choosing launcher vs inert pill); rename the file to `hype-button.tsx` with `git mv`
- Modify: `src/components/hub/hub-page.tsx`, `src/lib/hub.ts`, `src/lib/hub.test.ts`, `src/app/globals.css` (dialog backdrop and sheet animation)

**Interfaces:**
- Produces:
  - `export function flowSections(sections: HubSection[]): HubSection[]` in `src/lib/hub.ts`: the sections drawn in the page flow, in order, without `hype` and without `socials` (both have fixed places now).
  - `HypeLauncher({ displayName, children }: { displayName: string; children: ReactNode })`: the fixed pill button plus a `<dialog>` holding the title, the subtitle and `children` (the checkout).
  - `HypeButton({ displayName, handle, mode })`: public → `<HypeLauncher displayName={displayName}><HypeCheckout handle={handle} /></HypeLauncher>`; preview → an inert pill (`<span>`, `aria-hidden`) in a `sticky bottom-4 flex justify-end` wrapper so it shows at the bottom of the preview frame's scroll area.

- [ ] **Step 1: Write the failing test** in `hub.test.ts`:

```ts
test("flowSections keeps the creator's order without hype and socials", () => {
  assert.deepEqual(
    flowSections(["socials", "hype", "links", "supporters", "work_with_me"]),
    ["links", "supporters", "work_with_me"],
  );
  assert.deepEqual(flowSections(["hype"]), []);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `PATH=/opt/homebrew/bin:$PATH node --test src/lib/hub.test.ts`
Expected: FAIL, `flowSections` is not exported.

- [ ] **Step 3: Implement `flowSections`**; run the same command → all pass.
- [ ] **Step 4: Build the launcher and wire it.** `HypeLauncher`: a `<button type="button">` fixed at `right: max(1rem, env(safe-area-inset-right)); bottom: max(1rem, env(safe-area-inset-bottom))`, `h-12 px-5 rounded-full bg-(--hub-accent) text-(--hub-accent-text) font-semibold shadow-lg`, Lucide `Heart` + "Hype", `aria-haspopup="dialog"`. Click → `dialogRef.current.showModal()`. The `<dialog>` (rendered inside the themed wrapper so it inherits `--hub-*`): `bg-(--hub-card) text-(--hub-ink)`; phones: `fixed inset-x-0 bottom-0 m-0 w-full max-w-none max-h-[90dvh] rounded-t-[1.5rem] overflow-y-auto`; `sm:` centred `max-w-[26rem] rounded-[min(var(--hub-radius),1.75rem)]` (capped like the featured card). Title `h2` "Send {displayName} a Hype" (`aria-labelledby`), subtitle "A tip to say thanks. No account needed.", a close button (Lucide `X`, `aria-label="Close"`) that calls `close()`; a click whose target is the dialog element itself (the backdrop) closes it. `::backdrop` dim ink ~50% in `globals.css`; slide-up `translate-y` 8px + opacity under `@media (prefers-reduced-motion: no-preference)` using `@starting-style`. The dialog's open state is the element's own, so a server-action error re-render keeps it open. In `hub-page.tsx`: render sections from `flowSections(data.sections)`; drop the `hype` case; after the column render `{data.hypeEnabled && <HypeButton … />}`; when `hypeEnabled` the column's bottom padding becomes `pb-28`.
- [ ] **Step 5: Verify.** `npx tsc --noEmit -p . && npx eslint --ignore-pattern '.claude/**' src/components/hub src/lib/hub.ts && PATH=/opt/homebrew/bin:$PATH npm test 2>&1 | tail -5` → clean, all pass. Browser (as Task 3, Step 3) at 390×844 and 1280×900: the pill sits bottom-right above content; click opens the sheet/card, focus moves into it; Esc closes and focus returns to the pill; a backdrop click closes; the close button closes; submitting an amount of 100 shows the form's error **with the dialog still open**; on a 390×600 viewport the sheet scrolls to its submit button; with `prefers-reduced-motion: reduce` it opens without animation; the last link and the footer are not covered by the pill at the bottom of the page; the editor preview shows the inert pill at the bottom of its frame and nothing opens.
- [ ] **Step 6: Commit**

```bash
git add -A src/components/hub src/lib/hub.ts src/lib/hub.test.ts src/app/globals.css
git commit -m "Float the Hype button and open the checkout in a dialog"
```

---

### Task 5: The editor

**Files:**
- Modify: `src/app/(portal)/(influencer)/my-page/editor.tsx`

**Interfaces:**
- Consumes: `MyHub.coverUrl` (Task 1). Stored data unchanged: `hype` on ⇔ `"hype"` in the saved sections ⇔ `hype_enabled`, exactly as today.

- [ ] **Step 1: Hype as a switch.** In the Sections card, the `hype` row keeps its checkbox, is labelled "Hype button (bottom-right of your page)", and has no up/down buttons (render the move buttons only for other rows; keep the row in the `sections` state so saving still writes `hype` into the array and `hypeEnabled` as today). Move it to the end of the list display-wise only if that needs no change to what's saved. Do the same for `socials` ("Social icons (under your bio)"): a switch, no order controls, since its place is fixed now. Update the card's help text: "Turn sections on or off and set the order of the ones in your page. Hype shows as a button fans can tap anywhere on your page; “Work with me” shows while your marketplace profile is published."
- [ ] **Step 2: Cover note.** In the card that explains photo/name/bio come from the profile (find "profile" wording near the top of the form), add: "Your cover picture also comes from your profile." with the existing link to `/profile`.
- [ ] **Step 3: Verify.** Typecheck + lint as before. Browser, signed in as a seeded creator on the throwaway stack: toggling Hype off and on updates the preview's pill; the order arrows are gone for Hype and Social icons and still work for the rest; save, reload, and the toggles and order persist; the public page matches.
- [ ] **Step 4: Commit**

```bash
git add "src/app/(portal)/(influencer)/my-page/editor.tsx"
git commit -m "Show Hype and social icons as switches in the Hub editor"
```

---

### Task 6: Docs and the full check

**Files:**
- Modify: `docs/DESIGN_SYSTEM.md` ("Creator Hub" bullet, ~L526–553), `CLAUDE.md` §5 "Creator Hub and Hype", "The page." bullet, `docs/TODO.md` §18

- [ ] **Step 1: Docs.** DESIGN_SYSTEM: describe the header (cover or accent gradient, round photo overlapping, text below), the brand-mark row and the hex exception in `brand-marks.ts`, link rows and the featured accent card, the floating Hype button and dialog/bottom sheet, preview's inert sticky pill; drop "No … photo background" from the "no free colour picker" sentence and say the cover is the profile's. CLAUDE.md §5: "The page." becomes cover/gradient header, photo, name, handle, bio, coloured social icons, then the creator's sections in their order (links, work_with_me, supporters); Hype is a floating button opening a dialog while it's on. TODO §18: add "Rate card on the Hub (public, fixed default prices, hire from a line): next brainstorm"; "Hub ideas: work gallery from portfolio samples, verified badge".
- [ ] **Step 2: Full check.**

Run: `PATH=/opt/homebrew/bin:$PATH npm test 2>&1 | tail -5; npx tsc --noEmit -p .; npx eslint --ignore-pattern '.claude/**' .; npx prettier --check $(git diff --name-only main... | grep -E '\.(ts|tsx|css|md)$')`
Expected: all unit tests pass; no type or lint errors; Prettier clean. Then `$S/pgcheck sync && $S/pgcheck reset && $S/pgcheck test` → only the known `clicks.test.sql` 36 failure; `$S/pgcheck stop`. Then a production build in the worktree (`rsync -a --delete src/ $S/wt/src/` plus `supabase/`, `docs/` not needed; `$S/appenv.sh npx next build`) → succeeds.
- [ ] **Step 3: Cover refresh check.** On the throwaway stack with the app on 3100: open a published hub, upload a cover on `/profile`, reload the hub page → the new cover shows at once; remove it → the gradient shows at once.
- [ ] **Step 4: Commit**

```bash
git add docs/DESIGN_SYSTEM.md CLAUDE.md docs/TODO.md
git commit -m "Document the Hub redesign"
```
