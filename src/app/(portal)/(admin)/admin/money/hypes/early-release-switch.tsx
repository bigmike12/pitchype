"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";

import { setEarlyReleaseBlockAction, type EarlyReleaseState } from "./actions";

/** Turns one creator's early release off (with a reason) or back on. */
export function EarlyReleaseSwitch({
  creatorId,
  blocked,
}: {
  creatorId: string;
  blocked: boolean;
}) {
  const [state, formAction, pending] = useActionState<
    EarlyReleaseState,
    FormData
  >(setEarlyReleaseBlockAction, { status: "idle" });

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="creatorId" value={creatorId} />
      <input type="hidden" name="blocked" value={blocked ? "false" : "true"} />
      {!blocked && (
        <TextField
          compact
          label="Why turn it off"
          name="reason"
          required
          minLength={3}
          maxLength={500}
          hint="3 to 500 characters. Kept on the creator’s record."
        />
      )}
      <FormMessage status={state.status} message={state.message} />
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending
          ? "One moment…"
          : blocked
            ? "Turn early release back on"
            : "Turn early release off"}
      </Button>
    </form>
  );
}
