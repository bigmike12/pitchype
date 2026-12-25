import {
  CircleAlert,
  CircleCheck,
  CircleSlash,
  Clock,
  Hammer,
  Hourglass,
  Repeat,
  Scale,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CampaignTimeline } from "@/components/campaigns/campaign-timeline";
import { CheckpointList } from "@/components/checkpoints/checkpoint-list";
import { CheckpointTrail } from "@/components/checkpoints/checkpoint-trail";
import { ClickProofList } from "@/components/clicks/click-proof-list";
import { ClickSummary } from "@/components/clicks/click-summary";
import { DraftList } from "@/components/drafts/draft-card";
import { DisputeForm } from "@/components/engagement/dispute-form";
import { Rounds } from "@/components/engagement/rounds";
import { RateHirePanel } from "@/components/ratings/rate-hire-form";
import { AgreementCard } from "@/components/ugc/agreement-card";
import { DeliverableLinks } from "@/components/ugc/deliverable-links";
import { buttonVariants } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import {
  FormSkeleton,
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
} from "@/components/ui/skeleton";
import { requireRole } from "@/lib/auth";
import { lagosToday } from "@/lib/campaign";
import { dueDay } from "@/lib/checkpoint-words";
import { lagosDate } from "@/lib/checkpoints";
import {
  listCheckpointEvents,
  listHireCheckpoints,
} from "@/lib/db/checkpoints";
import { formatDateTime } from "@/lib/creator-profile";
import { getEngagementDetails } from "@/lib/db/applications";
import { listClickProofs } from "@/lib/db/click-proofs";
import { getEngagementClicks } from "@/lib/db/clicks";
import { getLatestDisputeId } from "@/lib/db/disputes";
import { readHireDrafts } from "@/lib/db/drafts";
import { linkScanStates } from "@/lib/db/link-scans";
import { isRateCardOrder } from "@/lib/db/rate-card";
import { hireRatingState } from "@/lib/db/ratings";
import { getRehirePrefill } from "@/lib/db/rehire";
import { listSubmissions } from "@/lib/db/submissions";
import { getUsageAgreement } from "@/lib/db/ugc";
import { ugcSubmissionPlan } from "@/lib/ugc";
import {
  approvedDraft,
  approvedDraftLinkCount,
  canSendDraftBack,
  waitingDraft,
} from "@/lib/drafts";
import { feeExample } from "@/lib/fees";
import { describeHireStatus } from "@/lib/hire-status-words";
import { formatNaira } from "@/lib/money";
import { businessHireLinks } from "@/lib/rate-card";
import { CONTACT_EMAIL } from "@/lib/site";

import {
  deleteHireRatingAction,
  openDisputeAction,
  rateHireAction,
} from "./actions";
import { CancelFundedForm } from "./cancel-form";
import { DraftReview } from "./draft-review";
import { ReviewForm } from "./review-form";

export const metadata: Metadata = { title: "Your hire" };

type Params = Promise<{ id: string }>;

const CALLOUT_ICONS: Record<string, LucideIcon> = {
  awaiting_payment: Clock,
  in_progress: Hammer,
  submitted: Hourglass,
  denied: Undo2,
  disputed: Scale,
  cancelled: CircleSlash,
  refunded: CircleSlash,
};

export default function EngagementPage({ params }: { params: Params }) {
  return (
    <div className="max-w-5xl">
      <Suspense
        fallback={
          <PageLoading label="Loading the hire…">
            <HeaderSkeleton crumbs />
            <PanelSkeleton lines={3} />
            <div className="mt-4">
              <FormSkeleton fields={2} />
            </div>
            <div className="mt-4">
              <PanelSkeleton lines={4} />
            </div>
          </PageLoading>
        }
      >
        <Engagement params={params} />
      </Suspense>
    </div>
  );
}

// The button is optional, so a real database failure (not a refusal) hides it
// and is logged by its code alone; it must never take the hire page down.
async function canOfferAgain(engagementId: string): Promise<boolean> {
  try {
    return (await getRehirePrefill(engagementId)).ok;
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "rehire prefill failed",
    );
    return false;
  }
}

async function Engagement({ params }: { params: Params }) {
  const user = await requireRole("business");
  const { id } = await params;
  const engagement = await getEngagementDetails(id);
  if (!engagement || engagement.business.id !== user.id) notFound();

  // Started now so it runs beside the page's other reads; awaited below.
  const canRehireRead = canOfferAgain(engagement.id);

  // Newest round first: the one being reviewed leads the history.
  const rounds = (await listSubmissions(engagement.id)).reverse();
  const toReview = rounds.find((round) => round.status === "pending_review");
  // Only a UGC hire has a usage agreement. On one, the delivered links are
  // previewed, with what the link scanners said about each (read after the
  // check above that this is the business's own hire).
  const agreement = await getUsageAgreement(engagement.id);
  const ugcScans = agreement
    ? await linkScanStates([...new Set(rounds.flatMap((r) => r.links))])
    : undefined;
  // Drafts the creator sent for approval before posting (campaigns that ask
  // for them). A read that fails shows nothing here: the hire page must still
  // draw, and an unanswered draft is approved by the daily job anyway. Their
  // links are previewed with what the scanners said, like delivered work.
  const draftsRead = await readHireDrafts(engagement.id);
  const hireDrafts =
    draftsRead !== "failed" && draftsRead.ok ? draftsRead : null;
  const waiting = hireDrafts ? waitingDraft(hireDrafts.drafts) : undefined;
  // "A draft is coming" is only true while the hire can still produce one, so
  // an ended hire with no draft has no drafts card at all.
  const showDraftsCard =
    hireDrafts?.required &&
    (hireDrafts.drafts.length > 0 ||
      ["awaiting_payment", "funded", "in_progress"].includes(
        engagement.status,
      ));
  const draftScans = hireDrafts
    ? await linkScanStates([
        ...new Set(hireDrafts.drafts.flatMap((draft) => draft.links)),
      ])
    : {};
  // Which of a UGC round's links are pieces and which are live posts, by what
  // the campaign asked for (needs the drafts read when it asks for live posts;
  // if that failed, every link shows as a piece, as before live posts existed).
  const ugcPlan = agreement
    ? agreement.terms.post_on.length > 0 && !hireDrafts
      ? null
      : ugcSubmissionPlan(
          agreement.terms,
          hireDrafts?.required ?? false,
          hireDrafts ? approvedDraftLinkCount(hireDrafts.drafts) : null,
        )
    : null;
  const pieceCount =
    ugcPlan && ugcPlan.liveLinks === "required"
      ? ugcPlan.fileLinks === "required"
        ? agreement?.terms.deliverables_per_creator
        : 0
      : undefined;
  // When the pieces are the approved draft's, the review panel shows that
  // draft's files (the latest approved one; none if the hire has none).
  const draftAsPieces =
    ugcPlan?.fileLinks === "from_draft" && hireDrafts
      ? approvedDraft(hireDrafts.drafts)
      : undefined;
  // Kept after the dispute ends, so either person can read how it went.
  const disputeId = await getLatestDisputeId(engagement.id);
  // Null unless this is a per-click hire.
  const clicks = await getEngagementClicks(engagement.id);
  const proofs = clicks ? await listClickProofs(engagement.id) : [];
  const campaign = engagement.campaign;
  const checkpointRows = campaign.checkpointsEnabled
    ? await listHireCheckpoints(engagement.id)
    : [];
  const checkpointEvents = campaign.checkpointsEnabled
    ? await listCheckpointEvents(engagement.id)
    : [];
  const now = new Date();
  // A checkpoint still missing is what opens the early dispute (the database
  // gives the date; this only picks the words).
  const checkpointOverdue = checkpointRows.some((r) => r.status === "overdue");
  const clicksOver =
    clicks?.clicksEndAt !== null &&
    clicks?.clicksEndAt !== undefined &&
    new Date(clicks.clicksEndAt) <= new Date();

  const feeKobo =
    engagement.businessFeeKobo ??
    feeExample(engagement.agreedPriceKobo).businessFeeKobo;
  const clickTiming =
    clicks && clicks.clicksEndAt && clicks.settlesAt
      ? {
          endsAt: clicks.clicksEndAt,
          settlesAt: clicks.settlesAt,
          stoppedAt: clicks.clicksStoppedAt,
        }
      : null;
  const fromCard = await isRateCardOrder(engagement.campaign.id);
  const status = describeHireStatus(
    { ...engagement, creatorName: engagement.creator.name, direct: fromCard },
    new Date(),
    clickTiming,
  );
  const showReview = status.canReview && toReview !== undefined;
  // On a UGC hire the round under review is drawn as video previews in the
  // review panel, so the history leaves it out rather than drawing it twice.
  const history =
    ugcScans && showReview
      ? rounds.filter((round) => round.id !== toReview?.id)
      : rounds;
  const links = businessHireLinks(engagement.campaign, fromCard);
  // Ratings: nothing for a hire that never started or settled before
  // ratings launched (the database says it isn't rateable and has none).
  const ratingState = await hireRatingState(engagement.id);
  const ratings =
    ratingState?.viewer === "party" &&
    (ratingState.rateable || ratingState.mine || ratingState.theirs)
      ? ratingState
      : null;
  const offerRating = ratings !== null && ratings.rateable && !ratings.mine;
  // The database says whether the hire can be offered again (the business's
  // own hire, settled with the whole price released, fixed price). It doesn't
  // check standing here: `send_rehire_offer` refuses `offer_not_allowed` later.
  // A refusal is no button.
  const canRehire = await canRehireRead;

  const timeline = [
    { label: "Approved", at: engagement.approvedAt },
    { label: "Paid", at: engagement.fundedAt },
    { label: "Work started", at: engagement.startedAt },
    {
      label: engagement.status === "cancelled" ? "Cancelled" : "Settled",
      at: engagement.settledAt ?? engagement.cancelledAt,
    },
  ].flatMap((step) => (step.at ? [{ label: step.label, at: step.at }] : []));

  return (
    <>
      <PageHeader
        title={engagement.creator.name}
        crumbs={links.crumbs}
        lead={`Hired for “${engagement.campaign.title}”.`}
      />

      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="xl:col-start-1">
          <Callout
            tone={
              engagement.status === "awaiting_payment" ||
              engagement.status === "denied"
                ? "attention"
                : status.done ||
                    engagement.status === "submitted" ||
                    engagement.status === "disputed"
                  ? "info"
                  : "success"
            }
            icon={CALLOUT_ICONS[engagement.status] ?? CircleCheck}
            title={status.title}
            action={
              status.canPay ? (
                <Link
                  href={`/business/engagements/${engagement.id}/pay`}
                  className={buttonVariants()}
                >
                  Pay now
                </Link>
              ) : engagement.status === "awaiting_payment" ? (
                <Link
                  href={links.back.href}
                  className={buttonVariants({ variant: "secondary" })}
                >
                  {links.back.label}
                </Link>
              ) : offerRating ? (
                // Right after accepting the work, this is what the page offers.
                <Link
                  href="#rating"
                  className={buttonVariants({ variant: "secondary" })}
                >
                  Rate this creator
                </Link>
              ) : undefined
            }
          >
            {status.body}
          </Callout>
        </div>
        <div className="xl:col-start-2 xl:row-span-2 xl:row-start-1">
          <dl className="space-y-3 rounded-card p-4 text-sm panel sm:p-5">
            <div className="flex justify-between gap-4">
              <dt>{clicks ? "Budget for this creator" : "Agreed price"}</dt>
              <dd className="font-semibold text-ink tabular-nums">
                {formatNaira(engagement.agreedPriceKobo)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>Our fee</dt>
              <dd className="font-semibold text-ink tabular-nums">
                {formatNaira(feeKobo)}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-t border-hairline pt-3">
              <dt className="font-semibold text-ink">
                {engagement.fundedAt
                  ? "You paid"
                  : engagement.status === "awaiting_payment"
                    ? "You pay"
                    : "Total"}
              </dt>
              <dd className="font-semibold text-ink tabular-nums">
                {formatNaira(engagement.agreedPriceKobo + feeKobo)}
              </dd>
            </div>
          </dl>
        </div>
        <div className="space-y-4 xl:col-start-1">
          {canRehire && (
            <Callout
              tone="info"
              icon={Repeat}
              title={`Work with ${engagement.creator.name} again`}
              action={
                <Link
                  href={`/business/engagements/${engagement.id}/rehire`}
                  className={buttonVariants({ variant: "secondary" })}
                >
                  Work with them again
                </Link>
              }
            >
              Send them a new job, starting from this one. You can change
              anything, and nothing is charged until they accept.
            </Callout>
          )}
          {ratings && (
            <RateHirePanel
              engagementId={engagement.id}
              ratings={ratings}
              ratee="creator"
              name={engagement.creator.name}
              closesAtText={
                ratings.closesAt ? formatDateTime(ratings.closesAt) : null
              }
              rateAction={rateHireAction}
              deleteAction={deleteHireRatingAction}
            />
          )}
          {agreement && (
            <AgreementCard agreement={agreement} viewer="business" />
          )}
          {hireDrafts && showDraftsCard && (
            <SectionCard
              id="drafts-title"
              title={waiting ? "Draft waiting for your answer" : "Drafts"}
              anchor="drafts"
            >
              {hireDrafts.drafts.length > 0 ? (
                <DraftList
                  drafts={hireDrafts.drafts}
                  viewer="business"
                  otherParty={engagement.creator.name}
                  scans={draftScans}
                  waitingActions={
                    waiting && (
                      <DraftReview
                        engagementId={engagement.id}
                        draftId={waiting.id}
                        creatorName={engagement.creator.name}
                        canSendBack={canSendDraftBack(waiting.round)}
                      />
                    )
                  }
                />
              ) : (
                <p className="px-4 py-4 text-sm sm:px-5">
                  {engagement.creator.name} sends you a draft before they post.
                  No draft has come in yet; you’ll be told when one does.
                </p>
              )}
            </SectionCard>
          )}
          {clicks && (
            <SectionCard id="clicks-title" title="Clicks" padded>
              <ClickSummary
                stats={clicks}
                viewer="business"
                settled={engagement.settledAt !== null}
              />
            </SectionCard>
          )}
          {clicks && proofs.length > 0 && (
            <SectionCard id="posts-title" title="Where they posted">
              <ClickProofList proofs={proofs} />
            </SectionCard>
          )}
          {clicks && proofs.length === 0 && clicksOver && (
            <Callout tone="attention" icon={CircleAlert} title="No posts added">
              The creator hasn’t shown where they posted the link. If that’s a
              problem, raise it before the job settles.
            </Callout>
          )}
          <SectionCard
            id="campaign-timeline-title"
            title="Campaign timeline"
            padded
          >
            <CampaignTimeline
              start={campaign.postFrom}
              liveFrom={
                engagement.approvedAt
                  ? lagosDate(new Date(engagement.approvedAt))
                  : lagosToday(now)
              }
              deliverBy={campaign.deliverBy}
              endsOn={campaign.endsOn}
              checkpoints={checkpointRows
                .filter((r) => r.kind === "progress" && r.status !== "skipped")
                .map(dueDay)}
              today={lagosToday(now)}
            />
          </SectionCard>
          {checkpointRows.length > 0 && (
            <SectionCard id="checkpoints-title" title="Kickoff and checkpoints">
              <p className="border-b border-hairline px-4 py-3 text-sm text-body sm:px-5">
                Progress the creator has shown along the way. It’s evidence, not
                an approval step: raise a concern in chat, or open a dispute if
                work goes missing. No money is held back because of a missed
                checkpoint.
              </p>
              <CheckpointList
                rows={checkpointRows}
                viewer="business"
                engagementId={engagement.id}
                required={campaign.checkpointEvidence}
                platforms={[]}
                now={now}
                canSend={false}
              />
            </SectionCard>
          )}
          {showReview && (
            <SectionCard id="review-title" title="Work to review">
              {draftAsPieces && (
                <div className="space-y-2 border-b border-hairline px-4 py-4 text-sm sm:px-5">
                  <p className="font-semibold text-ink">Approved draft</p>
                  <DeliverableLinks
                    links={draftAsPieces.links}
                    scans={draftScans}
                    reminder={false}
                  />
                </div>
              )}
              <Rounds
                rounds={[toReview]}
                ugcScans={ugcScans}
                pieceCount={pieceCount}
              />
              <div className="space-y-4 border-t border-hairline p-4 sm:p-5">
                <p className="text-sm font-semibold text-ink">
                  Review by{" "}
                  <time dateTime={toReview.reviewDeadlineAt}>
                    {formatDateTime(toReview.reviewDeadlineAt)}
                  </time>{" "}
                  (Lagos time), or it’s released automatically.
                </p>
                <ReviewForm
                  engagementId={engagement.id}
                  creatorName={engagement.creator.name}
                  priceKobo={engagement.agreedPriceKobo}
                  ugc={agreement !== null}
                />
              </div>
            </SectionCard>
          )}
          {/* The review panel shows the round being reviewed; whenever it
              isn't shown (including a lone round whose review time has
              ended) the history is, so the work is never hidden. */}
          {(ugcScans && showReview
            ? history.length > 0
            : rounds.length > 1 || (rounds.length === 1 && !showReview)) && (
            <SectionCard
              id="rounds-title"
              title={
                ugcScans && showReview
                  ? "Earlier rounds of work"
                  : rounds.length > 1
                    ? "All rounds of work"
                    : "The work sent in"
              }
            >
              <Rounds
                rounds={history}
                ugcScans={ugcScans}
                pieceCount={pieceCount}
              />
            </SectionCard>
          )}
          {disputeId && (
            <Link
              href={`/business/engagements/${engagement.id}/dispute`}
              className={buttonVariants({ variant: "secondary" })}
            >
              {engagement.openDisputeId
                ? "See the dispute"
                : "See the closed dispute"}
            </Link>
          )}

          <SectionCard id="timeline" title="What’s happened">
            <ol className="divide-y divide-hairline">
              {timeline.map((step) => (
                <li
                  key={step.label}
                  className="flex justify-between gap-4 px-4 py-3 text-sm sm:px-5"
                >
                  <span className="font-semibold text-ink">{step.label}</span>
                  <time dateTime={step.at} className="text-muted">
                    {formatDateTime(step.at)}
                  </time>
                </li>
              ))}
            </ol>
          </SectionCard>

          {checkpointEvents.length > 0 && (
            <SectionCard id="checkpoint-trail-title" title="Checkpoint trail">
              <CheckpointTrail
                events={checkpointEvents}
                rows={checkpointRows}
              />
            </SectionCard>
          )}

          {status.canOpenDispute && (
            <DisputeForm
              engagementId={engagement.id}
              action={openDisputeAction}
              intro={
                clicks
                  ? `If the clicks look wrong (a click farm, a blocked channel, posts you didn’t agree to), open a dispute before this settles. An admin will read both sides and decide how the money is paid out. Nothing settles while it is open.`
                  : engagement.status === "denied"
                    ? `If you and ${engagement.creator.name} can’t agree about the work, open a dispute. An admin will read both sides and decide how the money is paid out. You and ${engagement.creator.name} can each add statements while it is open.`
                    : checkpointOverdue
                      ? `A checkpoint is more than 3 days overdue and ${engagement.creator.name} was warned. If work has gone missing, open a dispute and an admin will decide how the money is paid out. You and ${engagement.creator.name} can each add statements while it is open.`
                      : `The delivery date has passed and ${engagement.creator.name} hasn’t sent in the work. Open a dispute and an admin will decide how the money is paid out. You and ${engagement.creator.name} can each add statements while it is open.`
              }
            />
          )}
          {engagement.status === "funded" && (
            <CancelFundedForm
              engagementId={engagement.id}
              priceKobo={engagement.agreedPriceKobo}
              feeKobo={feeKobo}
              perClick={clicks !== null}
            />
          )}
          {engagement.status === "in_progress" && (
            <p className="mt-8 border-t border-hairline pt-5">
              Work has started, so neither of you can cancel on your own. If
              something goes wrong, contact {CONTACT_EMAIL}.
            </p>
          )}
        </div>
      </div>
    </>
  );
}
