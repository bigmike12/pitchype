import { Handshake } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { RequestsSkeleton } from "@/components/rate-card/requests-skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { requireRole } from "@/lib/auth";
import { formatDate } from "@/lib/creator-profile";
import { listMyRateRequests, type RateRequest } from "@/lib/db/rate-card";
import { myRehireOffers } from "@/lib/db/rehire";
import { INFLUENCER_FEE_BPS } from "@/lib/fees";
import { DRAFT_CREATOR_TERM } from "@/lib/drafts";
import { formatNaira } from "@/lib/money";
import { expiresInWords } from "@/lib/rate-card";

import { AnswerForm } from "./answer-form";
import { OfferHistory, WaitingOffer } from "./offer-cards";

export const metadata: Metadata = { title: "Requests" };

export default function RequestsPage() {
  return (
    <div className="max-w-3xl">
      <Suspense fallback={<RequestsSkeleton label="Loading your requests…" />}>
        <RequestsContent />
      </Suspense>
    </div>
  );
}

function History({ request }: { request: RateRequest }) {
  switch (request.status) {
    case "accepted":
      return (
        <p>
          <span className="font-medium text-ink">Accepted</span>
          {request.decidedAt && (
            <span className="text-muted">
              {" "}
              · {formatDate(request.decidedAt)}
            </span>
          )}
          {request.engagementId && (
            <>
              {" · "}
              <Link href={`/jobs/${request.engagementId}`} className="link">
                Hire created: see it in Your work
              </Link>
            </>
          )}
        </p>
      );
    case "declined":
      return (
        <p>
          <span className="font-medium text-ink">Declined</span>
          {request.declineReason && (
            <span className="text-muted"> · “{request.declineReason}”</span>
          )}
        </p>
      );
    case "lapsed":
      return (
        <p>
          <span className="font-medium text-ink">No answer</span>
          <span className="text-muted">
            {" "}
            · it ran out on {formatDate(request.expiresAt)}
          </span>
        </p>
      );
    default:
      return (
        <p>
          <span className="font-medium text-ink">Withdrawn</span>
          <span className="text-muted"> · the brand took it back</span>
        </p>
      );
  }
}

async function RequestsContent() {
  await requireRole("influencer");
  const [requests, offers] = await Promise.all([
    listMyRateRequests(),
    myRehireOffers(),
  ]);
  const now = new Date();
  const waiting = requests.filter((r) => r.status === "pending");
  const earlier = requests.filter((r) => r.status !== "pending");
  // A pending offer past its time is history at once: the stored status can
  // lag the daily job.
  const waitingOffers = offers.filter(
    (o) => o.status === "pending" && new Date(o.expiresAt) > now,
  );
  const earlierOffers = offers.filter((o) => !waitingOffers.includes(o));

  return (
    <>
      <PageHeader
        title="Requests"
        lead="Brands asking to hire you, from your rate card or to work with you again. You choose which to take; nothing is paid until you accept."
      />

      {requests.length === 0 && offers.length === 0 ? (
        <EmptyState
          icon={Handshake}
          tone="lilac"
          title="No requests yet"
          action={
            <Link
              href="/profile#rate-card"
              className="inline-flex min-h-11 items-center font-semibold text-ink underline underline-offset-4"
            >
              Set your prices
            </Link>
          }
        >
          Add your prices under Rate card on your profile. Brands tap a price on
          your page to ask you for it, and it shows up here.
        </EmptyState>
      ) : (
        <div className="space-y-6">
          {waitingOffers.length > 0 && (
            <div id="offers" className="space-y-6">
              {waitingOffers.map((offer) => (
                <WaitingOffer key={offer.id} offer={offer} now={now} />
              ))}
            </div>
          )}

          {waiting.length > 0 && (
            <SectionCard
              id="waiting"
              title={`Waiting for you (${waiting.length})`}
            >
              <ul className="divide-y divide-hairline">
                {waiting.map((request) => (
                  <li key={request.id} className="space-y-3 px-4 py-4 sm:px-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <p className="font-semibold text-ink">
                        {request.counterpart.name}
                      </p>
                      <p className="text-sm text-muted">
                        {expiresInWords(new Date(request.expiresAt), now)}
                      </p>
                    </div>
                    <p className="text-ink">
                      {request.lineLabel}
                      <span className="text-muted">
                        {" "}
                        · {formatNaira(request.unitPriceKobo)} each ·{" "}
                        {request.turnaroundDays}{" "}
                        {request.turnaroundDays === 1 ? "day" : "days"} to
                        deliver once they’ve paid
                      </span>
                    </p>
                    <p className="break-words whitespace-pre-line">
                      {request.brief}
                    </p>
                    {request.draftsRequired && (
                      <p className="text-sm font-medium text-ink">
                        {DRAFT_CREATOR_TERM}.
                      </p>
                    )}
                    <p className="text-sm">
                      <span className="font-semibold text-ink tabular-nums">
                        {formatNaira(request.quantity * request.unitPriceKobo)}
                      </span>{" "}
                      <span className="text-muted">
                        for you, before our {INFLUENCER_FEE_BPS / 100}% fee
                        (taken when you’re paid)
                      </span>
                    </p>
                    <AnswerForm requestId={request.id} />
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}

          {(earlier.length > 0 || earlierOffers.length > 0) && (
            <SectionCard id="earlier" title="Earlier">
              <ul className="divide-y divide-hairline">
                {earlierOffers.map((offer) => (
                  <li key={offer.id} className="space-y-1 px-4 py-3.5 sm:px-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                      <p className="font-semibold text-ink">
                        {offer.counterpart.name}
                      </p>
                      <p className="text-sm text-muted tabular-nums">
                        {formatNaira(offer.priceKobo)}
                      </p>
                    </div>
                    <p className="text-sm break-words text-muted">
                      Offer: {offer.title}
                    </p>
                    <div className="text-sm">
                      <OfferHistory
                        offer={
                          offer.status === "pending"
                            ? { ...offer, status: "lapsed" }
                            : offer
                        }
                      />
                    </div>
                  </li>
                ))}
                {earlier.map((request) => (
                  <li
                    key={request.id}
                    className="space-y-1 px-4 py-3.5 sm:px-5"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                      <p className="font-semibold text-ink">
                        {request.counterpart.name}
                      </p>
                      <p className="text-sm text-muted tabular-nums">
                        {formatNaira(request.quantity * request.unitPriceKobo)}
                      </p>
                    </div>
                    <p className="text-sm text-muted">{request.lineLabel}</p>
                    <div className="text-sm">
                      <History request={request} />
                    </div>
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}
        </div>
      )}
    </>
  );
}
