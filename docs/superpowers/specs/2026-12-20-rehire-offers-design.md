# Work with them again: rehire offers (Project 3a)

Status: implemented 2026-12-20 on branch `rehire-offers` (approved by the owner 2026-12-20; not yet pushed to the hosted project, see `docs/TODO.md` §26). Builds on the UGC campaigns work (PR #68) and copies the rate card's direct-ask pattern (`docs/superpowers/specs/2026-12-03-rate-card-design.md`). PR #68 (UGC campaigns) is merged.

## 1. Intent

A business that liked a creator's delivery should be able to hire that creator again in a few clicks, without publishing a campaign, browsing, or waiting for an application. The creator still sees and agrees to exactly what is offered, and the money flow is the normal one.

## 2. Goals, non-goals, anti-goals

Goals
- A "Work with them again" action on a settled hire; an offer form pre-filled from the old campaign and fully editable.
- The creator accepts or declines one offer with the terms in front of them; accepting makes a normal hire waiting for payment.
- UGC rights terms are carried in the offer, and accepting is the creator's usage agreement (same record and rules as applying).
- Nothing about listing, browse, the creator directory, fees, escrow, review, disputes or ratings changes.

Non-goals (later, in this order of likelihood)
- Invite-only campaigns that several creators can apply to (Phase 2 "invitations"; revisit with real use).
- Offers to several creators at once, offers on pay-per-click hires, recurring work, negotiation rounds (a creator who wants a different price declines with a reason and the business sends a new offer).

Anti-goals: a path to hire that skips the creator's explicit acceptance; a second copy of money logic; a way to message or spam a creator outside the existing limits.

## 3. The flow

1. Business opens a settled hire (`accepted` or `auto_released`, fixed price, UGC or influencer, creator still active) and chooses "Work with them again".
2. The offer form opens pre-filled from the old campaign: brief, deliverables, price (at least 5,000 naira, whole naira), a delivery date (new, in the future), UGC rights terms when the old campaign was UGC, and an optional note to the creator (up to 500 characters). Contact details are refused in the brief and note, without a strike, like the rate card.
3. On send, the offer is stored as a frozen copy (editing or deleting the old campaign changes nothing) and the creator is notified.
4. The creator sees the offer on their requests page beside rate-card requests, with the full terms (UGC: the terms card and the agreement tick), and accepts or declines (reason of 2 to 200 characters optional).
5. Accepting creates, in one transaction: a hidden campaign (`source = 'rehire'`, same type as the old one, one place, status `in_progress`), its terms (UGC), the creator's application inserted already approved, the frozen usage agreement (UGC), and the hire in `awaiting_payment` with `pay_by` 48 hours out; the ids are stored on the offer.
6. The business pays from the hire's normal pay page. Unpaid after 48 hours it lapses like any hire and a new offer is needed.

Limits (copying the rate card): an offer lasts 5 days; one open offer per business and creator; at most 5 open per business; at most 3 sent to one creator and 10 in all in 24 hours; the business can withdraw while pending. Refused for a hidden, suspended or blocked creator, a suspended business or one out of standing; identity gates apply when identity checks are on. The creator does not need a marketplace listing, because a prior hire is the relationship.

## 4. Data and functions (names are proposals)

- Table `rehire_offers`: business, creator, source hire, frozen brief, deliverables (jsonb), price, deliver_by, note, campaign type and frozen UGC terms (jsonb), state `pending | accepted | declined | lapsed | withdrawn`, expires_at, decline reason, and after acceptance the campaign, application and engagement ids. No role writes it directly.
- Functions, all `security definer`, `search_path = ''`, each locking the offer row first: `send_rehire_offer()`, `accept_rehire_offer()`, `decline_rehire_offer()`, `withdraw_rehire_offer()`, `lapse_rehire_offers()` (called by the daily `review-deadlines` job and applied on read), `own_rehire_offers()` for the lists.
- `campaigns.source` check widens from `('campaign','rate_card')` to include `'rehire'`. Every place that treats `rate_card` as hidden or special must treat `rehire` the same: the business campaign list, the admin queue, `admin_platform_overview()`, `complete_finished_campaigns()`, the hire notices that say "send a new request" (reworded to "send a new offer"), and breadcrumbs and "back" links on the hire page. The builder lists these by searching for `rate_card` and `source = 'campaign'`.
- UGC acceptance writes the hidden campaign's `ugc_campaign_terms` and the `usage_agreements` row from the offer's frozen terms and satisfies the existing deferred trigger, so the agreement rules in the UGC design hold unchanged. `campaigns_ugc_shape_check` and the other UGC guards still apply.
- No change to `start_payment`, `record_card_payment`, `settle_*`, `approve_application`, `start_engagement`, `submit_work` or `apply_to_campaign`.

## 5. Notifications

`rehire_offer_received` (creator), `rehire_offer_accepted` (business, with the hire to pay for), `rehire_offer_declined` (business, with the reason if given), `rehire_offer_lapsed` (business), all emailed `always` like the rate card; never sent to the person who acted. Each needs a case in the bell words and the email words (a test fails otherwise).

## 6. Tests

pgTAP: state rules and grants/RLS (nobody writes or reads another pair's offers); limits; send refused for unsettled, refunded, per-click or blocked cases; accept makes exactly one hidden campaign, approved application, agreement (UGC) and engagement; the hidden campaign never appears in browse, counts or the business list; decline, withdraw and lapse change no money; the old campaign and old hire are untouched. Unit: the offer form rules and words. `scripts/money-race.mjs`: accept twice at once, accept against withdraw, accept against the daily lapse, and one business sending twice at once (each ends with one outcome and at most one hire). Browser check at 390px of the send form, the creator's offer page and both notices.

## 7. Approaches considered

1. **Direct offer, like the rate card (chosen).** Smallest change: the hire is made only on the creator's acceptance, and listing and browse are untouched.
2. **Invite-only campaign.** A real campaign visible only to invited creators who apply, the business then approving. Handles inviting several creators and negotiation, but needs new visibility rules in the listing and access functions. Deferred to Phase 2.
3. **Both, direct offer first.** What we do in practice: this design now, invite-only later if real use asks for it.

## 8. Left to the builder

Exact signatures and the jsonb shapes; the page layout of the offer form (reuse the campaign form fields where they fit; do not copy the whole builder); copy for the screens in the existing tone; skeletons for every new page; whether the creator's requests page lists offers and rate-card requests in one list (suggested) or two.
