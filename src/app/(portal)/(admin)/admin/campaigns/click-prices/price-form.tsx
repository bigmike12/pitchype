"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";

import { saveClickPriceAction, type ClickPriceState } from "./actions";

/**
 * The minimum and suggested price for one niche (or "general"), or, with
 * `choices`, for a niche picked in the form.
 */
export function PriceForm({
  niche,
  name,
  min,
  suggested,
  choices,
}: {
  niche?: string;
  /** The niche's name, so each Save button says which price it saves. */
  name?: string;
  min?: string;
  suggested?: string;
  choices?: { value: string; label: string }[];
}) {
  const [state, formAction, pending] = useActionState<
    ClickPriceState,
    FormData
  >(saveClickPriceAction, { status: "idle" });
  const id = niche ?? "new";
  return (
    <form action={formAction} className="space-y-3">
      {choices ? (
        <SelectField
          label="Niche"
          name="niche"
          id={`niche-${id}`}
          placeholder="Choose a niche"
          options={choices}
          defaultValue={state.values?.niche ?? ""}
          className="max-w-xs"
        />
      ) : (
        <input type="hidden" name="niche" value={niche} />
      )}
      <div className="flex flex-wrap items-end gap-3">
        <TextField
          label="Lowest (₦)"
          name="min"
          id={`min-${id}`}
          inputMode="numeric"
          defaultValue={state.values?.min ?? min}
          className="w-32"
        />
        <TextField
          label="Suggested (₦)"
          name="suggested"
          id={`suggested-${id}`}
          inputMode="numeric"
          defaultValue={state.values?.suggested ?? suggested}
          className="w-32"
        />
        <Button type="submit" variant="secondary" disabled={pending}>
          {choices ? "Add price" : "Save"}
          {name && <span className="sr-only"> {name}</span>}
        </Button>
      </div>
      <FormMessage status={state.status} message={state.message} />
    </form>
  );
}
