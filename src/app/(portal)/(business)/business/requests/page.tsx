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
import { formatDay } from "@/lib/campaign";
import { formatDate, formatDateTime } from "@/lib/creator-profile";
import { listMyRateRequests, type RateRequest } from "@/lib/db/rate-card";
import { myRehireOffers, type RehireOffer } from "@/lib/db/rehire";
import { formatNaira } from "@/lib/money";
import {
  expiresInWords,
  hirePaymentState,
  requestTotals,
} from "@/lib/rate-card";
import { rehireFeePreview, rehireOfferWords } from "@/lib/rehire";

import {
  withdrawRateRequestAction,
  withdrawRehireOfferAction,
} from "./actions";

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

/** What an accepted request or offer has become: a hire waiting for payment, or what happened to it. */
function AcceptedLines({
  name,
  engagementId,
  hire,
  now,
  again,
}: {
  name: string;
  engagementId: string | null;
  hire: { status: string; payBy: string } | null;
  now: Date;
  /** What to do if the hire is gone ("Send a new request if you still want it."). */
  again: string;
}) {
  const payment = hirePaymentState(hire, now);
  const hireLink = engagementId
    ? `/business/engagements/${engagementId}`
    : null;
  return (
    <div className="space-y-2 text-sm">
      <p className="font-medium text-ink">{name} accepted</p>
      {payment.kind === "pay" && hireLink && (
        <>
          <p className="text-muted">
            Pay within 48 hours, by {formatDateTime(payment.payBy)}, so the work
            can start. The money is held until you approve it.
          </p>
          <Link href={hireLink} className={buttonVariants({ size: "sm" })}>
            Pay now
          </Link>
        </>
      )}
      {payment.kind === "ended" && (
        <p className="text-muted">
          The 48 hours to pay ran out, so this hire was cancelled. {again}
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
    case "accepted":
      return (
        <AcceptedLines
          name={name}
          engagementId={request.engagementId}
          hire={request.hire}
          now={now}
          again="Send a new request if you still want it."
        />
      );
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

/** Where an offer stands, in words, and what the business can do next. */
function OfferState({ offer, now }: { offer: RehireOffer; now: Date }) {
  const name = offer.counterpart.name;
  const expiresAt = new Date(offer.expiresAt);
  switch (offer.status) {
    case "pending": {
      const words = rehireOfferWords("pending", expiresAt, now);
      // A pending offer past its time is shown as run out until the daily job
      // catches up; there is nothing left to withdraw.
      if (expiresAt.getTime() <= now.getTime()) {
        return (
          <p className="text-sm">
            <span className="font-medium text-ink">{words}</span>
            <span className="text-muted">
              {" "}
              · send a new offer if you still want it
            </span>
          </p>
        );
      }
      return (
        <div className="space-y-2 text-sm">
          <p>
            <span className="font-medium text-ink">Pending</span>
            <span className="text-muted"> · {words}</span>
          </p>
          <form action={withdrawRehireOfferAction}>
            <input type="hidden" name="offerId" value={offer.id} />
            <button
              type="submit"
              className="inline-flex min-h-11 items-center font-semibold text-ink underline underline-offset-4 lg:min-h-8"
            >
              Withdraw this offer
            </button>
          </form>
        </div>
      );
    }
    case "accepted":
      return (
        <AcceptedLines
          name={name}
          engagementId={offer.engagementId}
          hire={offer.hire}
          now={now}
          again="Send a new offer if you still want it."
        />
      );
    case "declined":
      return (
        <p className="text-sm">
          <span className="font-medium text-ink">
            {name} {rehireOfferWords("declined", expiresAt, now).toLowerCase()}
          </span>
          {offer.declineReason && (
            <span className="text-muted"> · “{offer.declineReason}”</span>
          )}
        </p>
      );
    case "lapsed":
      return (
        <p className="text-sm">
          <span className="font-medium text-ink">
            {rehireOfferWords("lapsed", expiresAt, now)}
          </span>
          <span className="text-muted">
            {" "}
            · no answer by {formatDate(offer.expiresAt)}
          </span>
        </p>
      );
    case "withdrawn":
      return (
        <p className="text-sm font-medium text-ink">You withdrew this offer</p>
      );
  }
}

async function RequestsContent() {
  await requireRole("business");
  const [requests, offers] = await Promise.all([
    listMyRateRequests(),
    myRehireOffers(),
  ]);
  const now = new Date();

  return (
    <>
      <PageHeader
        title="Requests"
        lead="Requests from creators’ rate cards, and offers to creators you’ve worked with. Nothing is charged until a creator accepts and you pay."
      />

      {offers.length > 0 && (
        <SectionCard
          id="offers-title"
          anchor="offers"
          title="Your offers"
          className="mb-4"
        >
          <ul className="divide-y divide-hairline">
            {offers.map((offer) => (
              <li key={offer.id} className="space-y-3 px-4 py-4 sm:px-5">
                <div className="flex items-start gap-3">
                  <CreatorPhoto
                    name={offer.counterpart.name}
                    url={offer.counterpart.photoUrl}
                    sizes="2.5rem"
                    className="size-10 shrink-0 rounded-full"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-ink">
                      {offer.counterpart.handle ? (
                        <Link
                          href={`/creators/${offer.counterpart.handle}`}
                          className="link"
                        >
                          {offer.counterpart.name}
                        </Link>
                      ) : (
                        offer.counterpart.name
                      )}
                    </p>
                    <p className="text-sm break-words text-ink">
                      {offer.title}
                    </p>
                    <p className="text-sm text-muted">
                      Due {formatDay(offer.deliverBy)}
                    </p>
                  </div>
                  <p className="shrink-0 text-right">
                    <span className="block font-semibold text-ink tabular-nums">
                      {formatNaira(offer.priceKobo)}
                    </span>
                    <span className="block text-xs text-muted">
                      {formatNaira(
                        rehireFeePreview(offer.priceKobo).businessPaysKobo,
                      )}{" "}
                      with our fee
                    </span>
                  </p>
                </div>
                <OfferState offer={offer} now={now} />
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {requests.length === 0 && offers.length === 0 ? (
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
          for it. From a finished job, “Work with them again” sends an offer.
          Your requests, offers and their answers show here.
        </EmptyState>
      ) : requests.length === 0 ? null : (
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
