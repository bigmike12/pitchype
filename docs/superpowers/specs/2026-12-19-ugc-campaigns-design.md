# UGC campaigns (design)

Status: **approved by the owner 2026-12-19, with the three open questions settled as recommended (§15). Implemented 2026-12-19/20 on branch `ugc-campaigns` (not merged; the migrations `20261220100000`–`20261220100700` are not on the hosted project). Where the build differs from this text: reference links and images are not on the UGC form, `/ugc` filters only by search, niche and content style, the summary migration is `20261220100700`, and extra migrations added `get_own_ugc_campaign()`, the reserved handle `ugc` and `application_sample_links()`. See CLAUDE.md §5 and `docs/TODO.md` §24.**
Scope of this document: Project 1, fixed-price UGC, in full. Projects 2 and 3 (pay per view, "work with them again", amplify) are outlined in §12 only so Project 1 doesn't block them.

## 1. Intent

Pitchype's marketplace today sells **reach**: a creator promotes a business to the creator's own audience. UGC sells **content**: a business pays a creator to produce a video or image set it will use on its own channels (organic social, ads, website). The creator can be good at making content and have a small following.

Why now: it widens the supply side (creators with skill but no audience can earn) and gives businesses a cheaper, lower-risk first purchase. It reuses the hire, escrow, review, dispute, rating and payout rails that already exist, so it adds a product without adding a second marketplace.

It sits in the "creators who produce content" strand of the product vision (CLAUDE.md §1, owner's five pillars): complement influencer marketing, never replace it.

## 2. Goals, non-goals, anti-goals

**Goals (MVP)**
- A business can create a UGC campaign (brief, deliverables, creator needs, budget, deadlines, **usage rights**), submit it for listing, and hire creators for it.
- Creators browse UGC jobs apart from influencer campaigns, see the usage terms before applying, and apply with samples and an optional rate.
- A recorded agreement of the rights, accepted by the creator when applying and by the business when approving.
- Delivery by links, revision rounds, approval, and release through the existing money flow, with no change to any money function.
- UGC-specific counts for the business (hired, submitted, approved, revision rate, delivery time, cost per deliverable).
- Existing influencer campaigns behave exactly as before.

**Non-goals (MVP)**
- Direct video upload and Pitchype-hosted video (§7, option A).
- Per-deliverable partial approval or payment; per-view or per-click UGC; recurring monthly work; direct invitations; rate-card UGC lines; a UGC section on the Hub; priced add-ons (ads usage, raw footage, rush, extra revisions); exclusivity; raw footage; licence extensions; AI matching.
- Gender and age targeting (legal risk; the brief's free text can say "adult" etc.).
- Any statement about cost per sale or acquisition. We measure what we can verify.

**Anti-goals** (would make this a failure even if it works)
- A second, parallel campaign system or a copy of the apply/hire/pay code.
- Any change that alters how an influencer campaign is listed, applied to, paid or settled.
- Paying for content where the rights each side agreed to are not recorded.
- UGC jobs showing up mixed into influencer browse (or the other way round).
- Product copy that claims legal effect of the licence (CLAUDE.md §6.4 compliance flag).

## 3. Architecture audit (what exists)

Verified by reading the code, 2026-12-19.

**Reusable unchanged**
| Need | Existing piece |
|---|---|
| Apply, one application per creator, creator-proposed price | `apply_to_campaign()`, `applications.proposed_price_kobo`; business approves the price it saw |
| Hire, 48-hour pay window, slots can't over-fill | `approve_application()`, `held_places()`, `expire_unpaid_engagements()` |
| Escrow, fees 5%+5%, wallets, payouts, reconciliation | `start_payment()`, `settle_money()` and the ledger (§6.6) |
| Submit work, deny with 1-5 reasons, 3 resubmissions (4 rounds), 7-day review, auto-release | `submit_work()`, `accept_submission()`, deny, `release_overdue_submissions()` |
| Disputes, ratings, notifications, emails | `disputes`, `hire_ratings`, `notifications` |
| Link allow-list and scanning | `ATTACHMENT_LINK_HOSTS` in `src/lib/campaign.ts`; `src/lib/url-scan.ts`, `link_scans` |
| Reference images, PDF brief, links on a campaign | `campaign_files`, `campaign_links`, `campaign-files` bucket |
| Content style (7 options), locked on submit | `campaigns.content_style` and its guard trigger |
| Admin review of listings | `transition_campaign()` `submit` → `pending_review` |

**Must change** (all additive; existing behaviour kept by default values)
- `transition_campaign()` `submit` refuses a campaign with no platform deliverables (`every platform needs at least one deliverable`) and requires `post_from`/`ends_on` (`timeline_required`). A UGC campaign has neither. The latest definition is `20261219100100`; a new migration re-creates it with the UGC branch.
- `list_open_campaigns()`, `open_campaign_count()` and `campaign_card()` have no notion of type. Without a filter, UGC would appear in influencer browse. Latest definitions are found with `grep` (the content-style migrations `20261216100400`, `20261216100500` touch them).
- `campaign_deliverables.platform` is `not null` and references `campaign_platforms`, so UGC deliverables cannot live there.
- `save_campaign_draft()` already has 26 arguments; UGC does not extend it (§5).

**Not touched**: `start_payment`, `record_card_payment`, `settle_money`, `settle_engagement_internal`, `approve_application`, `apply_to_campaign`, `start_engagement`, `submit_work`, `accept_submission`.

**Existing risks to keep in mind**
- No Content-Security-Policy is set in the repo, so third-party embeds (YouTube, Vimeo, Drive preview) work today; adding a CSP later must allow them.
- Production Supabase is on the free plan (memory note; check the dashboard): per-file and total storage limits are small. Hence §7.
- `WEB_RISK_API_KEY` / `ABUSECH_AUTH_KEY` are not set in production yet (TODO §23), so link scans return "not scanned" until the owner sets them.
- **Checked:** the creator onboarding `platforms` step requires at least one platform ("Add at least one platform to continue"). UGC creators must not need a verified or connected account, so they add the platform they would naturally use, self-reported and unverified, and UGC never reads it. No onboarding change in the MVP (§15).

## 4. Competitor research

Source: public pages read on 2026-12-19. "Verified" = stated on a page we read. Parts of each Terms page came back as model summaries, not verbatim; those are marked (summary) and must be re-read before we copy any wording. None of the four mention Africa or Nigeria on any page read (not stated, not proof they don't serve it; creator-country lists exclude Africa).

| | Launchpoint | Billo | Insense | JoinBrands | **Pitchype proposal** |
|---|---|---|---|---|---|
| Focus | Performance-paid UGC, terms written around US college-athlete NIL deals | UGC ads, 18+ creators in US/CA/UK | UGC and influencer, subscription | UGC, TikTok Shop, invites or applies | UGC for African businesses and creators |
| Brand starts | Launchpoint publishes campaigns for the brand (stated); how a brand briefs is not shown | "Build your UGC brief"; offers and orders | Brief reviewed by Insense, then sent to matching creators | Brief plus targeting; invite or let creators apply | Brief form with rights; admin review of first campaign |
| Selection | Creators browse and opt in | Creators apply; brands can invite to apply | Creators bid; brand picks | Apply or invite; "Rehire in one click" | Apply (MVP); invites in Phase 2 |
| Delivery | Post to own account, submit the link | Upload in the app | Not stated | Not stated | **Links** (MVP), no hosted video |
| Revisions | Window at Launchpoint's discretion | "Standard revisions"; no limit stated; creator revises in 2 days; no new requirements | **Up to 3 included**, more may cost; feedback must match the brief; creator gets at least 50% if brand refuses compliant work | Chat feedback, no limit stated | **3 resubmissions**, reasons required, admin dispute |
| Payment protection | Brand prepays credits; **says it holds no escrow** | Charged upfront at order | Frozen on hire, released on approval; brand must respond in 21 days or creator is paid | "Protected until approved" | Real escrow; **auto-release after 7 days**; disputes |
| Fees | Set CPM, bonuses; usage-based paid-media fee (1% of ad spend, summary) | Not found (login-gated) | Subscription from about $400-800/mo plus a 7-10% fee on creator pay; FAQ also cites 15%/20% | Free 15%; paid plans 8-12% on top of creator pay | **5% + 5%, no subscription** |
| Rights | Platform licenses content; brands buy channels, duration, usage; paid use only through the platform | **Assigned to brand** on payment and acceptance, worldwide, irrevocable | Creator keeps copyright; brand gets perpetual digital licence; paid-ad duration defaults to 30 days; extras (broadcast, full assignment) purchasable | Brand owns the content; unlimited usage rights; platform keeps a licence too | **Licence, not assignment**; brand ticks usage, duration, territory; recorded agreement |
| Performance pay | **CPM from verified views in the first 14 days**, ladders | Add-ons creators price themselves; no per-view found | Not stated | Brand-set bonuses; no CPM found | Project 2 (§12) |
| Reuse of winners | "Promote top performers" via platform only | "Promote top performers from the creator's handle" (Partnership ads) | Spark and Partnership ads | "Boost Winning Videos" with ad codes | Projects 3a/3b (§12) |

**What we adopt**
- Insense: three included revisions and "feedback must match the brief" wording; the brief as the contract, accepted by applying (our agreement record); default paid-ad term stated explicitly.
- Billo and Insense: rights take effect on payment and acceptance. We pick Insense's licence model over Billo's assignment, because the owner asked us not to assume that paying for content transfers copyright.
- Billo and JoinBrands: invitations and one-click rehire (Phase 2).
- Launchpoint: a fixed measurement window and verified views for any per-view model (Project 2).

**Where Pitchype is different, honestly stated:** real escrow with a shorter auto-release than Insense's 21 days, no subscription, lower fees, built for Nigerian payments and creators, and no follower minimum (Insense asks 1,000 followers).

## 5. Recommended architecture

**One campaign system.** `campaign_type` (`influencer` | `ugc`) and `payment_model` (`fixed` | `per_click`, later `per_view`) are independent. UGC is fixed-price in the MVP, enforced by a check constraint that Project 2 relaxes.

### Schema (one migration set, additive, nothing dropped)

1. `campaigns.campaign_type text not null default 'influencer' check (campaign_type in ('influencer','ugc'))`. Existing rows become `influencer`. Locked once the campaign leaves draft (guard trigger, like `content_style`). Check: `campaign_type <> 'ugc' or payment_model = 'fixed'`.
2. `ugc_campaign_terms` (one row per UGC campaign, `campaign_id` primary key, cascade):
   - brief: `product` (2-200), `objective` (1-300), `content_format` (`video`, `image`, `carousel`, `mixed`), `usage_platforms text[]` (where the content will run), `max_video_seconds` (null for images), `deliverables_per_creator` (1-10), `talking_points text[]`, `dos text[]`, `donts text[]`, `script_mode` (`provided`, `optional`, `creator_writes`), `script` (null unless provided);
   - creators: `languages text[]` (max 5), `equipment_note`, `samples_required boolean default true`; location and niche reuse `campaigns.states` and `niches`;
   - rights: `rights_organic_social`, `rights_paid_ads`, `rights_website`, `rights_product_pages`, `rights_email`, **`rights_repost_by_others`** (the option Project 3b needs; it cannot be added later without the original creator), `rights_portfolio boolean default true` (creator may show the work in their own portfolio), `rights_months` (3, 6, 12, 24; null = no end date), `rights_territory` (`nigeria`, `africa`, `worldwide`);
   - constraints: at least one usage right ticked; all text through the contact-details check.
   - Editable only while the campaign is a draft; a guard trigger raises on change after submit. Platform and `campaign_platforms` rows are empty for UGC.
3. `application_samples` (`application_id`, `position` 1-3, `url`, `caption`): a UGC applicant's sample links, host allow-list checked server-side.
4. `usage_agreements` (`application_id` primary key, `campaign_id`, `creator_id`, `terms jsonb` frozen copy of the rights and delivery terms, `accepted_at`). Written only by `apply_to_ugc_campaign()`; nothing writes it directly. The business's acceptance is its own approval (`engagements.approved_at`), joined on read.
   - **A deferred constraint trigger on `applications` insert** refuses a UGC application that has no agreement row at commit, so calling plain `apply_to_campaign()` against a UGC campaign cannot skip the agreement, and `apply_to_campaign()` itself is untouched. Builder to prove this in pgTAP.
5. Functions (all `security definer` where they cross roles, `set search_path = ''`, grants as the existing ones):
   - `save_ugc_campaign_draft(campaign_id, shared jsonb, terms jsonb)`: one atomic call that creates or updates the draft (calls `save_campaign_draft()` with empty platforms and deliverables), sets the type, and writes the terms. The exact signature is the builder's call.
   - `apply_to_ugc_campaign(campaign, proposed_price_kobo, note, sample_links jsonb, accept boolean)`: refuses `accept = false`; calls `apply_to_campaign()`; writes samples and the agreement in the same transaction.
   - `hire_usage_agreement(engagement)`: both parties and admins read the frozen terms with who accepted when, and `licence_starts_at` / `licence_ends_at` computed from `engagements.settled_at`.
   - `campaign_ugc_summary(campaign)`: owner and admins read the counts in §9.
6. Changed (create or replace, same arguments unless noted):
   - `transition_campaign()`: for `ugc`, `submit` requires a complete terms row instead of platform deliverables, and skips the timeline and checkpoint block; every other branch is unchanged. Attachment, link-scan and first-campaign review rules apply as today.
   - `list_open_campaigns()` gains `campaign_type text default 'influencer'` (drop and recreate, because a second default argument makes the old call ambiguous); `open_campaign_count()` counts influencer campaigns only, with a sibling for UGC; `campaign_card()` adds `campaign_type` and, for UGC, a `ugc` object with the terms summary.
7. Indexes: `campaigns (campaign_type, status)` partial on `status = 'open'` if the planner needs it; `application_samples (application_id)`; `usage_agreements (campaign_id)`, `(creator_id)`.
8. RLS: default deny on all new tables. Businesses read and write terms only for their own draft campaigns through the save function; creators read terms only inside `campaign_card()` / `get_campaign()` after those authorise the campaign (as campaign files do today); `usage_agreements` is read through the function only.

### Code layout (follows CLAUDE.md §4)
- `src/lib/ugc.ts` (+ test): types, limits, form parsing, `rightsSummary()` (the one place that words a licence, used by the form, the campaign page, the apply screen, the hire page and the agreement), link host check for deliverables, `ugcSummaryWords()`.
- `src/lib/db/ugc.ts`: the only code that calls the new functions.
- Server actions beside their pages, as `business/campaigns/actions.ts` does today.
- Components in `src/components/ugc/` (terms card, rights summary, sample links field, agreement notice, results panel).

## 6. Journeys and screens

### Business
1. `/business/campaigns/new` asks the type first: Influencer (today's form) or UGC. UGC form, four steps: **Brief** (product, objective, format, length, style, talking points, do and don't, script mode, reference links and images through the existing attachments), **Creators** (location, language, niche, equipment, samples required; no follower fields), **The work** (deliverables per creator, budget per creator, places, apply-by, deliver-by), **Usage rights** (ticks, duration, territory, with the sentence "You get a licence for what is ticked once payment is released; the creator keeps the copyright"). Review page shows the full licence summary.
2. Submit: first campaign goes to admin review; any attachment or unscanned link also does; otherwise it opens (the existing rules, no new ones).
3. Applications screen: same list, plus the applicant's sample links, proposed rate and ratings; no follower column for UGC.
4. Approve, then pay within 48 hours from the existing pay page. The fee notice is unchanged.
5. Hire page: deliverables as a list with inline preview where the host allows (YouTube, Vimeo, Drive `/preview`), "Open link" otherwise; Approve, Request revisions (reasons), Dispute. A reminder on approval: "Download your copy now; Pitchype doesn't store the video."
6. Campaign page: the UGC panel (§9).

### Creator
1. Sidebar item **UGC jobs** (its own page, `/ugc`), cards with budget, deliverable count and format, deadline, rights summary, applying state.
2. Campaign page: brief, deliverables, creator needs, **usage rights block above the apply button**, why they qualify or not (the existing "why ineligible" rule).
3. Apply form: sample links (up to 3), optional rate, short pitch, **a required tick: "I agree to the usage terms above"**. Terms are frozen into the agreement on submit.
4. After approval and payment: job page shows brief, deliverables, deadline, what they receive after our fee, rights, chat. "Start work" as today. Deliver by pasting one link per deliverable and a note.
5. Denied: reasons shown; resubmit up to 3 times, or dispute. Accepted or auto-released: money in the wallet; the job page shows the licence period.

### Admin
Review queue shows UGC campaigns with their terms and rights; `/admin/disputes` shows the agreement beside the dispute.

## 7. Delivery and storage (decision: option A)

- **MVP: links only for video.** One link per deliverable, host allow-list limited to file and video hosts (Drive, Dropbox, OneDrive/SharePoint, iCloud, WeTransfer, YouTube, Vimeo), not social or chat hosts. Images may also be links; no new bucket.
- Every submitted link is scanned (`url-scan.ts`, best effort like campaign links: unsafe is refused; not scanned is allowed and shown to the business as "not scanned"). Contact-detail rules on the note apply as today.
- Validation (count at least `deliverables_per_creator`, host list) is in the server action, **not** in `submit_work()`, so the money-adjacent function stays untouched. Trade-off: a direct database call skips the count rule; the business still reviews every submission, so the harm is limited. Builder may move it into the database if wanted.
- **Known weakness:** a creator can delete or swap a file after approval. Terms ask them to keep it available for 30 days after approval and the business is told to download; a missing file is a dispute reason. Not enforceable by us.
- **Later (option B):** direct upload to object storage (Cloudflare R2 candidate: S3-compatible) behind `src/lib/storage.ts`, with size and format caps, signed uploads, a retention rule and `docs/PROVIDERS.md` updated in the same change. Decide when volume justifies it.
- Option C (Supabase direct upload) is rejected: it needs a paid plan quickly and caps clips small.

## 8. Money and licence

**Money: unchanged.** Business pays price + 5%, creator keeps price − 5% (min ₦500), escrow, 7-day review, auto-release, disputes, refunds and payouts as in CLAUDE.md §6. Price is per creator for the whole package (min ₦5,000, same as today); the UI shows an approximate per-deliverable cost. No separate charge for ads usage, raw footage or rush in the MVP: the creator sees the ticked rights and proposes a rate to match. Revisions beyond three are not sold; the fourth denial leads to dispute as today.

**Licence (recorded, not assumed)**
- Copyright stays with the creator. The business gets a **non-exclusive licence** for exactly the ticked uses, territory and duration, starting when the hire's escrow is released (`settled_at`) and ending `rights_months` later (or no end).
- Licence starts only on a **full release** (accepted or auto-released). A refund grants none. A split decided by an admin: no licence, unless the admin's written decision says use may continue (§15).
- The creator may show the work in their portfolio unless `rights_portfolio` was unticked.
- Reposting by other creators is allowed only if `rights_repost_by_others` was ticked; this is what Project 3b checks.
- The agreement page is generated from the frozen terms and states the times each side accepted. Wording is neutral, makes no claim about legal effect, and links to a lawyer-reviewed text once one exists.
- Edits to rights after submit are impossible (locked), so what a creator saw is what applies.

## 9. Analytics (MVP)

On the business UGC campaign page, from `campaign_ugc_summary()`: creators hired, deliverables expected, creators who have submitted, hires approved or auto-released, **revision rate** (denials per submission), **average delivery time** (hire start to first submission), total spend (released), **cost per approved deliverable**, and a table per creator with rating. No reach, views or clicks are required or shown for UGC in the MVP. CSV is later.

## 10. Security

- Every function: authenticate, authorise role and ownership, validate, act (CLAUDE.md §7). RLS on all new tables, default deny, tested with the real roles.
- Business/creator isolation: submissions and agreements readable by the two parties and admins only; creators never read another creator's samples or submissions.
- Links are never fetched by our server except through the scanner; no thumbnailing or preview fetching (no SSRF surface). Embeds are the browser's, from an allow-list of hosts; if a CSP is added it lists them.
- All free text goes through the contact-details checker (off-platform payment risk), including sample captions and the brief fields.
- No secrets, no hosted video, no new storage bucket in the MVP; nothing new is logged beyond ids.
- Strike, block and suspension rules apply as for any campaign.

## 11. Decisions to review and legal flags

**Answers to the 13 questions**
1. **Separate type or module?** A type on the one campaign system; a module would duplicate apply, hire, pay and dispute and double the money-path surface.
2. **Apply or invite?** Apply in MVP; invitations in Phase 2 (Billo and JoinBrands state invitations; Insense implies them; Launchpoint describes browse-and-opt-in only).
3. **Negotiate rates?** Yes: creators propose a rate (the existing mechanism, with the "price changed" safeguard) and chat. Structured counter-offers later.
4. **Connected socials required?** No.
5. **Minimum followers?** No.
6. **Upload directly?** Not in MVP (§7).
7. **Controlling video storage costs:** don't store video in MVP; later caps, retention (delete some time after settlement unless the business keeps it) and per-account limits.
8. **Extra pay for ad usage?** Not as a platform charge in MVP; it shows in the creator's price. Priced add-ons (as Billo does) are Phase 2.
9. **Creators reuse samples in portfolios?** Yes by default (`rights_portfolio`), the business can untick it.
10. **Recurring monthly?** Phase 2; "work with them again" covers repeat buying first.
11. **Rehire the same creator?** Yes (Project 3a).
12. **Revision limits and disputes:** three resubmissions, written reasons, feedback must match the brief, 7-day review, auto-release, admin decides disputes.
13. **Documenting licence and ownership:** frozen terms, recorded acceptances, generated agreement page (§8).

**Legal review needed before live use (do not decide in code):**
- Nigerian copyright formalities for licences versus assignment, and whether in-app acceptance is a sufficient written record.
- Personality, voice and image use of the creator in ads and by other creators (Project 3b); consent wording; Nigeria Data Protection Act implications for likeness and for people appearing in the content.
- Advertising disclosure rules for sponsored content and what the product must say.
- Whether paid-ad use (whitelisting, partnership ads) needs terms beyond the tick.
- Treatment of split settlements and refunds for licence start.
- Minors: creators and anyone shown in content (our terms already require adults to hold accounts; confirm).

## 12. Roadmap

**Project 1 (this design), five stages, each with its own tests and a report**
1. **Database foundation.** Migrations for type, terms, samples, agreements, deferred trigger, the changed functions; pgTAP tests (below). No UI.
2. **Business side.** Type picker, UGC form and parser (`src/lib/ugc.ts`), save and submit actions, campaign page, admin review view.
3. **Creator side.** UGC jobs page, campaign page with rights block, apply with agreement.
4. **Delivery and review.** Workspace, link submission with scanning and host rules, inline preview, revision UI, agreement page.
5. **Analytics and documentation.** The summary function and panel; update CLAUDE.md §5 and §6 mentions, `docs/campaign-spec-decisions.md`, `docs/DESIGN_SYSTEM.md`, `docs/TODO.md` §22; mention UGC on the audience pages only once it ships (`TODO.md` note).

**Tests to write**
- pgTAP: `ugc_campaigns` (type default and lock, fixed-only check, terms constraints and lock on submit, submit without terms refused, submit succeeds with no platforms, influencer submit unchanged), `ugc_browse` (influencer browse and counts exclude UGC; UGC browse excludes influencer; suspended businesses hidden), `ugc_agreements` (atomic apply; plain `apply_to_campaign()` on UGC fails at commit with deferred constraints set immediate; terms frozen; RLS and grants), `ugc_summary` (counts, owner-only).
- Vitest: `src/lib/ugc.test.ts` (parser, limits, rights words, link host rules).
- Existing suites must still pass unchanged: ledger, funding, settlement, submissions, disputes, `money-race.mjs`.
- Playwright: one UGC flow smoke test (create, list, apply) if the local stack allows.
- Check at 390px for every new page.

**Later projects (not designed in detail; outline so Project 1 doesn't block them)**
- **Phase 2 of UGC:** UGC portfolio in the Hub's Work section and a UGC filter in Find creators; invitations; rate negotiation; priced add-ons and licence extensions; per-deliverable approval; recurring work; rate-card UGC lines.
- **Project 2, pay per 1,000 views** (TODO §22 "clipping"): a third `payment_model` that follows per-click: a budget per creator funded up front, the creator proposes the rate (business approves at that rate), views read from connected accounts only, one fixed measurement day for everyone, settle through a new function modelled on `settle_click_hire`, spend never above budget, unused fee returned like per-click. **This adds money code**, so it needs its own design, pgTAP and race tests. Prerequisite: connected-account views proven against the real TikTok service (not yet run; TODO §18).
- **Project 3a, work with them again:** on a settled hire, "Work with them again" opens a draft copied from the old campaign with invited creators; they are notified and apply in one click; optional invite-only visibility (touches listing and access checks, so security tests).
- **Project 3b, amplify:** a campaign where several creators post an existing winning piece. It is allowed only when the source hire's frozen agreement has `rights_repost_by_others`, an unexpired licence and the right territory. Reach is the claim; we make no cost-per-acquisition claim. Needs per-view payment or fixed price, platform duplicate-content behaviour tested with a few creators first, and the legal review in §11.

## 13. Approaches considered

1. **Campaign type plus side tables (chosen).** One apply/hire/pay system, UGC terms in their own tables so the existing draft-save function does not grow again, rights frozen into an agreement row. Costs: four existing database functions (`transition_campaign`, `list_open_campaigns`, `open_campaign_count`, `campaign_card`) must be re-created carefully.
2. **A separate UGC module with its own tables and functions.** Cleaner separation on paper, but duplicates apply, approval, funding, review and disputes, and puts a second copy of money-adjacent logic in the codebase. Rejected under the "no duplicate infrastructure" rule.
3. **Mark influencer campaigns as UGC and keep rights in free text.** Smallest change, but platform and follower fields collide with the idea, nothing is recorded, and the licence can't be checked later (Project 3b). Rejected.

Delivery: A (links, chosen), B (R2, later), C (Supabase, rejected); see §7.

## 14. Left to the builder

- Exact function signatures and the JSON shape of `terms`.
- Whether to put the deliverable-count rule in the database (§7).
- The deferred-trigger mechanics and their pgTAP form.
- Copy for every new screen, in the existing tone and design system (`docs/DESIGN_SYSTEM.md`); skeletons for every new page.
- Which date drives "average delivery time" (hire start timestamp).

## 15. Owner decisions (2026-12-19)

The owner approved the design and asked for recommendations on the three open questions; the recommendations were adopted.

1. **Split settlements: no licence by default.** A business that paid only part because the work fell short does not get to use it, unless the admin's written decision says use may continue. No change to `decide_dispute()` (money path); the admin's reason is the record. Revisit with real dispute data and legal advice.
2. **Rights duration: 3, 6, 12 or 24 months, or "No end date".** The form defaults to 12 months. "No end date" is allowed because creators see it before applying and can price it in or not apply, and because buyers expect it elsewhere (Insense and Billo licences are perpetual). It is shown plainly on the card and the apply screen, never hidden. Revisit if creators avoid those jobs.
3. **Creators with no social account: keep the one-platform onboarding step.** Every creator already has a self-reported platform. UGC does not read it, verify it or apply follower minimums. A UGC-only creator path (no platform) is Phase 2, if demand shows.
