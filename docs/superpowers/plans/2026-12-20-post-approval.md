# Approval before posting, and UGC that is also posted: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A business can require a hired creator to send a draft for approval before posting; a UGC campaign can require the creator to also post the content on chosen platforms.

**Architecture:** Drafts are their own table (`post_drafts`) handled by `security definer` functions; the hire stays `in_progress`, so no engagement status, review clock or money function changes. A before-insert trigger on `submissions` is the gate. Unanswered drafts auto-approve after 3 days (daily job plus apply-on-read). The UGC posting duty is a column on the existing terms row and is enforced in the submit action, like the delivery rules.

**Tech Stack:** Next.js App Router, Supabase Postgres (migrations, pgTAP in `supabase/tests`), TypeScript, vitest (`npm test`), `scripts/money-race.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-20-post-approval-design.md` (read it first; this plan only records the decisions the spec leaves to the implementer). Branch `post-approval` is cut from `rehire-offers` and must merge after it.

## Execution order

Run the tasks in this order: **2, 8, 1, 3, 4, 5, 6, 7, 9, 10, 11, 12**. Task 8 adds the notification enum values and regenerates the types, so it must come before anything that calls `notify()` with a draft kind or that regenerates types again; Task 2 supplies the notice sentence its email words use. Task numbers stay as written so the ledger and commits can name them.

## Global Constraints

- CLAUDE.md applies in full (§2 simplicity, §2a provider boundaries: DB access only in `src/lib/db/*`, §4 layout, §7 security, §9 workflow).
- **No money function changes:** `start_payment`, `record_card_payment`, `settle_money`, `settle_engagement_internal`, `approve_application`, `start_engagement`, `submit_work`, `accept_submission`, `decide_dispute`, `record_click`. The only existing functions this plan re-creates are `non_delivery_dispute_at()`, `save_ugc_campaign_draft()`, `campaign_card()`, `send_rate_request()`, `accept_rate_request()`, `send_rehire_offer()` and `accept_rehire_offer()`; `campaign_card()` is re-created in Task 6 (it names campaign columns, so it needs `drafts_required`); `get_own_ugc_campaign()` and `apply_to_ugc_campaign()` are re-created only if they turn out to name terms columns instead of returning the whole row. Each re-creation copies the latest definition and changes only the new part; the task's test proves the rest is unchanged.
- Constants: review window **3 days** (`review_by = created_at + interval '3 days'`, stored, never recomputed); at most **4 drafts** per hire; drafts have **1 to 5 links**, https, on `UGC_DELIVERABLE_HOSTS`; caption up to **1,000** characters; change reasons **1 to 5** of **3 to 500** characters; dispute grace **2 days** after the latest draft event; reminder when **2 days or less** remain, worded "1 day left".
- The fourth draft can only be approved. The first three can be sent back.
- Per-click campaigns can never have `drafts_required` (database check, and the form doesn't offer it).
- Notice sentence (exact, one constant in `src/lib/drafts.ts`, used everywhere): "Creators send you a draft first. You have 3 days to answer each draft. If you don't answer, it's approved automatically and the creator can post."
- New notice kinds (all emailed `always`, never to the person who acted): `draft_submitted`, `draft_reminder`, `draft_approved`, `draft_changes_requested`, `draft_auto_approved`. A new emailed kind needs a case in both `describeNotification` and `describeEmail`.
- Lock order in every draft function: the business's `users` row, the engagement, then the draft.
- Migrations are timestamped `20261223100000` and up, each with a header stating its invariants. Never edit an applied migration. Regenerate `src/types/database.ts` after schema changes.
- New pages get a skeleton fallback; check screens at 390px; no new dependencies.

## Review Focus

- A business answers a draft in the same instant the job auto-approves it: exactly one outcome, never two notices.
- A hire withdrawn, cancelled, disputed or settled with a draft pending: no auto-approval, no reminder, no notice, and the draft reads as closed.
- A final submission denied after an approved draft: the creator resubmits without needing a new draft.
- Old data: campaigns and requests from before this change read `drafts_required = false`; UGC agreements frozen before `post_on` existed still read as valid (not "malformed") with `post_on = []`.
- Link look-alikes: a UGC post link on `tiktok.com.evil.example`, a `tiktok.com` link on an Instagram-only campaign, or an `http://` link is refused; an approved draft's file link is not accepted as a live post link.
- The switch cannot be changed once the campaign leaves draft, and a rate-card request's or rehire offer's frozen switch cannot be edited after sending.

---

### Task 1: Schema, switch and gate

**Files:**
- Create: `supabase/migrations/20261223100100_post_drafts.sql`
- Create: `supabase/tests/post_drafts_schema.test.sql`
- Modify: `src/types/database.ts` (regenerated)

**Interfaces:**
- Produces (SQL): `campaigns.drafts_required boolean not null default false`; constraint `campaigns_drafts_fixed_check check (not drafts_required or payment_model = 'fixed')`; table `post_drafts`; function `set_campaign_drafts_required(campaign uuid, required boolean) returns void`; trigger `submissions_require_draft`.
- `post_drafts` columns: `id uuid pk`, `engagement_id uuid not null references engagements on delete restrict`, `round smallint check (round between 1 and 4)`, `links text[] not null check (cardinality(links) between 1 and 5)`, `caption text null check (caption is null or (caption = btrim(caption) and char_length(caption) between 1 and 1000))`, `status text not null default 'pending_review' check in ('pending_review','approved','changes_requested','auto_approved')`, `created_at timestamptz default now()`, `review_by timestamptz not null`, `decided_at timestamptz`, `decided_by uuid references users`, `change_reasons text[]`, `reminded_at timestamptz`. Constraints: unique `(engagement_id, round)`; partial unique index on `(engagement_id)` where `status = 'pending_review'`; `(status = 'pending_review') = (decided_at is null)`; `(status = 'changes_requested') = (change_reasons is not null and cardinality(change_reasons) between 1 and 5)`; `(status = 'auto_approved') = (decided_by is null and decided_at is not null)` only for decided rows, i.e. approved and changes_requested require `decided_by`.
- RLS on, no policies, no grants to `anon`/`authenticated`/`service_role` on the table.
- `set_campaign_drafts_required`: `security definer`, caller must be the business that owns the campaign and the campaign must be `draft` (else P0002 `no draft campaign with that id`); refuses `campaign_type`/`payment_model = 'per_click'` with P0001 `drafts_not_available`; granted to `authenticated`. No column grant for `drafts_required`.
- Trigger `submissions_require_draft` (before insert on `public.submissions`, `security definer`): if the hire's campaign has `drafts_required` and the hire has no draft with status in (`approved`,`auto_approved`) raise P0001 `draft_not_approved`.

- [ ] **Step 1: Write `post_drafts_schema.test.sql` (pgTAP).** Tests: default false on an existing campaign; per-click campaign refuses `set_campaign_drafts_required` (`drafts_not_available`) and the check constraint refuses a direct row; a non-owner and a non-draft campaign get P0002; no role can select/insert/update `post_drafts`; one pending per hire (second pending insert fails as the function owner); a `submissions` insert for a drafts-required hire fails `draft_not_approved` with no draft, with a pending draft, with a `changes_requested` draft, and succeeds with an `approved` and with an `auto_approved` draft; a campaign without the switch is unaffected.
- [ ] **Step 2: Run it** (`supabase test db` on the throwaway stack per the project memory; never `db reset` the main one). Expected: fails (objects missing).
- [ ] **Step 3: Write the migration** with the header (invariants: nothing here writes the ledger or changes an engagement; the gate only refuses). Order inside: column and check, table and indexes and RLS, `set_campaign_drafts_required`, trigger function and trigger, `revoke all ... from public, anon` and grants.
- [ ] **Step 4: Run the new test and the existing `submissions`, `auto_release`, `ugc_shape` tests.** Expected: all pass.
- [ ] **Step 5: Regenerate types, run `npm run lint` and type-check, commit** ("Add post drafts table, the switch and the submission gate").

### Task 2: Pure rules

**Files:**
- Create: `src/lib/drafts.ts`, `src/lib/drafts.test.ts`
- Modify: `src/lib/ugc.ts` (export what is needed to reuse its host check without copying it)

**Interfaces:**
- Produces: constants `DRAFT_REVIEW_DAYS = 3`, `MAX_DRAFTS = 4`, `MAX_DRAFT_LINKS = 5`, `DRAFT_CAPTION_MAX = 1000`, `DRAFT_SILENCE_NOTICE` (the exact sentence); `type DraftStatus = "pending_review" | "approved" | "changes_requested" | "auto_approved"`; `parseDraftForm(raw: { links: string[]; caption: string }): { ok: true; links: string[]; caption: string | null } | { ok: false; errors: { links?: string; caption?: string } }` (blank entries ignored, 1 to 5, https, `UGC_DELIVERABLE_HOSTS`, no duplicates, caption refused if `findContactDetails`); `parseChangeReasons(raw: string): ParseResult<...>` one per line, 1 to 5 of 3 to 500 characters; `draftDeadlineWords(reviewBy: Date, now: Date): string`; `effectiveDraftStatus(draft: { status: DraftStatus; review_by: string }, now: Date): DraftStatus` (a pending draft past `review_by` reads `auto_approved`); `draftRoundsLeft(count: number): number`; `isFinalDraftRound(count: number): boolean`.
- Consumes: `checkLink` and `UGC_DELIVERABLE_HOSTS` from `src/lib/ugc.ts` (export `checkLink` if it isn't).

- [ ] **Step 1: Write failing tests** in `drafts.test.ts`: the notice constant equals the spec sentence; `parseDraftForm` accepts one Drive link, refuses zero links, six links, `http://`, a TikTok link, a look-alike host, duplicates, and a caption with a phone number; reasons accept 1 and 5, refuse 0, 6, a 2-character reason; `effectiveDraftStatus` flips exactly at `review_by`; `isFinalDraftRound(3)` is true.
- [ ] **Step 2: Run** `npx vitest run src/lib/drafts.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** in `src/lib/drafts.ts`, reusing the UGC host check; no new dependency.
- [ ] **Step 4: Run** the new file and `src/lib/ugc.test.ts`. Expected: PASS.
- [ ] **Step 5: Lint, type-check, commit.**

### Task 3: Draft functions

**Files:**
- Create: `supabase/migrations/20261223100200_post_draft_functions.sql`, `supabase/tests/post_drafts_functions.test.sql`

**Interfaces:**
- Produces (all `security definer`, `set search_path = ''`, granted to `authenticated` except the internal helper which has no grants):
  - `submit_post_draft(engagement uuid, links text[], caption text) returns uuid`: the hire's creator only. Refusals (P0001 unless noted): `no_such_engagement` (not their hire), `drafts_not_required`, `engagement_locked` (hire not `in_progress`, or a submission already exists), `draft_pending`, `draft_already_approved` (once an `approved` or `auto_approved` draft exists; a lapsed pending draft auto-approved inside the same call is refused with this and that call's write is rolled back, so the approval is written by the job, the business's answer or `apply_draft_deadline`), `no_drafts_left` (a backstop: unreachable through the functions because a fourth draft always ends approved), `draft_invalid` (links or caption shape), `contact_details`. Sets `review_by = now() + interval '3 days'`. Before checking, applies `auto_approve_post_draft_if_overdue` to any pending draft of the hire. Notifies the business `draft_submitted`. **Notice facts (fixed by Task 8, follow them exactly):** every draft notice carries `engagement_id`, `campaign_id`, `campaign_title` and `name` (the other person's name); `draft_submitted`, `draft_reminder` and `draft_auto_approved` also carry `review_by`; `draft_changes_requested` also carries `reasons` (a JSON array of texts); `draft_approved` carries nothing extra. See the header of `20261223100000_post_draft_notice_kinds.sql`.
  - `approve_post_draft(draft uuid) returns text` and `request_draft_changes(draft uuid, reasons text[]) returns text`: the hire's business only. Both first apply the overdue rule and, if the draft turned `auto_approved`, **return** `'auto_approved'` without raising (so the change is kept). Otherwise return `'approved'` / `'changes_requested'`. `request_draft_changes` raises `approval_only` when the draft is round 4, `reasons_required` for bad reasons. Refuse `no_such_draft` (P0002 shape, same answer for strangers), `engagement_locked` if the hire isn't `in_progress`, `draft_decided` if already decided. Notify the creator (`draft_approved` / `draft_changes_requested` with reasons); never the actor.
  - `auto_approve_post_draft_if_overdue(draft uuid) returns boolean` (internal, no grants): under the locks, marks a pending draft past `review_by` on an `in_progress` hire `auto_approved` (`decided_at = now()`, `decided_by` null) and notifies both people `draft_auto_approved`.
  - `hire_post_drafts(engagement uuid) returns jsonb`: the hire's two people and admins (else `no_such_engagement`); returns `{ required, rounds_used, rounds_left, drafts: [...] }` with each draft's fields and an `effective_status` computed on read (pending past `review_by` reads `auto_approved`; a draft that is still `pending_review` on a hire not `in_progress` reads `closed`; decided drafts keep their status so a business can still see the approved draft after the final submission); does not write.
- Consumes: `notify()` as used in `supabase/migrations/20261221100100_rehire_offer_functions.sql`; `contact_detail_kind()`; the `current_user_id()` helpers.

- [ ] **Step 1: Write the pgTAP test.** Cover: creator submits (row, round 1, `review_by` about 3 days out, business notified once); a stranger and the business get `no_such_engagement`; refused on a campaign without the switch, on a hire not in progress, with a submission present, while one is pending, after four, with a phone number in the caption, with a TikTok link; business approves (status, decider, creator notified, actor not notified); request changes stores reasons and notifies; the fourth draft refuses `approval_only`; deciding twice refuses `draft_decided`; a draft past `review_by` is answered `'auto_approved'` by both approve and request-changes with exactly one `draft_auto_approved` notice per person; a draft on a withdrawn hire is refused and reads `closed`; after approval a `submissions` insert succeeds (via the real `submit_work`), and after a final denial a second submission still succeeds with no new draft; admin and the two people read `hire_post_drafts`, a stranger doesn't.
- [ ] **Step 2: Run, expect failure.**
- [ ] **Step 3: Write the migration** (header lists the invariants above and "no ledger write, no status change").
- [ ] **Step 4: Run the new test plus `submissions`, `disputes`, `auto_release` tests.** Expected: PASS.
- [ ] **Step 5: Regenerate types, lint, commit.**

### Task 4: Silence, the daily job and the dispute date

**Files:**
- Create: `supabase/migrations/20261223100300_post_draft_deadlines.sql`, `supabase/tests/post_drafts_deadlines.test.sql`
- Modify: `src/lib/review-deadlines.ts`, `src/lib/review-deadlines.test.ts`, `src/app/api/cron/review-deadlines/route.ts` (wire the new dependency like `lapseRehireOffers`), `src/lib/db/drafts.ts` (CREATE it here with only `runDraftDeadlines()`; Task 5 adds the rest)

**Interfaces:**
- Produces: `run_draft_deadlines() returns jsonb` (service role only) giving `{ "reminded": n, "auto_approved": n, "failed": n }`: for each pending draft on an `in_progress` hire, in its own subtransaction, call the helper from Task 3 for those past `review_by`, and send `draft_reminder` once (set `reminded_at`) when 2 days or less remain and `review_by` is still ahead. A hire not `in_progress` is skipped entirely.
- `non_delivery_dispute_at(e public.engagements)` re-created: copy the latest definition (`20261125100300_checkpoint_notices.sql`) and change only the result to `greatest(<today's result>, <latest draft event> + interval '2 days')` when the hire has drafts, where the latest draft event is `max(coalesce(decided_at, review_by))`; unchanged when there are none.
- **`apply_draft_deadline(engagement uuid) returns boolean`** (granted to `authenticated`; the hire's creator or business, anyone else `no_such_engagement`): same lock order, calls `auto_approve_post_draft_if_overdue` for the hire's pending draft and returns whether it applied one. This closes a gap found in Task 3's review: the gate trigger counts only stored `approved`/`auto_approved` rows, so without it a draft past `review_by` would read approved on the creator's page while `submit_work` still refused until the daily job ran. Task 5's submit action calls it before `submit_work`. Tests: after `review_by` the creator calls it, the draft is stored `auto_approved`, both people get exactly one `draft_auto_approved` notice, a second call returns false and sends nothing, and a real `submit_work` then succeeds; before `review_by` it returns false and `submit_work` is still refused; a stranger is refused; an ended hire returns false.
- TS: `ReviewDeadlineDeps.runDraftDeadlines: () => Promise<{ reminded: number; autoApproved: number; failed: number }>`; the result type gains `draftDeadlines` (null when the step failed). The step runs right after `lapseRehireOffers`; a failure fails the run like the others.

- [ ] **Step 1: Write failing tests.** pgTAP: a draft 1 hour past `review_by` is auto-approved by the job with notices to both and the job run twice sends nothing more; a draft with 36 hours left gets exactly one reminder across two runs; a draft with 4 days left gets none; a withdrawn hire's pending draft is untouched; `non_delivery_dispute_at()` for a drafts-free hire is byte-for-byte today's value, with a pending draft is not earlier than `review_by + 2 days`, with a draft approved yesterday is not earlier than `decided_at + 2 days`, and never earlier than today's value. Vitest: the new step runs, a throwing step yields null and a 500 without stopping later steps (copy the shape of the rehire step's test).
- [ ] **Step 2: Run, expect failure.**
- [ ] **Step 3: Write the migration and the TS wiring.**
- [ ] **Step 4: Run** the new tests, `checkpoint_notices`, `disputes` pgTAP, and `npx vitest run src/lib/review-deadlines.test.ts`.
- [ ] **Step 5: Lint, type-check, commit.**

### Task 5: Data access and the creator and business actions

**Files:**
- Create: `src/app/(portal)/(influencer)/jobs/[id]/draft-actions.ts`, `src/app/(portal)/(business)/business/engagements/[id]/draft-actions.ts`
- Modify: `src/lib/db/drafts.ts` (created in Task 4: add the functions below), `src/lib/refusals.ts` (words for every new code: `draft_not_approved`, `drafts_not_required`, `draft_pending`, `no_drafts_left`, `draft_invalid`, `approval_only`, `draft_decided`, `no_such_draft`, `drafts_not_available`, `draft_already_approved`), `src/lib/refusals.test.ts`

**Interfaces:**
- Produces in `src/lib/db/drafts.ts` (the only caller of these functions): `submitPostDraft(engagementId: string, links: string[], caption: string | null): Promise<Result<string>>`, `approvePostDraft(draftId: string): Promise<Result<"approved" | "auto_approved">>`, `requestDraftChanges(draftId: string, reasons: string[]): Promise<Result<"changes_requested" | "auto_approved">>`, `getHireDrafts(engagementId: string): Promise<HireDrafts>` (parses `hire_post_drafts` with a tolerant reader: unknown shape returns an error value, never a quiet default), `setDraftsRequired(campaignId: string, required: boolean): Promise<Result<null>>`, `runDraftDeadlines()` (secret-key client, used by the cron route).
- Actions follow the existing pattern of `jobs/[id]/actions.ts` and `engagements/[id]/actions.ts`: authenticate, authorise role, validate with `parseDraftForm` / `parseChangeReasons`, call the db function, revalidate the hire page, rate-limit creator submissions with the same limiter as work submissions. A scanner-flagged link is refused and an unscanned one allowed, exactly as UGC delivery does (`scanSubmittedLinks`). Three rules from earlier reviews: (1) the draft action must call `parseDraftForm` (the database has no host allow-list, by ruling); (2) `db/drafts.ts` also exports `applyDraftDeadline(engagementId: string): Promise<Result<boolean>>` (Task 4's function), and both the influencer and the UGC final-submission actions in `jobs/[id]/actions.ts` call it before `submitWork` whenever the hire's campaign requires drafts; (3) `draft_decided` from an approve or request-changes means someone answered first: re-read and show the current state in plain words, not an error page.

- [ ] **Step 1: Write failing tests** for the refusal words (each new code has plain words) and for any pure parsing the actions need (reuse Task 2 tests; add form-data to `parseDraftForm` input mapping if added).
- [ ] **Step 2: Run, expect failure.** **Step 3: Implement.** **Step 4: Run** `npm test`, lint, type-check. **Step 5: Commit.**

### Task 6: The switch on campaign forms, with the notice while building

**Files:**
- Create: `src/components/drafts/drafts-field.tsx`, `supabase/migrations/20261223100700_campaign_card_drafts.sql`, `supabase/tests/campaign_card_drafts.test.sql`
- Modify: `src/app/(portal)/(business)/business/campaigns/campaign-form.tsx`, `.../ugc-campaign-form.tsx`, `.../actions.ts`, `.../ugc-actions.ts`, the campaign review/submit summary where the business confirms before sending, the creator-facing terms (`src/components/campaign/*` card that lists a campaign's rules, and `src/components/ugc/ugc-terms-card.tsx`), `docs/DESIGN_SYSTEM.md` (the new component)

**Interfaces:**
- Produces: `<DraftsField defaultChecked: boolean, disabled?: boolean />` rendering a labelled checkbox named `draftsRequired` ("Creators send a draft for my approval before they post") and, directly beneath it, **shown whenever it is ticked**, `DRAFT_SILENCE_NOTICE`. It is not rendered for a per-click campaign (the influencer form hides it when payment model is per click and clears it).
- The create/save actions read `draftsRequired` and call `setDraftsRequired` after the save succeeds (draft campaigns only); a refusal is shown beside the field. The send-for-listing summary repeats the notice when the switch is on. Creators see "You send a draft for approval before you post" in the campaign's terms before applying: re-create `campaign_card()` from its latest definition (`20261220100200_ugc_browse.sql`), changing only to add `'drafts_required', k.drafts_required` to what it returns for an authorised viewer; the pgTAP test proves the card carries it and every other key is unchanged.

- [ ] **Step 1: Write failing tests** for the pure parts (form-data to boolean; per-click clears it) and a component test only if the repo already tests components of this kind (it mostly doesn't: check, don't invent a harness).
- [ ] **Step 2: Run, expect failure.** **Step 3: Implement.** **Step 4: Check in a browser** on `localhost` against the throwaway stack at 1280px and 390px: tick shows the notice, untick hides it, save and reopen keeps it, a per-click campaign doesn't offer it, a live campaign can't change it. **Step 5: Lint, type-check, commit.**

### Task 7: The draft screens (creator, business, admin)

**Files:**
- Create: `supabase/migrations/20261223100800_drafts_waiting.sql`, `supabase/tests/drafts_waiting.test.sql`, `src/app/(portal)/(influencer)/jobs/[id]/draft-form.tsx`, `src/components/drafts/draft-card.tsx`, `src/app/(portal)/(business)/business/engagements/[id]/draft-review.tsx`
- Modify: `src/app/(portal)/(influencer)/jobs/[id]/page.tsx`, `src/app/(portal)/(business)/business/engagements/[id]/page.tsx`, the business home "Needs you" list, the admin hire and dispute trail pages (read-only list of drafts), `src/lib/db/drafts.ts` (a count of drafts waiting for the business, for "Needs you")

**Interfaces:**
- Consumes `getHireDrafts`, the Task 5 actions, `effectiveDraftStatus`, `draftDeadlineWords`.
- Field names fixed by Task 5: creator form `engagementId`, repeated `draftLink` inputs, `caption`; business forms `engagementId`, `draftId`, `reasons` (one per line). The creator action echoes typed values back joined under `draftLink`, so the form reads `values.draftLink` and splits it with `splitRepeated`.
- Behaviour: on a drafts-required hire in progress with no final submission, the creator's page shows the draft form (links, caption) and, once a draft is approved, the existing final-submission form; until then the final form is replaced by "Send your draft for approval first" (the database also refuses). The business sees each draft with playable previews (reuse `deliverablePreview`/`DeliverableLinks` from `src/components/ugc`), the answer-by date, Approve and "Ask for changes" (reasons, one per line); on the fourth draft only Approve, with words saying why. A draft on an ended hire shows as closed. Business home lists "Draft waiting: <creator>, answer by <date>", read through a new `drafts_waiting_for_me() returns jsonb` (business only; an array of `{engagement_id, draft_id, creator_name, campaign_title, review_by}` for pending drafts of its own `in_progress` hires, oldest `review_by` first; others get an empty array) with a pgTAP test for who sees what.

- [ ] **Step 1: Failing tests** for any new pure helpers (e.g. the "Needs you" row words). **Step 2: Run, expect failure.** **Step 3: Implement.** **Step 4: Browser check** both roles at 1280px and 390px, all four states (pending, changes requested, approved, auto-approved by backdating `review_by` in the throwaway database), plus the fourth-draft case. **Step 5: Lint, type-check, commit.**

### Task 8: Notices and emails

**Files:**
- Modify: `src/lib/notifications.ts`, `src/lib/notification-email.ts`, `src/lib/notification-email-copy.ts` and their three test files, `src/types/database.ts` (regenerated). Create `supabase/migrations/20261223100000_post_draft_notice_kinds.sql`: `alter type public.notification_kind add value` for the five kinds and nothing else (enum values can't be used in the migration that adds them; follow `20261125100250_checkpoint_notice_kinds.sql`). Run this task before Task 1

**Interfaces:**
- The five kinds listed in Global Constraints, each with a bell line and link (the hire page of the reader), an `always` entry in `EMAIL_POLICY`, and an email subject, paragraphs and button. `draft_submitted` and `draft_reminder` carry the answer-by date and `DRAFT_SILENCE_NOTICE`; `draft_changes_requested` quotes the reasons; `draft_auto_approved` says who may post now, in words that differ for the business and the creator.

- [ ] **Step 1: Write failing tests** (the existing tests fail for any kind missing a case). **Step 2: Run, expect failure.** **Step 3: Implement.** **Step 4: Run** the three notification test files and `npm test`. **Step 5: Commit.**

### Task 9: UGC `post_on` in the terms

**Files:**
- Create: `supabase/migrations/20261223100400_ugc_post_on.sql`, `supabase/tests/ugc_post_on.test.sql`
- Modify: `src/lib/ugc.ts`, `src/lib/ugc.test.ts`, `src/lib/usage-agreement.ts`, `src/lib/usage-agreement.test.ts`, `src/components/ugc/rights-fields.tsx`, `src/components/ugc/ugc-terms-card.tsx`, `src/components/ugc/rights-summary.tsx`, `src/app/(portal)/(business)/business/campaigns/ugc-campaign-form.tsx`, `ugc-actions.ts`

**Interfaces:**
- Produces (SQL): `ugc_campaign_terms.post_on text[] not null default '{}'` with `check (post_on <@ array['tiktok','instagram','youtube','x'] and cardinality(post_on) <= 4)`; `save_ugc_campaign_draft(uuid, jsonb, jsonb)` re-created (copy `20261220100100`, add `post_on` to the insert and the conflict update from `terms->'post_on'` through `public.ugc_text_list`).
- Produces (TS, `src/lib/ugc.ts`): `type PostPlatform = "tiktok" | "instagram" | "youtube" | "x"`; `POST_PLATFORMS: readonly PostPlatform[]`; `postPlatformHosts(p: PostPlatform): readonly string[]`; `checkLivePostLinks(raw: string[], postOn: readonly PostPlatform[]): { ok: true; links: string[] } | { ok: false; message: string }` (at least one https link whose host is exactly a chosen platform's host or a subdomain of it; look-alikes and other hosts refused; no login or port); `parseUgcForm` reads `post_on`; `rightsSummary`/terms words gain a line "You also post it on TikTok or Instagram" naming the chosen platforms.
- `readUsageAgreement` treats a frozen agreement with no `post_on` as `post_on: []` (ok, never malformed). `get_own_ugc_campaign()`, `campaign_card()` and `apply_to_ugc_campaign()` already carry the terms row as `to_jsonb(terms)`; verify each and re-create one only if it names columns (then change only that list).

- [ ] **Step 1: Write failing tests.** pgTAP: the column default, the check refuses `facebook`, save and read-back round trip, an old-style `terms` jsonb with no `post_on` saves as `{}`, apply freezes `post_on` in the agreement, the terms stay locked after submit. Vitest: `checkLivePostLinks` accepts `https://www.tiktok.com/@a/video/1` for `["tiktok"]`, refuses it for `["instagram"]`, refuses `https://tiktok.com.evil.example/x`, `http://`, a Drive link, and zero links; `readUsageAgreement` on a pre-change agreement is ok with `[]`.
- [ ] **Step 2: Run, expect failure.** **Step 3: Implement.** **Step 4: Run** the new tests and the existing `ugc_*` pgTAP files. **Step 5: Browser check** the UGC form (tick platforms, summary words, creator's terms card before applying). **Step 6: Regenerate types, lint, commit.**

### Task 10: UGC final submission with live posts

**Files:**
- Modify: `src/app/(portal)/(influencer)/jobs/[id]/actions.ts` (`submitUgcWork`), `src/app/(portal)/(influencer)/jobs/[id]/submit-form.tsx` (or the UGC submit form it renders), `src/components/ugc/deliverable-links.tsx`, the business review page's UGC section, `src/lib/ugc.test.ts`

**Interfaces:**
- Consumes `checkLivePostLinks`, `getHireDrafts`, `agreement.terms.post_on`, `drafts_required`.
- Rules, in the action (as the delivery rules are): when `post_on` is empty nothing changes. When it is non-empty: with drafts **on**, the final submission is live links only (at least one, via `checkLivePostLinks`), and the file links are the approved draft's; with drafts **off**, the one submission carries the per-deliverable file links (`checkDeliverableLinks`) **and** at least one live link. Live links are stored in the submission's `links` after the file links (no new column); the business page labels them "Live posts" and shows the approved draft's files under "Approved draft". Every link still goes through `scanSubmittedLinks`.

- [ ] **Step 1: Write failing tests** for the pure decision (a function in `src/lib/ugc.ts`, e.g. `ugcSubmissionPlan(terms, draftsRequired): { fileLinks: "required" | "from_draft" | "none"; liveLinks: "required" | "none" }`) covering all four combinations, and that an approved draft's Drive link is refused as a live link.
- [ ] **Step 2: Run, expect failure.** **Step 3: Implement.** **Step 4: Browser check** a hire for each combination at 1280px and 390px, ending in the business accepting. **Step 5: Lint, type-check, commit.**

### Task 11: Rate-card requests and rehire offers

**Files:**
- Create: `supabase/migrations/20261223100600_drafts_on_requests_and_offers.sql`, `supabase/tests/post_drafts_requests_offers.test.sql`
- Modify: `src/lib/db/rate-card.ts`, `src/lib/db/rehire.ts`, the rate-card request form (`src/components/rate-card/`), the rehire offer form (`src/app/(portal)/(business)/business/engagements/[id]/rehire/`), their actions and the creator's request and offer cards (`src/app/(portal)/(influencer)/requests/`)

**Interfaces:**
- Produces: `rate_card_requests.drafts_required` and `rehire_offers.drafts_required boolean not null default false`; `send_rate_request(line uuid, qty integer, brief text, require_draft boolean default false)` and `send_rehire_offer(...existing, offer_require_draft boolean default false)` re-created (drop the old signature, copy the latest body, change only the new column); `accept_rate_request()` and `accept_rehire_offer()` re-created to write the frozen value to the hidden campaign's `drafts_required` (the constraint `campaigns_drafts_fixed_check` holds because both are fixed price). A rehire offer for a UGC hire copies the source campaign's `post_on` into its frozen terms (shown in the recap; editing it in the form is deferred to `docs/TODO.md`), so accepting writes it onto the hidden campaign's terms row. The creator's card says "You send a draft for approval before you post" and the forms show `DraftsField` with the notice.

- [ ] **Step 1: Write the pgTAP test:** default false; send stores it; accept copies it to the campaign; the campaign's hire then refuses a submission without an approved draft; with false, behaviour is exactly today's; the frozen value cannot be changed after sending (no function edits it). Run the existing `rate_card_requests`, `rate_card_accept`, `rehire_offers_send`, `rehire_offers_accept` tests unchanged.
- [ ] **Step 2: Run, expect failure.** **Step 3: Implement.** **Step 4: Browser check** both forms and both creator cards at 390px and 1280px. **Step 5: Regenerate types, lint, commit.**

### Task 12: Race tests, docs and the full run

**Files:**
- Modify: `scripts/money-race.mjs`, `CLAUDE.md` (§4 layout lines, §5 as a new "Approval before posting" bullet group under Campaign, §8 notices), `docs/TODO.md` (a section: what's not built, the referral bonus, enforcement of disclosure, editing or withdrawing a sent draft, per-click), `docs/superpowers/specs/2026-12-20-post-approval-design.md` (status line)

**Interfaces:**
- Scenarios after the current last number: (a) `approve_post_draft` against `run_draft_deadlines()` at the instant of `review_by`, repeated in rounds, ending with exactly one decided state and one notice per person; (b) `approve_post_draft` against `submit_post_draft` of a second draft; (c) a draft decision against `withdraw_from_engagement()`; (d) `run_draft_deadlines()` twice at once. Use the file's existing `RACE_ONLY` filter and hold-open pattern (see the network-click scenario's commit `b9db323`).

- [ ] **Step 1: Add the scenarios**, run them twice. Expected: all PASS, 0 deadlocks.
- [ ] **Step 2: Run everything:** `npm test`, lint, type-check, the full pgTAP suite on a freshly rebuilt throwaway stack, and `money-race` in full. Expected: all pass; record the counts.
- [ ] **Step 3: Update the docs** (CLAUDE.md states "no money function changed" with the list from Global Constraints and the migration list `20261223100000`–`100600`).
- [ ] **Step 4: Commit.** Do not push: the finish step must tell the user that production needs the rehire migrations (`20261221100000`–`100300`) and these (`20261223100000`–`100600`), in that order, before the code deploys, and offer a dry run first.
