"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { kindLabel, type DeliverableKind } from "@/lib/campaign";
import { PLATFORM_RULES, type Platform } from "@/lib/creator-profile";
import { KOBO_PER_NAIRA } from "@/lib/money";
import { DEFAULT_TURNAROUND_DAYS, NOTE_MAX } from "@/lib/rate-card";
import { cn } from "@/lib/utils";

import { saveRateLineAction, type RateLineState } from "./rate-card-actions";

type Values = { price: string; turnaround: string; note: string };

/** Price, days to deliver and a short note: the same three fields to add or edit. */
function LineFields({
  idPrefix,
  state,
  initial,
}: {
  idPrefix: string;
  state: RateLineState;
  initial: Values;
}) {
  const values = { ...initial, ...state.values };
  const errors = state.errors ?? {};
  const [noteLength, setNoteLength] = useState((values.note ?? "").length);
  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          id={`${idPrefix}-price`}
          label="Price (₦)"
          name="price"
          inputMode="numeric"
          placeholder="40,000"
          hint="From ₦5,000 to ₦1,000,000, per one."
          defaultValue={values.price}
          error={errors.price}
        />
        <TextField
          id={`${idPrefix}-turnaround`}
          label="Days to deliver"
          name="turnaround"
          inputMode="numeric"
          hint="Counted from when the brand has paid."
          defaultValue={values.turnaround}
          error={errors.turnaround}
        />
      </div>
      <div>
        <TextField
          id={`${idPrefix}-note`}
          label="Note (optional)"
          name="note"
          maxLength={NOTE_MAX}
          hint="What’s included, in a line. No phone numbers or emails."
          defaultValue={values.note}
          error={errors.note}
          labelAside={
            <span
              className={cn(
                noteLength > NOTE_MAX ? "text-danger" : "text-muted",
              )}
            >
              {noteLength}/{NOTE_MAX}
            </span>
          }
          onChange={(event) => setNoteLength(event.target.value.length)}
        />
      </div>
    </>
  );
}

/**
 * Adds a line. `open` is every platform and kind the creator can still offer
 * (their accounts, minus the prices they've already set); the platform and
 * kind lists only show those, so a duplicate can't be picked.
 */
export function AddRateLineForm({
  open,
  lineCount,
}: {
  open: { platform: Platform; kind: DeliverableKind }[];
  lineCount: number;
}) {
  const [state, formAction, pending] = useActionState<RateLineState, FormData>(
    saveRateLineAction,
    { status: "idle" },
  );
  const platforms = [...new Set(open.map((o) => o.platform))];
  const [picked, setPicked] = useState<string>(platforms[0] ?? "");
  // A platform whose last kind was just added drops out of the list: fall back
  // to the first one still open rather than keep showing the old choice.
  const platform = (platforms as string[]).includes(picked)
    ? (picked as Platform)
    : platforms[0];
  const kinds = open.filter((o) => o.platform === platform).map((o) => o.kind);
  const [pickedKind, setPickedKind] = useState("");
  const kind = (kinds as string[]).includes(pickedKind) ? pickedKind : kinds[0];

  return (
    <form action={formAction} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          id="rate-platform"
          label="Platform"
          name="platform"
          placeholder="Choose an account"
          options={platforms.map((p) => ({
            value: p,
            label: PLATFORM_RULES[p].label,
          }))}
          value={platform}
          onChange={(event) => setPicked(event.target.value)}
          error={state.errors?.platform}
        />
        <SelectField
          id="rate-kind"
          label="What you offer"
          name="kind"
          placeholder="Choose"
          options={kinds.map((k) => ({
            value: k,
            label: capitalise(kindLabel(k)),
          }))}
          value={kind}
          onChange={(event) => setPickedKind(event.target.value)}
          error={state.errors?.kind}
        />
      </div>
      {/* Remounted when the card grows, so the next line starts blank. */}
      <LineFields
        key={lineCount}
        idPrefix="rate-new"
        state={state}
        initial={{
          price: "",
          turnaround: String(DEFAULT_TURNAROUND_DAYS),
          note: "",
        }}
      />
      <FormMessage status={state.status} message={state.message} />
      <Button type="submit" disabled={pending}>
        {pending ? "Adding…" : "Add to my rate card"}
      </Button>
    </form>
  );
}

/** Changes a line's price, days and note; its platform and kind stay as they are. */
export function EditRateLineForm({
  line,
}: {
  line: {
    id: string;
    platform: Platform;
    kind: DeliverableKind;
    priceKobo: number;
    turnaroundDays: number;
    note: string | null;
  };
}) {
  const [state, formAction, pending] = useActionState<RateLineState, FormData>(
    saveRateLineAction,
    { status: "idle" },
  );
  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="id" value={line.id} />
      <input type="hidden" name="platform" value={line.platform} />
      <input type="hidden" name="kind" value={line.kind} />
      <LineFields
        idPrefix={`rate-${line.id}`}
        state={state}
        initial={{
          price: (line.priceKobo / KOBO_PER_NAIRA).toLocaleString("en-NG"),
          turnaround: String(line.turnaroundDays),
          note: line.note ?? "",
        }}
      />
      <FormMessage status={state.status} message={state.message} />
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Save changes"}
      </Button>
    </form>
  );
}

function capitalise(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}
