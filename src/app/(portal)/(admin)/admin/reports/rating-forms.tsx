"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";

import {
  dismissRatingReportAction,
  hideRatingAction,
  unhideRatingAction,
  type RatingDecisionState,
} from "../actions";

// An admin's decisions on a reported or hidden rating. Each says why it was
// refused in place (the page isn't refreshed then), e.g. a rating another
// admin hid meanwhile: "It may already be hidden or shown."

const idle: RatingDecisionState = { status: "idle" };

/** "Nothing wrong: close" (with an optional note) and "Hide rating" (with a reason). */
export function RatingReportActions({
  reportId,
  ratingId,
}: {
  reportId: string;
  ratingId: string;
}) {
  const [dismissed, dismiss, dismissing] = useActionState(
    dismissRatingReportAction,
    idle,
  );
  const [hidden, hide, hiding] = useActionState(hideRatingAction, idle);

  return (
    <div className="mt-4 space-y-4">
      <form
        action={dismiss}
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        <input type="hidden" name="reportId" value={reportId} />
        <TextField
          id={`dismiss-note-${reportId}`}
          label="Note (optional, only admins see it)"
          name="note"
          maxLength={500}
          defaultValue={dismissed.values?.note}
          error={dismissed.errors?.note}
          className="flex-1"
        />
        <Button type="submit" variant="secondary" disabled={dismissing}>
          {dismissing ? "Closing…" : "Nothing wrong: close"}
        </Button>
      </form>
      <FormMessage status={dismissed.status} message={dismissed.message} />

      <form
        action={hide}
        className="flex flex-col gap-3 border-t border-hairline pt-4 sm:flex-row sm:items-end"
      >
        <input type="hidden" name="ratingId" value={ratingId} />
        <TextField
          id={`hide-rating-${reportId}`}
          label="Reason (both people see this)"
          name="reason"
          required
          minLength={3}
          maxLength={500}
          defaultValue={hidden.values?.reason}
          error={hidden.errors?.reason}
          className="flex-1"
        />
        <Button type="submit" disabled={hiding}>
          {hiding ? "Hiding…" : "Hide rating and close"}
        </Button>
      </form>
      <FormMessage status={hidden.status} message={hidden.message} />
    </div>
  );
}

/** "Show again", with a reason kept on record. */
export function UnhideRatingForm({ ratingId }: { ratingId: string }) {
  const [state, unhide, pending] = useActionState(unhideRatingAction, idle);
  return (
    <>
      <form
        action={unhide}
        className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        <input type="hidden" name="ratingId" value={ratingId} />
        <TextField
          id={`unhide-rating-${ratingId}`}
          label="Reason (kept on record; nobody is told)"
          name="reason"
          required
          minLength={3}
          maxLength={500}
          defaultValue={state.values?.reason}
          error={state.errors?.reason}
          className="flex-1"
        />
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Showing…" : "Show again"}
        </Button>
      </form>
      <FormMessage status={state.status} message={state.message} />
    </>
  );
}
