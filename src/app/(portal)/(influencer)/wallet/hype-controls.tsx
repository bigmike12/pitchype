"use client";

import { useActionState, useId, useRef, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
import { earlyReleaseLine } from "@/lib/hype-wallet";
import { formatNaira } from "@/lib/money";

import {
  clearDebtAction,
  releaseEarlyAction,
  type HypeMoneyState,
} from "./actions";

type Action = () => Promise<HypeMoneyState>;

/**
 * A button that opens a confirmation with the exact amounts, then runs the
 * action. The answer shows beside the button once the dialog closes.
 */
function ConfirmControl({
  label,
  title,
  confirmLabel,
  action,
  children,
}: {
  label: string;
  title: string;
  confirmLabel: string;
  action: Action;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [state, formAction, pending] = useActionState<HypeMoneyState>(
    async () => {
      const next = await action();
      dialogRef.current?.close();
      return next;
    },
    { status: "idle" },
  );

  return (
    <div className="space-y-3">
      <Button
        type="button"
        variant="secondary"
        onClick={() => dialogRef.current?.showModal()}
      >
        {label}
      </Button>
      <FormMessage status={state.status} message={state.message} />
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-card bg-canvas p-6 text-body backdrop:bg-ink/40"
      >
        <h2 id={titleId} className="text-display-md">
          {title}
        </h2>
        <div className="mt-3">{children}</div>
        <form action={formAction} className="mt-5 flex flex-wrap gap-3">
          <Button type="submit" disabled={pending}>
            {pending ? "One moment…" : confirmLabel}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => dialogRef.current?.close()}
          >
            Cancel
          </Button>
        </form>
      </dialog>
    </div>
  );
}

function Amounts({ rows }: { rows: [string, number, boolean?][] }) {
  return (
    <dl className="divide-y divide-hairline text-sm">
      {rows.map(([label, kobo, total]) => (
        <div
          key={label}
          className={
            total
              ? "flex justify-between gap-4 py-2 font-semibold text-ink"
              : "flex justify-between gap-4 py-2"
          }
        >
          <dt>{label}</dt>
          <dd className="tabular-nums">{formatNaira(kobo)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** "₦H is on hold. Release it now for ₦E", with the fee shown before confirming. */
export function EarlyReleaseControl({
  heldKobo,
  feeKobo,
  releasedKobo,
}: {
  heldKobo: number;
  feeKobo: number;
  releasedKobo: number;
}) {
  return (
    <div className="space-y-3">
      <p>{earlyReleaseLine({ heldKobo, releasedKobo })}</p>
      <ConfirmControl
        label="Release it now"
        title="Release your Hypes now?"
        confirmLabel={`Release ${formatNaira(releasedKobo)}`}
        action={releaseEarlyAction.bind(null, heldKobo)}
      >
        <Amounts
          rows={[
            ["On hold", heldKobo],
            ["Our early-release fee", feeKobo],
            ["Into your balance now", releasedKobo, true],
          ]}
        />
        <p className="mt-3 text-sm">
          Or wait and get the full amount when each hold ends, free.
        </p>
      </ConfirmControl>
    </div>
  );
}

/** "Clear it from my balance": pays what the wallet can of the debt. */
export function ClearDebtControl({
  debtKobo,
  balanceKobo,
}: {
  debtKobo: number;
  balanceKobo: number;
}) {
  const paying = Math.min(debtKobo, Math.max(balanceKobo, 0));
  if (paying === 0) {
    return (
      <p className="text-sm">The next Hype that clears pays this off first.</p>
    );
  }
  return (
    <ConfirmControl
      label="Clear it from my balance"
      title="Pay what you owe?"
      confirmLabel={`Pay ${formatNaira(paying)}`}
      action={clearDebtAction}
    >
      <Amounts
        rows={[
          ["You owe", debtKobo],
          ["Paid from your balance", paying],
          ["Still owed after", debtKobo - paying, true],
        ]}
      />
    </ConfirmControl>
  );
}
