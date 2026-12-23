"use client";

import { useActionState, useState } from "react";

import {
  sendRateRequestAction,
  type SendRequestState,
} from "@/app/(portal)/(business)/business/requests/actions";
import { DraftsField } from "@/components/drafts/drafts-field";
import type { RateLineData } from "@/components/hub/types";
import { Button } from "@/components/ui/button";
import {
  describedBy,
  FieldLabel,
  FieldMessages,
  SelectField,
} from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { BUSINESS_FEE_BPS, MIN_FEE_KOBO } from "@/lib/fees";
import { formatNaira } from "@/lib/money";
import {
  BRIEF_MAX,
  BRIEF_MIN,
  lineSummary,
  MAX_REQUEST_QUANTITY,
  requestTotals,
} from "@/lib/rate-card";
import { cn } from "@/lib/utils";

const QUANTITIES = Array.from({ length: MAX_REQUEST_QUANTITY }, (_, i) => ({
  value: String(i + 1),
  label: String(i + 1),
}));

/**
 * The brand's request: which line, how many, and what they want. The total is
 * worked out with the same sums the database uses when the creator accepts
 * (price plus the 5% business fee on top); nothing is charged until then.
 */
export function RequestForm({
  lines,
  selectedLineId,
  creatorName,
}: {
  lines: RateLineData[];
  selectedLineId?: string;
  creatorName: string;
}) {
  const [state, formAction, pending] = useActionState<
    SendRequestState,
    FormData
  >(sendRateRequestAction, { status: "idle" });
  const errors = state.errors ?? {};
  const [lineId, setLineId] = useState(
    state.values?.line ?? selectedLineId ?? lines[0]?.id ?? "",
  );
  const [quantity, setQuantity] = useState(state.values?.quantity ?? "1");
  const [brief, setBrief] = useState(state.values?.brief ?? "");

  const line = lines.find((l) => l.id === lineId) ?? lines[0];
  const count = Number(quantity) || 1;
  const totals = line ? requestTotals(line.priceKobo, count) : null;

  return (
    <form action={formAction} className="space-y-5">
      <fieldset>
        <legend className="text-base font-medium text-ink">
          What do you want from {creatorName}?
        </legend>
        <div className="mt-2 space-y-2">
          {lines.map((each) => (
            <label
              key={each.id}
              className={cn(
                "flex min-h-14 cursor-pointer items-center gap-3 rounded-control border px-4 py-3",
                each.id === line?.id
                  ? "border-ink bg-white"
                  : "border-field bg-white",
              )}
            >
              <input
                type="radio"
                name="line"
                value={each.id}
                checked={each.id === line?.id}
                onChange={() => setLineId(each.id)}
                className="size-5 accent-ink"
              />
              <span className="min-w-0 flex-1 font-medium text-ink">
                {lineSummary(each)}
              </span>
              <span className="font-semibold text-ink tabular-nums">
                {formatNaira(each.priceKobo)}
              </span>
            </label>
          ))}
        </div>
        {errors.line && (
          <p role="alert" className="mt-1.5 text-sm text-danger">
            {errors.line}
          </p>
        )}
      </fieldset>

      <SelectField
        id="request-quantity"
        label="How many?"
        name="quantity"
        placeholder="Choose"
        options={QUANTITIES}
        value={quantity}
        onValueChange={setQuantity}
        error={errors.quantity}
        className="max-w-40"
      />

      <div>
        <FieldLabel
          htmlFor="request-brief"
          aside={
            <span
              className={cn(
                brief.length > BRIEF_MAX ? "text-danger" : "text-muted",
              )}
            >
              {brief.length}/{BRIEF_MAX}
            </span>
          }
        >
          What should they make?
        </FieldLabel>
        <textarea
          id="request-brief"
          name="brief"
          rows={5}
          maxLength={BRIEF_MAX}
          value={brief}
          onChange={(event) => setBrief(event.target.value)}
          aria-invalid={errors.brief ? true : undefined}
          aria-describedby={describedBy("request-brief", "hint", errors.brief)}
          className={cn(
            "mt-2 block w-full rounded-control border bg-white px-4 py-3 text-base text-ink focus-visible:border-ink",
            errors.brief ? "border-danger" : "border-field",
          )}
        />
        <FieldMessages
          id="request-brief"
          hint={`At least ${BRIEF_MIN} characters: what to post, the message, any must-haves. No phone numbers, emails or links to other apps.`}
          error={errors.brief}
        />
      </div>

      {/* Keyed by the tick that came back with a refusal: a form action resets the
          form, and a checkbox that keeps its old state would show unticked. */}
      <DraftsField
        key={state.values?.draftsRequired ?? "off"}
        defaultChecked={state.values?.draftsRequired === "on"}
      />

      {totals && (
        <dl className="space-y-1.5 rounded-card bg-canvas p-4 text-sm ring-1 ring-hairline">
          <div className="flex justify-between gap-4">
            <dt className="text-muted">
              {count} × {line ? formatNaira(line.priceKobo) : ""}
            </dt>
            <dd className="text-ink tabular-nums">
              {formatNaira(totals.subtotalKobo)}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted">
              Pitchype fee ({BUSINESS_FEE_BPS / 100}%, at least{" "}
              {formatNaira(MIN_FEE_KOBO)})
            </dt>
            <dd className="text-ink tabular-nums">
              {formatNaira(totals.businessFeeKobo)}
            </dd>
          </div>
          <div className="flex justify-between gap-4 border-t border-hairline pt-2 text-base font-semibold">
            <dt className="text-ink">Total if they accept</dt>
            <dd className="text-ink tabular-nums">
              {formatNaira(totals.totalKobo)}
            </dd>
          </div>
        </dl>
      )}
      <p className="text-sm text-muted">
        You pay only after they accept, and the money is held until you approve
        the work. If {creatorName} doesn’t answer in 5 days, the request closes
        and you pay nothing.
      </p>

      <FormMessage status={state.status} message={state.message} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Sending…" : "Send request"}
      </Button>
    </form>
  );
}
