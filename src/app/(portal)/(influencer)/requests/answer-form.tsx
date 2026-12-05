"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";

import { answerRateRequestAction, type AnswerState } from "./actions";

/** Accept, or decline with a reason the brand will read (optional, up to 200 characters). */
export function AnswerForm({ requestId }: { requestId: string }) {
  const [state, formAction, pending] = useActionState<AnswerState, FormData>(
    answerRateRequestAction,
    { status: "idle" },
  );
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="requestId" value={requestId} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" name="intent" value="accept" disabled={pending}>
          Accept
        </Button>
      </div>
      <details className="group">
        <summary className="link inline-flex min-h-11 cursor-pointer items-center text-sm lg:min-h-8">
          Decline
        </summary>
        <div className="mt-2 space-y-3 rounded-card bg-canvas p-4 ring-1 ring-hairline">
          <label
            htmlFor={`reason-${requestId}`}
            className="block text-sm font-medium text-ink"
          >
            Reason (optional)
          </label>
          <textarea
            id={`reason-${requestId}`}
            name="reason"
            rows={3}
            maxLength={200}
            defaultValue={state.values?.reason}
            className="block w-full rounded-control border border-field bg-white px-4 py-3 text-base text-ink focus-visible:border-ink"
          />
          <p className="text-sm text-muted">
            The brand will see this. Keep phone numbers and emails out of it.
          </p>
          <Button
            type="submit"
            name="intent"
            value="decline"
            variant="secondary"
            size="sm"
            disabled={pending}
          >
            Decline request
          </Button>
        </div>
      </details>
      <FormMessage status={state.status} message={state.message} />
    </form>
  );
}
