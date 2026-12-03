import { Handshake } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { CreatorPhoto } from "@/components/creators/creator-photo";
import { RequestsSkeleton } from "@/components/rate-card/requests-skeleton";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { requireRole } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/creator-profile";
import { listMyRateRequests, type RateRequest } from "@/lib/db/rate-card";
import { formatNaira } from "@/lib/money";
import {
  expiresInWords,
  hirePaymentState,
  requestTotals,
} from "@/lib/rate-card";

import { withdrawRateRequestAction } from "./actions";

export const metadata: Metadata = { title: "Requests" };

export default function BusinessRequestsPage() {
  return (
    <div className="max-w-3xl">
      <Suspense fallback={<RequestsSkeleton label="Loading your requests…" />}>
        <RequestsContent />
      </Suspense>
    </div>
  );
}

/** Where the request stands, in words, and what the brand can do next. */
function State({ request, now }: { request: RateRequest; now: Date }) {
  const name = request.counterpart.name;
  switch (request.status) {
    case "pending":
      return (
        <div className="space-y-2 text-sm">
          <p>
            <span className="font-medium text-ink">
              Waiting for {name} to answer
            </span>
            <span className="text-muted">
              {" "}
              · {expiresInWords(new Date(request.expiresAt), now)}
            </span>
          </p>
          <form action={withdrawRateRequestAction}>
            <input type="hidden" name="requestId" value={request.id} />
            <button
              type="submit"
              className="inline-flex min-h-11 items-center font-semibold text-ink underline underline-offset-4 lg:min-h-8"
            >
              Withdraw this request
            </button>
          </form>
        </div>
      );
    case "accepted": {
      const payment = hirePaymentState(request.hire, now);
      const hireLink = request.engagementId
        ? `/business/engagements/${request.engagementId}`
        : null;
      return (
        <div className="space-y-2 text-sm">
          <p className="font-medium text-ink">{name} accepted</p>
          {payment.kind === "pay" && hireLink && (
            <>
              <p className="text-muted">
                Pay within 48 hours, by {formatDateTime(payment.payBy)}, so the
                work can start. The money is held until you approve it.
              </p>
              <Link href={hireLink} className={buttonVariants({ size: "sm" })}>
                Pay now
              </Link>
            </>
          )}
          {payment.kind === "ended" && (
            <p className="text-muted">
              The 48 hours to pay ran out, so this hire was cancelled. Send a
              new request if you still want it.
            </p>
          )}
          {payment.kind === "cancelled" && (
            <p className="text-muted">This hire was cancelled.</p>
          )}
          {payment.kind === "paid" && hireLink && (
            <p>
              <span className="text-muted">Paid. </span>
              <Link href={hireLink} className="link">
                See the hire
              </Link>
            </p>
          )}
          {payment.kind === "unknown" && hireLink && (
            <Link href={hireLink} className="link">
              See the hire
            </Link>
          )}
        </div>
      );
    }
    case "declined":
      return (
        <p className="text-sm">
          <span className="font-medium text-ink">{name} declined</span>
          {request.declineReason && (
            <span className="text-muted"> · “{request.declineReason}”</span>
          )}
        </p>
      );
    case "lapsed":
      return (
        <p className="text-sm">
          <span className="font-medium text-ink">No answer</span>
          <span className="text-muted">
            {" "}
            · it ran out on {formatDate(request.expiresAt)}
          </span>
        </p>
      );
    default:
      return (
        <p className="text-sm">
          <span className="font-medium text-ink">You withdrew this</span>
        </p>
      );
  }
}

async function RequestsContent() {
  await requireRole("business");
  const requests = await listMyRateRequests();
  const now = new Date();

  return (
    <>
      <PageHeader
        title="Requests"
        lead="Requests you’ve sent from creators’ rate cards. Nothing is charged until a creator accepts and you pay."
      />

      {requests.length === 0 ? (
        <EmptyState
          icon={Handshake}
          tone="lilac"
          title="No requests yet"
          action={
            <Link href="/business/creators" className={buttonVariants()}>
              Find creators
            </Link>
          }
        >
          When a creator has a rate card, tap a price on their page to ask them
          for it. Your requests and their answers show here.
        </EmptyState>
      ) : (
        <SectionCard id="requests" title="Your requests">
          <ul className="divide-y divide-hairline">
            {requests.map((request) => {
              const { totalKobo } = requestTotals(
                request.unitPriceKobo,
                request.quantity,
              );
              return (
                <li key={request.id} className="space-y-3 px-4 py-4 sm:px-5">
                  <div className="flex items-start gap-3">
                    <CreatorPhoto
                      name={request.counterpart.name}
                      url={request.counterpart.photoUrl}
                      sizes="2.5rem"
                      className="size-10 shrink-0 rounded-full"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-ink">
                        {request.counterpart.handle ? (
                          <Link
                            href={`/creators/${request.counterpart.handle}`}
                            className="link"
                          >
                            {request.counterpart.name}
                          </Link>
                        ) : (
                          request.counterpart.name
                        )}
                      </p>
                      <p className="text-sm text-muted">{request.lineLabel}</p>
                    </div>
                    <p className="shrink-0 text-right">
                      <span className="block font-semibold text-ink tabular-nums">
                        {formatNaira(totalKobo)}
                      </span>
                      <span className="block text-xs text-muted">
                        with our fee
                      </span>
                    </p>
                  </div>
                  <p className="text-sm break-words whitespace-pre-line text-muted">
                    {request.brief}
                  </p>
                  <State request={request} now={now} />
                </li>
              );
            })}
          </ul>
        </SectionCard>
      )}
    </>
  );
}
