# Simpler Landing Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cut the home page to a ~250-word front door that explains Pitchype in 10 seconds to both sides, and move the detail to `/pricing` and `/how-escrow-works`.

**Architecture:** Server Components only. The hero is rebuilt around the approved headline and a three-card money picture built from `ProductFragment`; existing sections are reused or deleted; one new static page (`/pricing`) reuses the `Pricing` receipts.

**Tech Stack:** Next.js App Router, Tailwind v4 tokens, `node --test` for `src/lib`.

**Spec:** `docs/superpowers/specs/2026-11-29-simpler-landing-page-design.md`

## Global Constraints

- Headline exactly: "Brand deals that pay. Every time." (second sentence in `text-gradient`).
- Subhead exactly: "Businesses hire creators on Pitchype. We hold the payment until the work is done, so creators get paid and businesses get the work."
- Hero buttons: "Hire creators" → `/signup?role=business` (primary), "Get paid for content" → `/signup?role=influencer` (secondary).
- Amounts only from `feeExample(EXAMPLE_PRICE_KOBO)` + `formatNaira`; rates only from `formatRate(...)`.
- Tokens/components from `docs/DESIGN_SYSTEM.md`; no new hex; motion only via existing `enter` + `motion-safe`.
- Sample illustrations labelled for screen readers; no visible "Sample" tag.
- Must read at 390px: headline, subhead and both buttons on the first screen.

## Review Focus

- A stale `/#why`, `/#how-it-works` or `/#pricing` link anywhere in `src` → must be none (grep in Task 4).
- FAQPage JSON-LD out of step with the visible FAQ → both read `HOME_FAQ` (unchanged wiring; covered by `llms.test.ts`).
- Fee rates that differ between sides → the fee line must name both (Task 2 renders from both constants).
- Money picture on a 390px phone overflowing horizontally → stacked below 640px (Task 1 visual check).
- `/pricing` missing from sitemap or llms.txt → Task 3 test.

---

### Task 1: Rebuild the hero with the money picture

**Files:**
- Modify: `src/components/landing/hero.tsx`
- Create: `src/components/landing/money-picture.tsx`

**Interfaces:**
- Produces: `MoneyPicture(): JSX.Element` (no props), `Hero()` unchanged name.

- [ ] Hero: drop `HeroIcons`, `HeroOrbit`, `HeroSearch` from it; keep the `-mt-14` pull-up and `enter` delays; add subhead and the two buttons (`buttonVariants`), then `<MoneyPicture />`.
- [ ] `MoneyPicture`: one wrapper `role="img"` with `aria-label` "Sample: a business pays ₦52,500, ₦50,000 is held, the creator posts the work, and ₦47,500 reaches their wallet" (amounts computed), three visual cards (inner content `aria-hidden`) — Lock/mint "Business pays {businessPays}" + "{price} held"; Smartphone "Creator posts the work"; Check/green "Approved" + "+{creatorGets} to wallet". Row with `ArrowRight` from `sm`, column with `ArrowDown` below.
- [ ] `npm run typecheck && npm run lint` → clean.

### Task 2: Assemble the new home page

**Files:**
- Modify: `src/app/(marketing)/page.tsx`, `src/components/landing/audience-split.tsx`, `src/components/landing/get-started.tsx`, `src/lib/faq.ts`
- Create: `src/components/landing/find-creators.tsx`, `src/components/landing/fee-line.tsx`
- Delete: `src/components/landing/creators-band.tsx`, `src/components/landing/features.tsx` (moved, Task 3), `HowItWorks` + `WhyPitchype` exports and the `Pricing` section export's use on home

**Interfaces:**
- Produces: `FindCreators()` (section `id="find-creators"`, heading "Find creators by niche, place and platform", renders `<HeroOrbit><HeroSearch /></HeroOrbit>`); `FeeLine()` (section `id="pricing"` so old `/#pricing` links still land near fees, link to `/pricing`).

- [ ] Page order: `Hero`, `FindCreators`, `AudienceSplit`, `FeeLine`, `Faq`, `GetStarted`, JSON-LD.
- [ ] `HOME_FAQ` → the four: What is Pitchype?, How does escrow work?, What does it cost?, Do I need a lot of followers to join? (answers unchanged).
- [ ] `AudienceSplit` intro and leads cut to one short line each; `GetStarted` paragraph to one line.
- [ ] `WhyPitchype` removed from `why-pitchype.tsx` (keep `ComparisonTable`, `ComparisonRow`); `HowItWorks` removed from `how-it-works.tsx` (keep `StepList`, steps).
- [ ] `npm test` → `llms.test.ts` passes (it reads `HOME_FAQ`).

### Task 3: `/pricing` page, features on `/how-escrow-works`, sitemap, llms.txt

**Files:**
- Create: `src/app/(marketing)/pricing/page.tsx`
- Modify: `src/components/landing/pricing.tsx` (export a `PricingReceipts()` body without its own `h2` wrapper, or reuse `Pricing` as-is), `src/app/(marketing)/how-escrow-works/page.tsx`, `src/app/sitemap.ts`, `src/lib/llms.ts`, `src/lib/llms.test.ts`
- Move: `features.tsx` stays a component, now rendered on `/how-escrow-works` after its steps.

- [ ] Test first: add `"/pricing"` to the paths in `llms.test.ts` "lists the public pages"; run `npm test` → FAIL.
- [ ] Add `{ label: "Pricing", path: "/pricing", about: "Fees for businesses and creators, with a worked example." }` to `PAGES`; reword Home `about` to "What Pitchype is and how the payment is held until the work is done."; run → PASS.
- [ ] `/pricing`: `AudienceHero` (eyebrow "Pricing", title "Simple, honest fees", lead "Free to join, no monthly fees. A small fee on each side, only on jobs that are paid.", CTA "Create an account" → `/signup`), the receipts + `FEE_NOTES`, `Faq` with cost questions from the audience FAQs, `AudienceCta`. Metadata canonical `/pricing`.
- [ ] Sitemap: add `/pricing` (monthly, 0.6).

### Task 4: Header, footer, docs; verify

**Files:**
- Modify: `site-header.tsx`, `site-footer.tsx`, `docs/DESIGN_SYSTEM.md`

- [ ] Header links: For creators, For businesses, How it works (`/how-escrow-works`), Pricing (`/pricing`).
- [ ] Footer: remove "Why Pitchype"; "How it works" → `/how-escrow-works` (drop the duplicate entry); Pricing → `/pricing`; FAQ `/#faq`.
- [ ] `grep -rnE '/#(why|how-it-works|pricing)' src` → no results.
- [ ] Rewrite the landing paragraph in DESIGN_SYSTEM "Page patterns"; add `/pricing`.
- [ ] `npm run lint && npm run typecheck && npm test` → clean; check `/`, `/pricing`, `/how-escrow-works` at 390px and desktop in headless Chrome.
- [ ] Commit.
