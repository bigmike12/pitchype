# Approval before posting, and UGC that is also posted (design)

Status: **built 2026-12-21 on branch `post-approval`, not merged** (cut from `rehire-offers`, merges after it; migrations `20261222100000`–`20261222100700`). Approved in conversation 2026-12-20 (the silence rule and the notice while building); the calls in "Builder's calls" are the author's and open to correction. What the build decided beyond this document is in "Decisions made while building" at the end.
Builds on: UGC campaigns (`2026-12-19-ugc-campaigns-design.md`), rehire offers (`2026-12-20-rehire-offers-design.md`, not yet merged: this branch is cut from it), checkpoints (`2026-11-22-campaign-checkpoints-design.md`).

## 1. Intent

Businesses want control over what goes out under their name. A business can switch on **"Creators send a draft for my approval before they post"** when it creates a campaign. With it on, a hired creator submits a draft (a link to the video and the caption they plan to use); the business approves it or asks for changes; only then can the creator post and send the final submission (the live post links). It is optional and off by default.

The same release adds the second half of the format Pitchype wants for its own creator outreach (modelled on a UseHype opportunity: video reviewed before posting, then the live TikTok or Instagram URL as proof of publication, fee covering a licence): a **UGC campaign can require the creator to also post the content** on TikTok, Instagram, YouTube or X.

## 2. Goals, non-goals, anti-goals

Goals
- One optional switch, on fixed-price influencer campaigns, UGC campaigns that require posting, rate-card requests and rehire offers.
- The business is told, while building, exactly what silence means (section 5).
- Money flow, escrow, the 7-day review, auto-release and disputes behave exactly as today.

Non-goals
- Per-click campaigns (no final submission to hold, and clicks count from the start; gating would be advisory unless the click function changed). The database refuses the switch on them and the form doesn't offer it.
- Checking that a post matches its approved draft, or stopping a creator posting early. The gate controls the order of steps inside Pitchype; the business still judges the live post at the final review, as today.
- Enforcing platform disclosure labels (TikTok commercial content, Instagram paid partnership). The brief can ask; nothing verifies it.
- A referral bonus, hosted video, editing or withdrawing a sent draft, a new draft after the final submission.

Anti-goals: any change to a money function; a new engagement status; a business being able to hold a creator in the draft stage indefinitely; a creator being exposed to a "did not deliver" dispute while the business is the one who hasn't answered.

## 3. Approaches considered

1. **Drafts are their own records; the hire stays `in_progress`. (Chosen.)** The draft stage never touches the review clock, status or money. Withdraw, cancel, dispute and settle see the same hire as today.
2. Reuse `submissions` with a stage column. Rejected: a pending submission puts the hire in `submitted` and starts the 7-day clock, and silence would then auto-release the escrow for a video nobody has posted. That is a money path.
3. Add approval to checkpoints. Rejected: checkpoints are scheduled, optional, and decided (2026-11-22) to be evidence only, never approval.

## 4. Design

### 4.1 The switch
- `campaigns.drafts_required boolean not null default false`. Settable in draft, locked on submit like price and deliverables. A check constraint refuses it when `payment_model = 'per_click'`. `rate_card_requests` and `rehire_offers` gain the same frozen column; accepting copies it onto the hidden campaign. The edit paths for a live campaign cannot change it.
- Creators see it in the campaign's terms before applying ("You send a draft for approval before you post") and on the hire page.

### 4.2 Drafts
`post_drafts`: id, engagement_id, round (1 to 4), links (1 to 5, https, the same file-host allow-list as UGC delivery; scanned like delivered links), caption (optional, up to 1,000 characters, contact details refused without a strike), status `pending_review | approved | changes_requested | auto_approved`, `review_by` (created + 3 days, stored, never recomputed), `decided_at`, `decided_by`, `change_reasons` (1 to 5 reasons of 3 to 500 characters, required for `changes_requested`), `reminded_at`. One pending draft per hire (partial unique index). No role reads or writes it directly; everything goes through `security definer` functions that answer `no_such_engagement` to anyone who isn't the hire's two people or an admin.

Functions (names for the plan to settle): `submit_post_draft`, `approve_post_draft`, `request_draft_changes`, `run_draft_deadlines` (service role), and a read for the hire pages.
- A draft can be sent only by the hire's creator, only while the hire is `in_progress` and no final submission exists, only when the campaign requires drafts, and only when no draft is pending and fewer than 4 exist.
- **Fourth draft: the business can only approve it** (the first three can be sent back). The business's real protection stays the final review of the live post.
- Lock order: the business's `users` row, the engagement, then the draft.
- **Ended hires:** the deadline job, the reminder and every draft function ignore a hire that is not `in_progress` (withdrawn, cancelled, refunded, settled, disputed). A draft left pending on such a hire reads as closed and is never auto-approved or reminded.
- **Silence:** a draft not answered by `review_by` becomes `auto_approved` (nobody is recorded as the decider). The daily job does it, and every function that acts on a draft first applies it, so what people see never lags (the pattern of `release_if_overdue()`, which returns instead of raising so the change is kept). A reminder goes to the business once 2 days or less remain, worded "1 day left" (the final stage's rule, so the daily job always gives about a day's notice).

### 4.3 The gate
A before-insert trigger on `submissions` refuses (`draft_not_approved`) when the hire's campaign requires drafts and the hire has no `approved` or `auto_approved` draft. `submit_work()` is not changed, in line with how the earlier stages protected it. The creator's action checks first so the screen can say why. An approved draft stays valid for resubmissions after a final denial.

### 4.4 Disputes and time
`non_delivery_dispute_at()` is re-created (every branch otherwise unchanged) so that, for a hire with drafts, the date is never earlier than **2 days after the latest draft event** (`decided_at`, or `review_by` for a draft still pending). A business that hasn't answered cannot open a "did not deliver" dispute, and a creator approved on the last day still has 2 days to post. It only ever moves the date later. Nothing else about disputes changes; the admin's hire and dispute pages show the drafts and their decisions, read-only.

### 4.5 UGC that is also posted
- `ugc_campaign_terms.post_on text[]` (empty means delivery only, as today; otherwise one or more of `tiktok`, `instagram`, `youtube`, `x`). It is part of the terms the creator accepts, frozen in `usage_agreements`, and shown in the terms card and the rights summary words. Rehire offers for a UGC hire copy and may edit it.
- No change to `campaigns_ugc_shape_check` or the platform/deliverable triggers: the posting duty lives in the terms row, not in final requirements.
- **Final submission rule** (in the submit action, like the delivery rules): at least one https link on a host of a chosen platform, in total across the hire (one post satisfies; posting on more earns nothing extra). With the switch on, the file links come from the approved draft and the final submission is live links only; with it off, the one submission carries the file links per deliverable and the live links.
- The business's review page shows the approved draft's files and the live links together. The licence starts at settlement, as today, so it starts after the live post is accepted.

### 4.6 Telling people
- **While building (owner's requirement):** ticking the switch shows, in place, "Creators send you a draft first. You have 3 days to answer each draft. If you don't answer, it's approved automatically and the creator can post." The same sentence appears again on the campaign's review step before it is sent, on the rate-card request and rehire forms, and in the draft email.
- Notices (all emailed `always`, never to the person who acted): `draft_submitted` (business, with the answer-by date), `draft_reminder` (business), `draft_approved` and `draft_changes_requested` (creator, with the reasons), `draft_auto_approved` (both). They link to the hire page. Words in `describeNotification` and `describeEmail`; a new emailed kind needs a case in both.
- The business home "Needs you" list shows drafts waiting.

## 5. Constraints
- CLAUDE.md applies: database access in `lib/db/`, one migration per change with a header stating invariants, pure rules in `src/lib`, skeletons and design-system parts for new screens, check at 390px.
- No money function changes (`start_payment`, `record_card_payment`, `settle_money`, `settle_engagement_internal`, `approve_application`, `start_engagement`, `submit_work`, `accept_submission`, `decide_dispute`, `record_click`). The only existing function re-created is `non_delivery_dispute_at()`, plus the UGC/rehire/rate-card functions that carry the new columns (each re-created with every other branch unchanged, and the plan must list them).
- Tests: pgTAP for the functions, trigger, shape check and dispute date; unit tests for the pure rules; `scripts/money-race.mjs` scenarios for approve against auto-approve at the deadline, approve against a second draft, a draft decision against withdrawal, and the job run twice at once.
- Production order: migrations first, then the code (the lesson of PR #68).

## 6. Builder's calls (the author's, correctable)
- Drafts are links to a hosted file plus a caption, on the UGC delivery allow-list; no uploads.
- Fourth draft is approve-only. Cost if wrong: a business forced to approve a poor fourth draft must use the final review to refuse the post.
- 2-day grace after a draft decision on the dispute date.
- One live post on one chosen platform satisfies a UGC "also post" campaign.
- Reminder timing follows the final-review rule.
- This branch must merge after `rehire-offers`.

## 7. Left to the builder
Names, screen layout and copy beyond the sentences fixed above, the exact column list of the frozen copies, how the review page lays out draft and live links, and the order of tasks.

## 8. Decisions made while building (2026-12-21)
- **Order of work: notices and typegen first.** The notice kinds are a Postgres enum whose new values can't be used in the migration that adds them, and regenerating types would break exhaustive switches, so the enum migration (`20261222100000`) and the notice words came before the schema.
- **No host allow-list in SQL for draft links.** UGC delivery hosts are enforced only in the action, so `parseDraftForm()` is the check; the database holds the shape (1 to 5 https links). Cost: a direct caller could store another host, which the business sees as "Open link" with its real host.
- **No contact-detail backstop on draft links in SQL.** Its phone pattern would refuse Vimeo and Drive links with long digit runs; the allow-list and the scan are the check.
- **A second draft is refused once one is approved** (`draft_already_approved`). One approved draft is enough because the final work is gated on it; a later one would only ask the business to answer something that no longer matters.
- **`apply_draft_deadline()` exists** (callable by the hire's creator or business; admins don't need it). The gate counts stored rows only, so a draft past `review_by` that reads approved on the page would otherwise block the final submission until the daily job ran. Cost: one extra call per final submission, which fails open (the database gate stays the authority).
- **Pages don't write on render.** A lapsed draft reads auto-approved from `hire_post_drafts()`; the creator's submit and the daily job write it. Cost: it can stay `pending_review` in the table for up to a day.
- **For an auto-approved draft the "latest draft event" is `review_by`, not `decided_at`,** so the dispute date doesn't drift later when the job writes the approval.
- **The checkpoint "dispute available" notice waits** (`run_checkpoint_notices_for()` re-created) until `non_delivery_dispute_at()` has passed for a hire with drafts, so it can't tell a business it may dispute while `open_dispute` refuses. It is sent on a later run.
- **A draft waiting on an ended hire reads `closed`; decided drafts keep their status,** so the approved draft stays visible after the final submission.
- **`campaign_card()` is re-created** so creators see the switch before applying, and **`drafts_waiting_for_me()` is added** for the "Needs you" list; the design named neither.
- **A saved campaign switched to pay per click clears the switch first** (in the action, no migration), because the check constraint would refuse the save.
- **A UGC job that also posts takes at most 9 pieces per creator,** in the form and by a check constraint (`20261222100450`): 10 pieces plus a live link would exceed the submission's 10 links and could never be sent.
- **The submit action reads drafts first and fails open.** If that read fails, final submission proceeds and the database gate (`draft_not_approved`) decides, rather than blocking every campaign on a read error.
- **Rehire offers copy `post_on` and don't edit it;** the offer's functions coalesce a missing `post_on` to none. Editing it is in `docs/TODO.md` §24. The switch itself is editable on the offer and request forms and frozen when sent.
- **A frozen agreement with an unreadable `post_on` is `malformed`** (fails closed), never shortened; one from before the column existed reads as valid with no platforms.
- **The switch is offered on every UGC campaign,** not only ones that ask creators to also post (the build was simpler; §2 says otherwise, so this is for the owner to confirm: `docs/TODO.md` §27).
- **`set_campaign_drafts_required()` is the writer for a campaign being built;** `accept_rate_request()` and `accept_rehire_offer()` also write the column when they insert the hidden campaign.
