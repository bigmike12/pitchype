"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";

import { resolveAlertAction, type ResolveAlertState } from "./actions";

/** Closes an alert with a note on what was found or done. */
export function ResolveAlertForm({ alertId }: { alertId: string }) {
  const [state, action, pending] = useActionState<ResolveAlertState, FormData>(
    resolveAlertAction,
    { status: "idle" },
  );
  if (state.status === "success") {
    return <FormMessage status="success" message={state.message} />;
  }
  return (
    <form action={action} className="max-w-md space-y-3">
      <input type="hidden" name="alertId" value={alertId} />
      <TextAreaField
        id={`resolve-${alertId}-note`}
        label="What you found or did"
        name="note"
        rows={2}
        maxLength={500}
        defaultValue={state.values?.note ?? ""}
        hint="Kept with the alert as the record. 3 to 500 characters."
        error={state.errors?.note}
      />
      {state.status === "error" && state.message && (
        <FormMessage status="error" message={state.message} />
      )}
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Resolve"}
      </Button>
    </form>
  );
}
