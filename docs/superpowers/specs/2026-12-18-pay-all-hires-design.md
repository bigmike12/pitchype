# Pay for all hires (2026-12-18)

A business with several approved creators pays for each from its own pay page: one card payment per hire, each with its own checkout. This adds one card payment that funds several unpaid hires at once. It is the "pay for all approved creators" item from the pay-per-click follow-ups, and applies to fixed-price and per-click hires alike.

## What it must not change

- No existing money function changes. Every hire in a batch is funded by the existing `record_card_payment()`, so funding, stranding, the paid-more-or-less rules, the ledger groups and the fee snapshot are exactly the single-payment ones.
- Nothing is funded from a charge that doesn't cover the whole batch.
- A hire is funded at most once, whatever else is racing it.

## Decisions (mine; the owner can overrule)

1. **One charge per batch of 2 to 20 hires**, all the same business's, all `awaiting_payment` and inside their 48 hours. Fewer than 2 is just a normal payment; 20 keeps one transaction's locks and the list readable.
2. **Card only in v1.** A business with wallet money is refused (`wallet_has_balance`) and sent to pay hire by hire, where the wallet is applied first (§6.3). Splitting a wallet across hires would need a rule nobody has asked for.
3. **One batch row, one ordinary payment per hire.** `payments` rows keep their meaning (a hire's own total, fee and fee-notice time); `payments.batch_id` links them to `payment_batches` (reference `pit_bt_<32 hex>`, the card total). Starting a batch marks any other open payment on those hires `failed`, like `start_payment()` does, so the unique "one initiated payment per hire" rule holds.
4. **Under-payment records nothing.** A charge below the batch total raises `batch_underpaid`; the event key is not stored (the raise undoes it), so the right payment can still be recorded later. The webhook turns it into a `payment_needs_review` alert for an admin. It never funds some hires and not others.
5. **Over-payment** goes to the last hire's payment, which `record_card_payment()` already credits to the wallet.
6. **Paystack's fee** is shared by card amount (rounded down), the last hire taking the remainder, so each hire's share stays below its own business fee (§6.1 invariant) and the shares add up to the fee.
7. **A hire that can no longer be funded** (cancelled or lapsed while the business was at Paystack) is stranded, so its money goes to the wallet, while the others fund. The return page says which.
8. **One fee-notice tick** covers every hire; the time is stored on each payment.

## Lock order

The business's `users` row, then the hires in id order, then the batch, then each payment through `record_card_payment()`. Starting a batch takes the first two in the same order, so two overlapping batches, or a batch and a single payment, cannot deadlock or both win.

## Where it shows

- `/business/pay-all`: the unpaid hires, all ticked, one total, the fee tick box.
- `/business/pay-all/return`: asks Paystack (like the single return page), records through the same function as the webhook, then lists each hire as paid or in the wallet.
- The business home page gets a "Pay for all N hires at once" task, and the hiring board a "Pay for all N" header button, when two or more are waiting.
- The webhook routes `pit_bt_` references to the batch.

## Not built

Wallet use across a batch and a per-hire split if a whole batch charge is ever disputed (`docs/TODO.md`).

## Verified

pgTAP `pay_all_hires.test.sql` (37 assertions), unit tests for the confirm function and the webhook route, money-race scenarios 44 to 46. The pay-all page, home task and board button were rendered locally (desktop and 390px) with throwaway accounts. **Not run against Paystack.**
