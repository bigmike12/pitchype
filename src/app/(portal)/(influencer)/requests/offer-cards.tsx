import Link from "next/link";

import { DeliverableList } from "@/components/campaigns/campaign-facts";
import { UgcTermsCard } from "@/components/ugc/ugc-terms-card";
import { SectionCard } from "@/components/ui/section-card";
import { creatorReceivesKobo, formatDay, lagosToday } from "@/lib/campaign";
import { formatDate } from "@/lib/creator-profile";
import { DRAFT_CREATOR_TERM } from "@/lib/drafts";
import type { RehireOffer } from "@/lib/db/rehire";
import { formatNaira } from "@/lib/money";
import { expiresInWords } from "@/lib/rate-card";

import { OfferAnswer } from "./offer-answer";

/**
 * An offer waiting for the creator, as separate cards (a card never sits inside
 * a card): the offer, for a content job the full usage terms, then the answer,
 * so the terms and the tick come before Accept at every width.
 */
export function WaitingOffer({
  offer,
  now,
}: {
  offer: RehireOffer;
  now: Date;
}) {
  const ugc = offer.campaignType === "ugc" && offer.terms !== null;
  const net = creatorReceivesKobo(offer.priceKobo);

  return (
    <div className="space-y-4">
      <SectionCard
        id={`offer-${offer.id}`}
        title={`${offer.counterpart.name} wants to work with you again`}
        aside={
          <span className="text-muted">
            {expiresInWords(new Date(offer.expiresAt), now)}
          </span>
        }
        padded
      >
        <div className="space-y-4">
          <div>
            <p className="font-semibold break-words text-ink">{offer.title}</p>
            <p className="mt-2 break-words whitespace-pre-line text-ink">
              {offer.brief}
            </p>
          </div>

          {offer.note && (
            <div className="rounded-card bg-canvas p-4 ring-1 ring-hairline">
              <p className="text-sm font-medium text-muted">
                A note from {offer.counterpart.name}
              </p>
              <p className="mt-1 break-words whitespace-pre-line text-ink">
                {offer.note}
              </p>
            </div>
          )}

          {!ugc && offer.deliverables.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-ink">
                What you post
              </h3>
              <DeliverableList
                deliverables={offer.deliverables}
                postFrom={null}
                deliverBy={offer.deliverBy}
              />
            </div>
          )}

          <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[11rem_minmax(0,1fr)]">
            <dt className="text-sm text-muted">Price</dt>
            <dd className="font-semibold text-ink tabular-nums">
              {formatNaira(offer.priceKobo)}
            </dd>
            <dt className="text-sm text-muted">You’d receive</dt>
            <dd className="text-ink">
              <span className="font-semibold tabular-nums">
                {formatNaira(net)}
              </span>{" "}
              <span className="text-sm text-muted">
                after our fee (taken when you’re paid)
              </span>
            </dd>
            <dt className="text-sm text-muted">Deliver by</dt>
            <dd className="text-ink">{formatDay(offer.deliverBy)}</dd>
            <dt className="text-sm text-muted">Answer by</dt>
            <dd className="text-ink">{formatDate(offer.expiresAt)}</dd>
            {offer.draftsRequired && (
              <>
                <dt className="text-sm text-muted">Before you post</dt>
                <dd className="text-ink">{DRAFT_CREATOR_TERM}.</dd>
              </>
            )}
          </dl>
          <p className="text-sm text-muted">
            Nothing is paid until you accept and the business pays into escrow.
            You can’t start work before then.
          </p>
        </div>
      </SectionCard>

      {ugc && offer.terms && (
        <UgcTermsCard
          id={`offer-terms-${offer.id}`}
          shared={{
            price_kobo: offer.priceKobo,
            places: 1,
            applications_close_on: lagosToday(now),
            deliver_by: offer.deliverBy,
            states: [],
            content_style: null,
          }}
          terms={offer.terms}
          nicheNames={[]}
          viewer="creator"
          forOffer
        />
      )}

      <SectionCard id={`offer-answer-${offer.id}`} title="Your answer" padded>
        <OfferAnswer offerId={offer.id} terms={ugc ? offer.terms : null} />
      </SectionCard>
    </div>
  );
}

/** One line for a decided offer: what it came to. */
export function OfferHistory({ offer }: { offer: RehireOffer }) {
  switch (offer.status) {
    case "accepted":
      return (
        <p>
          <span className="font-medium text-ink">Accepted</span>
          {offer.decidedAt && (
            <span className="text-muted"> · {formatDate(offer.decidedAt)}</span>
          )}
          {offer.engagementId && (
            <>
              {" · "}
              <Link href={`/jobs/${offer.engagementId}`} className="link">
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
          {offer.declineReason && (
            <span className="text-muted"> · “{offer.declineReason}”</span>
          )}
        </p>
      );
    case "lapsed":
      return (
        <p>
          <span className="font-medium text-ink">No answer</span>
          <span className="text-muted">
            {" "}
            · it ran out on {formatDate(offer.expiresAt)}
          </span>
        </p>
      );
    default:
      return (
        <p>
          <span className="font-medium text-ink">Withdrawn</span>
          <span className="text-muted"> · the business took it back</span>
        </p>
      );
  }
}
