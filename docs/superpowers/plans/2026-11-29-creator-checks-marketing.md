# Creator Checks on the Marketing Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sell "know who you’re hiring" (verified handles, views against followers, ratings from businesses, track record) on the landing page and the For businesses page.

**Architecture:** Copy and static illustrations only. One landing-page feature card changes; the For businesses page gains a Why row, a section and an FAQ item. No data access, no new components beyond a local section function.

**Tech Stack:** Next.js App Router server components, Tailwind v4 tokens, Lucide icons, Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-11-29-creator-checks-marketing-design.md`

## Global Constraints

- Ships on branch `hire-ratings` (PR #44) so it can't go live before the audience check and ratings.
- Never "vetted", "every creator checked", "fake", "bought", ID checks or real-looking statistics.
- Keep the qualifiers:
  - views are checked on verified accounts our team has looked at
  - not every account has been checked yet
  - an average shows from 3 business ratings
  - visible to signed-in businesses
- Fictional sample data with a screen-reader label (`ProductFragment label`), no visible "Sample" tag.
- Tokens only, curly apostrophe ’, check 390px; Lucide icons.

## Review Focus

- 390px: the landing card's illustration fits its one-column slot, with no sideways scroll.
- The landing grid's bento layout (2+1, 1+2, 2+1) is unchanged; the card keeps its `card` classes.
- Screen readers get one label per illustration (`ProductFragment label`), and the decorative stars are `aria-hidden`.

---

### Task 1: Landing card and For businesses copy

**Files:**
- Modify: `src/components/landing/features.tsx` (the "Find the right creators" entry of `FEATURES`)
- Modify: `src/app/(marketing)/for-business/sections.tsx` (`WHY_ROWS`, new `ChecksSection`, `BUSINESS_FAQ`)
- Modify: `src/app/(marketing)/for-business/page.tsx` (render `<ChecksSection />` right after `<HiringSection />`)
- Test: `e2e/audience-pages.spec.ts`

**Interfaces:**
- Produces: `export function ChecksSection(): JSX.Element` in `for-business/sections.tsx`, with section `id="checks"` and `aria-labelledby="checks-title"`.

- [ ] **Step 1: Write the failing e2e test** in `e2e/audience-pages.spec.ts`

```ts
test("/for-business explains how to check a creator", async ({ page }) => {
  await page.goto("/for-business");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { level: 2, name: "Know who you’re hiring" }),
  ).toBeVisible();
  for (const name of ["Verified handles", "Views against followers", "Ratings from businesses", "Track record"]) {
    await expect(main.getByRole("heading", { level: 3, name })).toBeVisible();
  }
  await expect(main.getByText("How do I know a creator is real?")).toBeVisible();
});

test("the landing page features creator checks", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Know who you’re hiring" }),
  ).toBeVisible();
});
```

- [ ] **Step 2: Run it to see it fail** — `npx playwright test e2e/audience-pages.spec.ts -g "creator"` → FAIL (heading not found). If Playwright can't run here, say so and rely on the browser check in Step 5.

- [ ] **Step 3: Write the copy** — exact wording from the spec's "What changes" items 1–4.
  - The landing card keeps `card: "[--glow:var(--color-brand-mint)]"`.
  - Its illustration is one row: an `Avatar` plus the name, a "Verified TikTok" `Chip`, "18k followers · views fit the audience", five Lucide `Star` icons (filled, `aria-hidden`), "4.8 from 6 businesses" and "12 paid jobs".
  - `ChecksSection` uses the page's existing `Card`-style list (`rounded-panel panel`, `ClayTile` icon, `h3`).
  - It's icons only, with no fragments: `BadgeCheck`/mint, `Eye`/sky, `Star`/sun, `BriefcaseBusiness`/lilac (any existing tones). Grid `sm:grid-cols-2`.
  - Update the comment at the top of `sections.tsx` only if it becomes untrue (it says the page describes what is built today; still true once this ships with #42/#44).

- [ ] **Step 4: Run checks** — `npm run typecheck`, `npm run lint`, `npm test` (813 pass), and the e2e test from Step 1 → PASS.

- [ ] **Step 5: Browser check** of `/` and `/for-business` at 390px and 1280px (no sideways scroll; the landing grid layout is unchanged).

- [ ] **Step 6: Commit** — `Show businesses how to check a creator before hiring`
