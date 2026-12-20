"use client";

import { useActionState } from "react";

import { RightsSummary } from "@/components/ugc/rights-summary";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
import { UGC_LICENCE_WORDS, type RightsTerms } from "@/lib/ugc";

import {
  acceptRehireOfferAction,
  declineRehireOfferAction,
  type AnswerOfferState,
} from "./actions";

/**
 * A creator's answer to a rehire offer. Accepting a content offer needs the
 * usage terms ticked, and the tick (never ticked to begin with) sits before
 * the Accept button; the database checks it too. Decline takes an optional
 * reason the business will read.
 */
export function OfferAnswer({
  offerId,
  terms,
}: {
  offerId: string;
  /** A content offer's rights, to be agreed to; null for an influencer offer. */
  terms: RightsTerms | null;
}) {
  const [acceptState, acceptAction, accepting] = useActionState<
    AnswerOfferState,
    FormData
  >(acceptRehireOfferAction, { status: "idle" });
  const [declineState, declineAction, declining] = useActionState<
    AnswerOfferState,
    FormData
  >(declineRehireOfferAction, { status: "idle" });
  const tickError = acceptState.errors?.accept_usage_terms;
  const pending = accepting || declining;

  return (
    <div className="space-y-4">
      <form action={acceptAction} className="space-y-4">
        <input type="hidden" name="offerId" value={offerId} />
        {terms && (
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
                name="accept_usage_terms"
                aria-required="true"
                aria-invalid={tickError ? true : undefined}
                aria-describedby={
                  tickError ? `agree-error-${offerId}` : undefined
                }
                className="mt-1 size-5 shrink-0 accent-ink"
              />
              <span className="text-ink">
                I agree to the usage terms above. Ticking this records that I
                agreed, and when.
              </span>
            </label>
            {tickError && (
              <p
                id={`agree-error-${offerId}`}
                className="text-sm font-medium text-danger"
              >
                {tickError}
              </p>
            )}
          </div>
        )}
        <FormMessage
          status={acceptState.status}
          message={acceptState.message}
        />
        <Button type="submit" size="lg" disabled={pending}>
          {accepting ? "Accepting…" : "Accept this offer"}
        </Button>
      </form>

      <form action={declineAction}>
        <input type="hidden" name="offerId" value={offerId} />
        <details className="group">
          <summary className="link inline-flex min-h-11 cursor-pointer items-center text-sm lg:min-h-8">
            Decline
          </summary>
          <div className="mt-2 space-y-3 rounded-card bg-canvas p-4 ring-1 ring-hairline">
            <label
              htmlFor={`reason-${offerId}`}
              className="block text-sm font-medium text-ink"
            >
              Reason (optional)
            </label>
            <textarea
              id={`reason-${offerId}`}
              name="reason"
              rows={3}
              maxLength={200}
              defaultValue={declineState.values?.reason}
              className="block w-full rounded-control border border-field bg-white px-4 py-3 text-base text-ink focus-visible:border-ink"
            />
            <p className="text-sm text-muted">
              The business will see this. Keep phone numbers and emails out of
              it.
            </p>
            <FormMessage
              status={declineState.status}
              message={declineState.message}
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              disabled={pending}
            >
              Decline offer
            </Button>
          </div>
        </details>
      </form>
    </div>
  );
}
