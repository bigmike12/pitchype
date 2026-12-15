"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { TextAreaField, TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { formatNaira } from "@/lib/money";

import {
  payOutWalletAction,
  reversePayoutAction,
  type ReversePayoutState,
  type WalletPayoutState,
} from "./actions";

// Both forms sit in a disclosure so nothing is posted by a stray click, and
// both end in a "checked this" box. The server checks everything again.

const nairaInput = (kobo: number) => String(kobo / 100);

function Confirm({ error }: { error?: string }) {
  return (
    <div>
      <label className="flex cursor-pointer items-start gap-3 rounded-card panel p-4">
        <input
          type="checkbox"
          name="confirm"
          required
          className="mt-1 size-5 accent-ink"
        />
        <span className="text-ink">
          I’ve checked this against Paystack or the bank. It can’t be undone.
        </span>
      </label>
      {error && (
        <p className="mt-1.5 text-sm font-medium text-danger">{error}</p>
      )}
    </div>
  );
}

const SUMMARY_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center rounded-control border border-hairline-strong bg-surface px-5 text-[0.9375rem] font-semibold text-ink shadow-card";

/** Paystack reversed a transfer that was marked paid: put the money back in the creator's wallet. */
export function ReversePayoutForm({
  payoutId,
  amountKobo,
  transferFeeKobo,
}: {
  payoutId: string;
  amountKobo: number;
  transferFeeKobo: number;
}) {
  const [state, action, pending] = useActionState<ReversePayoutState, FormData>(
    reversePayoutAction,
    { status: "idle" },
  );
  const idFor = (name: string) => `reverse-${payoutId}-${name}`;
  if (state.status === "success") {
    return <FormMessage status="success" message={state.message} />;
  }
  return (
    <details>
      <summary className={SUMMARY_CLASS}>Record a reversal</summary>
      <form action={action} className="mt-3 max-w-md space-y-4">
        <input type="hidden" name="payoutId" value={payoutId} />
        <TextField
          id={idFor("amount")}
          label="What Paystack gave back (₦)"
          name="amount"
          inputMode="numeric"
          autoComplete="off"
          defaultValue={state.values?.amount ?? nairaInput(amountKobo)}
          hint={`The creator gets the whole ${formatNaira(amountKobo)} back. If Paystack kept the ${formatNaira(transferFeeKobo)} transfer cost, enter ${formatNaira(amountKobo - transferFeeKobo)}: we absorb the difference.`}
          error={state.errors?.amount}
        />
        <TextField
          id={idFor("reference")}
          label="Paystack reference of the reversal"
          name="reference"
          autoComplete="off"
          maxLength={100}
          defaultValue={state.values?.reference}
          hint="From the Paystack dashboard. One reference backs one correction."
          error={state.errors?.reference}
        />
        <TextAreaField
          id={idFor("reason")}
          label="Reason (kept on the record)"
          name="reason"
          required
          maxLength={500}
          rows={3}
          defaultValue={state.values?.reason}
          error={state.errors?.reason}
        />
        <Confirm error={state.errors?.confirm} />
        <FormMessage status={state.status} message={state.message} />
        <Button type="submit" disabled={pending}>
          {pending ? "Recording…" : "Put the money back in the wallet"}
        </Button>
      </form>
    </details>
  );
}

/** An admin sent a business's wallet balance to its bank by hand: take it off the wallet. */
export function PayOutWalletForm({
  businessId,
  balanceKobo,
}: {
  businessId: string;
  balanceKobo: number;
}) {
  const [state, action, pending] = useActionState<WalletPayoutState, FormData>(
    payOutWalletAction,
    { status: "idle" },
  );
  const idFor = (name: string) => `wallet-${businessId}-${name}`;
  if (state.status === "success") {
    return <FormMessage status="success" message={state.message} />;
  }
  return (
    <details>
      <summary className={SUMMARY_CLASS}>Record a payout</summary>
      <form action={action} className="mt-3 max-w-md space-y-4">
        <input type="hidden" name="businessId" value={businessId} />
        <p className="text-sm text-muted">
          Send the money first, from the Paystack dashboard or your bank, then
          record it here. This only takes it off the wallet; it doesn’t send
          anything.
        </p>
        <TextField
          id={idFor("amount")}
          label="Amount sent (₦)"
          name="amount"
          inputMode="numeric"
          autoComplete="off"
          defaultValue={state.values?.amount ?? nairaInput(balanceKobo)}
          hint={`The wallet holds ${formatNaira(balanceKobo)}.`}
          error={state.errors?.amount}
        />
        <TextField
          id={idFor("reference")}
          label="Transfer reference"
          name="reference"
          autoComplete="off"
          maxLength={100}
          defaultValue={state.values?.reference}
          hint="From Paystack or the bank. One reference backs one payout."
          error={state.errors?.reference}
        />
        <TextAreaField
          id={idFor("reason")}
          label="Reason (kept on the record)"
          name="reason"
          required
          maxLength={500}
          rows={3}
          defaultValue={state.values?.reason}
          error={state.errors?.reason}
        />
        <Confirm error={state.errors?.confirm} />
        <FormMessage status={state.status} message={state.message} />
        <Button type="submit" disabled={pending}>
          {pending ? "Recording…" : "Take it off the wallet"}
        </Button>
      </form>
    </details>
  );
}
