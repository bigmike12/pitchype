# Money corrections (2026-12-15)

Built on branch `social-connect`; migrations `20261215100000`, `20261215100100`; tests `supabase/tests/corrections.test.sql`, race scenarios 41–43 in `scripts/money-race.mjs`. Closes the "no correction/adjustment tool" release blocker in `2026-11-13-stage-6-money-design.md` §13 for the two cases below.

## Why

The ledger is append-only, so a wrong or changed fact is fixed by a reversing group (CLAUDE.md §6 rule 2). Nothing could post one. Two real situations needed it:

1. **Paystack reverses a transfer after it was marked `paid`.** `finish_payout()` ignores a `failed` after `paid` by design, so the creator's money was gone from the ledger while sitting back in our Paystack balance.
2. **A business asks for its wallet balance back to its bank.** CLAUDE.md §12 open item 9; an admin pays it by hand outside the app and the wallet and cash must both go down.

## Decisions (owner, 2026-12-15)

- **Typed corrections only.** No free-form "pick two accounts and an amount": one typo could move money anywhere. Each correction is a fixed-shape group that the function builds.
- **One admin, full audit trail.** The only admin account today means a second-approver step would block corrections. Instead every correction needs a reason (10–500 characters) and an outside reference (3–100 characters: the Paystack or bank reference), is stored append-only with who and when, and is shown on the corrections page, the ledger and the person's wallet.

## Behaviour

`reverse_paid_payout(payout, returned_kobo, reference, reason)`
- Payout must be `paid` and not already reversed. Its status stays `paid` (the enum and `finish_payout()` are untouched); `ledger_corrections` records the reversal.
- Group: `paystack +returned`, `creator_wallet −gross`, and `paystack_fees +(gross − returned)` when Paystack kept part of it. The creator always gets the whole gross debit back, because they never received it. `returned` must be between what the bank was sent (gross − our transfer cost) and the gross, so a typo cannot move the books by more than the transfer cost.
- Notifies the creator (`payout_reversed`, emailed always).

`pay_out_business_wallet(business, amount_kobo, reference, reason)`
- The business's wallet is checked under its `users` row lock (the lock every money function takes first), so a payout racing a card payment or a wallet spend cannot overdraw it.
- Group: `business_wallet +amount` (a liability going down), `paystack −amount`. Sending the money is not done here: the admin sends it first from the Paystack dashboard or the bank, then records it.
- Notifies the business (`wallet_paid_out`, emailed always).

Both: admin only (checked inside; the service key is refused), reference unique per kind case-insensitively (a repeat is `correction_reference_used`, never a second posting), lock order users row then payout, ledger event type `correction` (already allowed), `reason` on every ledger row of the group.

## Not built

- A second-approver step (add when there is a second admin).
- Booking a transfer-fee difference or a mismatched payment (the earlier "Not built" list); a new typed correction each, when a real case appears.
- Business withdrawals requested from the app (the admin still records the payout by hand).
- Seeing reversals on the creator's payout list: the payout still reads "paid"; the wallet row reads "Payout returned by the bank" and the creator is notified.
