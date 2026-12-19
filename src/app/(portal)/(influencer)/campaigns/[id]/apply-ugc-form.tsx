"use client";

import { useActionState } from "react";

import { IdentityRequired } from "@/components/identity/identity-required";
import { RightsSummary } from "@/components/ugc/rights-summary";
import { Button } from "@/components/ui/button";
import { TextAreaField, TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { MAX_NOTE_LENGTH } from "@/lib/applications";
import { creatorReceivesKobo } from "@/lib/campaign";
import { formatNaira, KOBO_PER_NAIRA } from "@/lib/money";
import {
  UGC_LICENCE_WORDS,
  UGC_MAX_SAMPLES,
  UGC_SAMPLE_CAPTION_MAX,
  type RightsTerms,
} from "@/lib/ugc";

import { applyUgcAction, type ApplyUgcState } from "./actions";

const ROWS = Array.from({ length: UGC_MAX_SAMPLES }, (_, i) => i);

/** One typed value of a repeated field, from the joined values an error sends back. */
const rowValue = (joined: string | undefined, row: number) =>
  (joined ?? "").split("\n")[row] ?? "";

/**
 * Apply to a UGC job: sample links, an optional price of your own, a short
 * pitch, and the tick that accepts the business's usage terms (shown here in
 * short, in full on the page above). The tick is checked on the server too.
 */
export function ApplyUgcForm({
  campaignId,
  campaignPriceKobo,
  terms,
  samplesRequired,
  identityRequired = false,
}: {
  campaignId: string;
  campaignPriceKobo: number;
  terms: RightsTerms;
  samplesRequired: boolean;
  identityRequired?: boolean;
}) {
  const [state, formAction, pending] = useActionState<ApplyUgcState, FormData>(
    applyUgcAction,
    { status: "idle" },
  );
  const values = state.values ?? {};
  const errors = state.errors ?? {};

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="campaignId" value={campaignId} />

      <fieldset
        aria-describedby={
          errors.samples ? "samples-error samples-hint" : "samples-hint"
        }
        className="space-y-4"
      >
        <legend className="font-semibold text-ink">
          Links to samples of your work{samplesRequired ? "" : " (optional)"}
        </legend>
        <p id="samples-hint" className="-mt-2 text-sm text-muted">
          {samplesRequired
            ? "Add at least one and up to 3 links the business can open."
            : "Add up to 3 links the business can open."}{" "}
          Use a post or a folder on Instagram, TikTok, YouTube, Google Drive or
          a similar site.
        </p>
        {ROWS.map((row) => (
          <div key={row} className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={`Sample ${row + 1}`}
              id={`sampleUrl-${row}`}
              name="sampleUrl"
              inputMode="url"
              autoComplete="off"
              placeholder="https://"
              defaultValue={rowValue(values.sampleUrl, row)}
              maxLength={500}
            />
            <TextField
              label={`Caption ${row + 1}`}
              id={`sampleCaption-${row}`}
              name="sampleCaption"
              autoComplete="off"
              placeholder="Optional"
              defaultValue={rowValue(values.sampleCaption, row)}
              maxLength={UGC_SAMPLE_CAPTION_MAX}
            />
          </div>
        ))}
        {errors.samples && (
          <p id="samples-error" className="text-sm font-medium text-danger">
            {errors.samples}
          </p>
        )}
      </fieldset>

      <TextField
        label="Your price (₦)"
        name="price"
        inputMode="numeric"
        defaultValue={
          values.price ??
          (campaignPriceKobo / KOBO_PER_NAIRA).toLocaleString("en-NG")
        }
        hint={`The job pays ${formatNaira(campaignPriceKobo)} (you’d receive ${formatNaira(creatorReceivesKobo(campaignPriceKobo))} after our 5% fee). Change it to propose your own price; the business decides.`}
        error={errors.price}
        className="max-w-xs"
      />

      <TextAreaField
        label="A short pitch"
        name="note"
        optional
        rows={3}
        maxLength={MAX_NOTE_LENGTH}
        defaultValue={values.note ?? ""}
        hint="Why you’re a good fit, or how you’d make it. Keep phone numbers and emails out: you’ll talk on Pitchype."
        error={errors.note}
      />

      <div className="space-y-3 rounded-card bg-canvas p-4 ring-1 ring-hairline">
        <p className="font-semibold text-ink">Usage terms</p>
        <RightsSummary terms={terms} />
        <p className="text-sm text-ink">{UGC_LICENCE_WORDS.creator}</p>
        <p className="text-sm text-muted">
          The full terms are in “What the business asks for”, above.
        </p>
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            name="agree"
            defaultChecked={values.agree === "on"}
            aria-required="true"
            aria-invalid={errors.agree ? true : undefined}
            aria-describedby={errors.agree ? "agree-error" : undefined}
            className="mt-1 size-5 shrink-0 accent-ink"
          />
          <span className="text-ink">
            I agree to the usage terms above. Ticking this records that I
            agreed, and when.
          </span>
        </label>
        {errors.agree && (
          <p id="agree-error" className="text-sm font-medium text-danger">
            {errors.agree}
          </p>
        )}
      </div>

      <FormMessage status={state.status} message={state.message} />
      {identityRequired ? (
        <IdentityRequired label="Apply to this job" size="lg" />
      ) : (
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Sending…" : "Apply to this job"}
        </Button>
      )}
    </form>
  );
}
