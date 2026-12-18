"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
import { feeExample } from "@/lib/fees";
import { formatDateTime } from "@/lib/creator-profile";
import { formatNaira } from "@/lib/money";

import { payAllAction, type PayAllState } from "./actions";

export type PayableHire = {
  id: string;
  campaignTitle: string;
  creatorName: string;
  agreedPriceKobo: number;
  payBy: string;
};

const MIN_HIRES = 2;
const MAX_HIRES = 20;

/**
 * The hires to pay together, all ticked to begin with, and the one total.
 * The total is only a preview: the database works the amounts out again from
 * each hire, and the fee tick box is checked again on the server.
 */
export function PayAllForm({ hires }: { hires: PayableHire[] }) {
  const [state, formAction, pending] = useActionState<PayAllState, FormData>(
    payAllAction,
    { status: "idle" },
  );
  const [chosen, setChosen] = useState<Set<string>>(
    () => new Set(hires.slice(0, MAX_HIRES).map((h) => h.id)),
  );

  const totalKobo = hires
    .filter((h) => chosen.has(h.id))
    .reduce(
      (sum, h) => sum + feeExample(h.agreedPriceKobo).businessPaysKobo,
      0,
    );
  const count = chosen.size;
  const sizeOk = count >= MIN_HIRES && count <= MAX_HIRES;

  function toggle(id: string) {
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <form action={formAction} className="space-y-4">
      <ul className="divide-y divide-hairline rounded-card panel">
        {hires.map((hire) => {
          const fees = feeExample(hire.agreedPriceKobo);
          return (
            <li key={hire.id}>
              <label className="flex cursor-pointer items-start gap-3 p-4">
                <input
                  type="checkbox"
                  name="engagementId"
                  value={hire.id}
                  checked={chosen.has(hire.id)}
                  onChange={() => toggle(hire.id)}
                  className="mt-1 size-5 accent-ink"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink">
                    {hire.creatorName}
                  </span>
                  <span className="block text-sm">
                    “{hire.campaignTitle}” · pay by {formatDateTime(hire.payBy)}
                  </span>
                </span>
                <span className="text-right tabular-nums">
                  <span className="block font-semibold text-ink">
                    {formatNaira(fees.businessPaysKobo)}
                  </span>
                  <span className="block text-sm">
                    {formatNaira(fees.agreedPriceKobo)} + fee
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      <label className="flex cursor-pointer items-start gap-3 rounded-card panel p-4">
        <input
          type="checkbox"
          name="feeNoticeSeen"
          required
          className="mt-1 size-5 accent-ink"
        />
        <span className="text-ink">
          I understand Pitchype’s fee isn’t refundable if I cancel after paying.
          For per-click hires, we keep 5% of what’s spent, at least ₦500 or the
          card charge.
        </span>
      </label>

      <FormMessage status={state.status} message={state.message} />
      <Button type="submit" size="lg" disabled={pending || !sizeOk}>
        {pending
          ? "One moment…"
          : sizeOk
            ? `Pay ${formatNaira(totalKobo)} by card for ${count} hires`
            : `Choose ${MIN_HIRES} to ${MAX_HIRES} hires`}
      </Button>
    </form>
  );
}
