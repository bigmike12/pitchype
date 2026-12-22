"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import type { FormState } from "@/lib/form-data";

export type RemoveAttachment = (
  previous: FormState<"reason">,
  form: FormData,
) => Promise<FormState<"reason">>;

/**
 * An admin's "Remove" for one attachment: a disclosure with the reason the
 * business will see. Once it's removed the page refreshes without the item.
 */
export function RemoveAttachmentForm({
  action,
  what,
  id,
  name,
  showName = false,
  reasonLabel = "Reason the business sees",
}: {
  action: RemoveAttachment;
  what: "file" | "link";
  id: string;
  /** What is being removed ("PDF", "image 2", "link 1"), for screen readers. */
  name: string;
  /** Say it on screen too, where the control isn't next to the item. */
  showName?: boolean;
  reasonLabel?: string;
}) {
  const [state, formAction, pending] = useActionState(action, {
    status: "idle",
  });

  return (
    <details className="mt-2">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-danger underline-offset-4 hover:underline lg:min-h-8">
        {/* One inline run: a flex item would drop the space before the name. */}
        <span>
          Remove
          <span className={showName ? undefined : "sr-only"}> {name}</span>
        </span>
      </summary>
      <form action={formAction} className="mt-2 max-w-md space-y-3">
        <input type="hidden" name="what" value={what} />
        <input type="hidden" name="id" value={id} />
        <TextField
          id={`remove-reason-${id}`}
          label={reasonLabel}
          name="reason"
          required
          minLength={2}
          maxLength={200}
          defaultValue={state.values?.reason}
          error={state.errors?.reason}
        />
        <FormMessage status={state.status} message={state.message} />
        <Button type="submit" variant="secondary" size="sm" disabled={pending}>
          {pending ? "Removing…" : "Remove"}
        </Button>
      </form>
    </details>
  );
}
