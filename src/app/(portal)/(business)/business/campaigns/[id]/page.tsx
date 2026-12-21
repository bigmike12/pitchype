import {
  CircleAlert,
  ClipboardCheck,
  Clock,
  Globe,
  Pause,
  PencilLine,
  Undo2,
  Users,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { CampaignAttachmentsCard } from "@/components/campaigns/campaign-attachments";
import { CampaignResults } from "@/components/campaigns/campaign-results";
import { CampaignSchedule } from "@/components/campaigns/campaign-schedule";
import { UgcResultsSkeleton } from "@/components/ugc/ugc-results";
import { UgcTermsCard } from "@/components/ugc/ugc-terms-card";
import { CampaignClicks } from "@/components/clicks/campaign-clicks";
import { FixedPriceCampaignClicks } from "@/components/clicks/fixed-price-clicks";
import { ClickResults } from "@/components/clicks/click-results";
import {
  DeliverableList,
  PerClickTerms,
  RequirementList,
  StatusPill,
} from "@/components/campaigns/campaign-facts";
import { Button, buttonVariants } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { requireRole } from "@/lib/auth";
import {
  checkpointDates as checkpointDatesFor,
  lagosDate,
} from "@/lib/checkpoints";
import { isIdentityVerified } from "@/lib/db/identity";
import {
  formatDay,
  lagosToday,
  maxSpend,
  placesStatus,
  type CampaignAction,
  contentStyleLabel,
} from "@/lib/campaign";
import { campaignResults } from "@/lib/campaign-results";
import { formatDateTime } from "@/lib/creator-profile";
import { DRAFT_SILENCE_NOTICE } from "@/lib/drafts";
import { getApplicationCounts } from "@/lib/db/applications";
import { countCampaignAttachments } from "@/lib/db/campaign-files";
import { listPaidHires } from "@/lib/db/campaign-results";
import {
  countQualifyingCreators,
  getOwnCampaign,
  listCampaignCheckpoints,
  isTrustedBusiness,
  type OwnCampaign,
} from "@/lib/db/campaigns";
import {
  getCampaignClickResults,
  getCampaignClicks,
  getFixedPriceClicks,
} from "@/lib/db/clicks";
import { listNiches } from "@/lib/db/creators";
import { getOwnUgcCampaign } from "@/lib/db/ugc";
import { formatNaira } from "@/lib/money";

import { deleteDraftAction } from "../actions";
import { CampaignActions } from "./campaign-actions";
import { UgcResultsSection } from "./ugc-results-section";
import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
} from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Campaign" };

type Params = Promise<{ id: string }>;

export default function CampaignPage({ params }: { params: Params }) {
  return (
    <div className="max-w-6xl">
      <Suspense
        fallback={
          <PageLoading label="Loading the campaign…">
            <HeaderSkeleton crumbs action />
            <div className="space-y-4">
              <PanelSkeleton lines={4} />
              <PanelSkeleton lines={3} />
            </div>
          </PageLoading>
        }
      >
        <Campaign params={params} />
      </Suspense>
    </div>
  );
}

async function Campaign({ params }: { params: Params }) {
  const user = await requireRole("business");
  const verified = await isIdentityVerified(user.id);
  const { id } = await params;
  const campaign = await getOwnCampaign(user.id, id);
  if (!campaign) notFound();

  const live = ["draft", "pending_review", "open", "paused"].includes(
    campaign.status,
  );
  const isUgc = campaign.campaignType === "ugc";
  const [
    niches,
    trusted,
    qualifying,
    counts,
    clicks,
    results,
    fixedClicks,
    checkpointDates,
    attachmentCounts,
    paidHires,
    ugc,
  ] = await Promise.all([
    listNiches(),
    // Per-click campaigns always go to review, trusted business or not.
    campaign.status !== "draft"
      ? Promise.resolve(true)
      : campaign.paymentModel === "per_click"
        ? Promise.resolve(false)
        : isTrustedBusiness(user.id),
    // Follower and platform criteria mean nothing for a UGC campaign.
    live && !isUgc
      ? countQualifyingCreators(campaign.id)
      : Promise.resolve(null),
    getApplicationCounts(),
    campaign.paymentModel === "per_click" && campaign.status !== "draft"
      ? getCampaignClicks(campaign.id)
      : Promise.resolve(null),
    campaign.paymentModel === "per_click" && campaign.status !== "draft"
      ? getCampaignClickResults(campaign.id)
      : Promise.resolve(null),
    campaign.paymentModel === "fixed" &&
    campaign.destinationUrl !== null &&
    campaign.status !== "draft"
      ? getFixedPriceClicks(campaign.id)
      : Promise.resolve(null),
    campaign.checkpointsEnabled
      ? listCampaignCheckpoints(campaign.id)
      : Promise.resolve([]),
    // Attachments send any campaign to review, so the wording must say so.
    ["draft", "pending_review"].includes(campaign.status)
      ? countCampaignAttachments([campaign.id])
      : Promise.resolve(new Map()),
    // Per-click campaigns have their own click results.
    // Figures read from posts and per-click results are for influencer
    // campaigns; a UGC campaign has no posts to read.
    !isUgc &&
    campaign.paymentModel !== "per_click" &&
    !["draft", "pending_review"].includes(campaign.status)
      ? listPaidHires(campaign.id)
      : Promise.resolve(null),
    // The brief and rights of a UGC campaign live in their own table.
    isUgc ? getOwnUgcCampaign(campaign.id) : Promise.resolve(null),
  ]);
  const asksForFigures =
    campaign.finalRequirements.includes("analytics") ||
    (campaign.checkpointsEnabled &&
      campaign.checkpointEvidence.includes("analytics"));
  const hasAttachments = attachmentCounts.has(campaign.id);
  // The schedule is generated when the campaign is submitted; a draft shows
  // the dates it would have.
  const scheduleDates =
    campaign.status === "draft" &&
    campaign.checkpointsEnabled &&
    campaign.postFrom &&
    campaign.checkpointIntervalDays
      ? checkpointDatesFor({
          postFrom: campaign.postFrom,
          deliverBy: campaign.deliverBy,
          intervalDays: campaign.checkpointIntervalDays,
        })
      : checkpointDates.map((c) => c.dueOn);
  const applications = counts.get(campaign.id) ?? {
    total: 0,
    waiting: 0,
    taken: 0,
  };
  const places = placesStatus(campaign.places, applications.taken);
  const canHaveHires =
    campaign.status !== "draft" && campaign.status !== "pending_review";
  const nicheName = new Map(niches.map((n) => [n.slug, n.name]));
  const spend = maxSpend(campaign.priceKobo, campaign.places);

  return (
    <>
      <PageHeader
        title={campaign.title}
        crumbs={[{ href: "/business/campaigns", label: "Campaigns" }]}
        badge={
          <StatusPill
            status={campaign.status}
            takenDown={Boolean(campaign.removedReason)}
          />
        }
      />

      <StatusNotice
        campaign={campaign}
        trusted={trusted}
        hasAttachments={hasAttachments}
      />

      <div className="mt-6 flex flex-wrap items-start gap-3">
        {campaign.status !== "draft" &&
          campaign.status !== "pending_review" && (
            <Link
              href={`/business/campaigns/${campaign.id}/applications`}
              className={buttonVariants()}
            >
              Applications ({applications.total}
              {applications.waiting > 0
                ? `, ${applications.waiting} to decide`
                : ""}
              )
            </Link>
          )}
        <CampaignActions
          campaignId={campaign.id}
          choices={choicesFor(campaign, trusted && !hasAttachments)}
          identityRequired={!verified}
        />
        {["draft", "open", "paused"].includes(campaign.status) && (
          <Link
            href={`/business/campaigns/${campaign.id}/edit`}
            className={buttonVariants({ variant: "secondary" })}
          >
            {campaign.status === "draft"
              ? "Edit draft"
              : "Edit wording, places or dates"}
          </Link>
        )}
        {campaign.status === "draft" && !campaign.publishedAt && (
          <form action={deleteDraftAction}>
            <input type="hidden" name="campaignId" value={campaign.id} />
            <Button type="submit" variant="ghost" className="text-danger">
              Delete draft
            </Button>
          </form>
        )}
      </div>

      {/* Full width: six columns don't fit beside the summary. */}
      {paidHires && paidHires.length > 0 && (
        <SectionCard
          id="results-title"
          title="How creators are doing"
          className="mt-6"
        >
          <CampaignResults
            results={campaignResults(paidHires)}
            campaignId={campaign.id}
            asksForFigures={asksForFigures}
            now={new Date()}
          />
        </SectionCard>
      )}

      {/* A UGC campaign's own results, once a hire has been paid for. */}
      {ugc && canHaveHires && (
        <Suspense
          fallback={
            <PageLoading label="Loading the results…" className="mt-6">
              <UgcResultsSkeleton />
            </PageLoading>
          }
        >
          <UgcResultsSection
            campaignId={campaign.id}
            deliverablesPerCreator={ugc.terms.deliverables_per_creator}
          />
        </Suspense>
      )}

      <div className="mt-6 grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-3 xl:order-2 xl:sticky xl:top-0">
          <dl className="grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
            {canHaveHires && (
              <Stat
                label="Places filled"
                value={`${applications.taken} of ${campaign.places}`}
                note={places.needed}
              />
            )}
            {qualifying !== null && (
              <Stat
                label={
                  <>
                    <Users className="size-4" aria-hidden="true" />
                    Creators who qualify now
                  </>
                }
                value={qualifying.toLocaleString("en-NG")}
              />
            )}
            <Stat
              label={
                campaign.paymentModel === "per_click"
                  ? "Budget per creator, with our fee"
                  : "Per creator, with our fee"
              }
              value={formatNaira(spend.perCreatorKobo)}
              note={`${formatNaira(campaign.priceKobo)} + ${formatNaira(spend.feePerCreatorKobo)} fee`}
            />
            <Stat
              label={`Most you could spend (${campaign.places} ${campaign.places === 1 ? "creator" : "creators"})`}
              value={formatNaira(spend.totalKobo)}
            />
          </dl>
          <p className="mt-2 text-sm text-muted">
            Nothing is charged now. You pay for each creator when you accept
            them.
          </p>
          {qualifying === 0 && live && (
            <Callout
              tone="attention"
              icon={CircleAlert}
              title="No listed creator qualifies yet"
            >
              Lower the follower minimums, allow more niches or states, or turn
              off “verified creators only” to reach more.
            </Callout>
          )}
        </div>
        <div className="space-y-3 xl:order-1">
          {campaign.paymentModel === "per_click" &&
            campaign.cpcKobo !== null && (
              <SectionCard id="clicks-title" title="Pay per click" padded>
                <PerClickTerms
                  cpcKobo={campaign.cpcKobo}
                  budgetKobo={campaign.priceKobo}
                  destination={campaign.destinationUrl}
                  blockedChannels={campaign.blockedChannels}
                  deliverBy={campaign.deliverBy}
                />
              </SectionCard>
            )}
          {results && (
            <SectionCard id="click-results-title" title="How it went" padded>
              <ClickResults results={results} />
            </SectionCard>
          )}
          {fixedClicks && (
            <SectionCard id="fixed-clicks-title" title="Visits" padded>
              <FixedPriceCampaignClicks clicks={fixedClicks} />
            </SectionCard>
          )}
          {clicks && clicks.hires.length > 0 && (
            <SectionCard id="click-counts-title" title="Clicks" padded>
              <CampaignClicks
                clicks={clicks}
                campaignId={campaign.id}
                deliverBy={campaign.deliverBy}
              />
            </SectionCard>
          )}
          {isUgc ? (
            ugc && (
              <UgcTermsCard
                shared={ugc.shared}
                terms={ugc.terms}
                nicheNames={ugc.shared.niches.flatMap(
                  (s) => nicheName.get(s) ?? [],
                )}
              />
            )
          ) : (
            <>
              <SectionCard id="timeline-title" title="Timeline" padded>
                <CampaignSchedule
                  start={campaign.postFrom}
                  liveFrom={
                    campaign.publishedAt
                      ? lagosDate(new Date(campaign.publishedAt))
                      : lagosToday()
                  }
                  deliverBy={campaign.deliverBy}
                  endsOn={campaign.endsOn}
                  today={lagosToday()}
                  checkpointsEnabled={campaign.checkpointsEnabled}
                  checkpointIntervalDays={campaign.checkpointIntervalDays}
                  checkpointEvidence={campaign.checkpointEvidence}
                  checkpointDates={scheduleDates}
                  finalRequirements={campaign.finalRequirements}
                />
              </SectionCard>
              <SectionCard
                id="posts-title"
                title="What each creator posts"
                padded
              >
                <div>
                  {campaign.contentStyle && (
                    <p className="mb-4 text-sm text-ink">
                      <span className="text-muted">Type of content: </span>
                      {contentStyleLabel(campaign.contentStyle)}
                    </p>
                  )}
                  <DeliverableList
                    deliverables={campaign.deliverables}
                    postFrom={campaign.postFrom}
                    deliverBy={campaign.deliverBy}
                  />
                </div>
              </SectionCard>

              <SectionCard id="who-title" title="Who can apply" padded>
                <div>
                  <RequirementList
                    platforms={campaign.platforms}
                    verifiedOnly={campaign.verifiedOnly}
                    viewsFitOnly={campaign.viewsFitOnly}
                    nicheNames={campaign.niches.flatMap(
                      (s) => nicheName.get(s) ?? [],
                    )}
                    states={campaign.states}
                  />
                </div>
                <p className="mt-3 flex items-center gap-2 text-sm text-muted">
                  <Clock className="size-4" aria-hidden="true" />
                  Applications close at the end of{" "}
                  {formatDay(campaign.applicationsCloseOn)} (Lagos time).
                </p>
              </SectionCard>
            </>
          )}

          <SectionCard id="brief-title" title="Brief" padded>
            <p className="max-w-[65ch] whitespace-pre-line">{campaign.brief}</p>
            {campaign.guidelines && (
              <>
                <h3 className="mt-6 font-semibold text-ink">
                  Notes for creators
                </h3>
                <p className="mt-1 max-w-[65ch] whitespace-pre-line">
                  {campaign.guidelines}
                </p>
              </>
            )}
            {campaign.revisions.length > 1 && (
              <p className="mt-4 text-sm text-muted">
                Wording changed {campaign.revisions.length - 1}{" "}
                {campaign.revisions.length === 2 ? "time" : "times"} since it
                was first submitted, most recently{" "}
                {formatDateTime(
                  campaign.revisions[campaign.revisions.length - 1].createdAt,
                )}
                . Creators see that it was edited.
              </p>
            )}
          </SectionCard>

          <CampaignAttachmentsCard
            campaignId={campaign.id}
            campaignTitle={campaign.title}
          />
        </div>
      </div>
    </>
  );
}

function choicesFor(
  campaign: OwnCampaign,
  trusted: boolean,
): {
  action: CampaignAction;
  label: string;
  variant?: "default" | "secondary" | "ghost";
}[] {
  switch (campaign.status) {
    case "draft":
      return [
        { action: "submit", label: trusted ? "Publish" : "Submit for review" },
      ];
    case "pending_review":
      return [
        { action: "withdraw", label: "Withdraw to edit", variant: "secondary" },
      ];
    case "open":
      return [
        { action: "pause", label: "Pause", variant: "secondary" },
        { action: "close", label: "Close campaign", variant: "ghost" },
      ];
    case "paused":
      return [
        { action: "resume", label: "Resume" },
        { action: "close", label: "Close campaign", variant: "ghost" },
      ];
    default:
      return [];
  }
}

/** Where the campaign stands, as one callout. */
function StatusNotice({
  campaign,
  trusted,
  hasAttachments,
}: {
  campaign: OwnCampaign;
  trusted: boolean;
  /** Read only for a draft or a campaign waiting for review. */
  hasAttachments: boolean;
}) {
  const className = "mt-2";
  if (campaign.removedReason) {
    return (
      <Callout
        tone="danger"
        icon={CircleAlert}
        title="Taken down by Pitchype"
        className={className}
      >
        <p>Creators can no longer see it.</p>
        <p className="mt-1">The reason we gave: “{campaign.removedReason}”</p>
      </Callout>
    );
  }
  if (campaign.status === "draft" && campaign.reviewNote) {
    return (
      <Callout
        tone="attention"
        icon={Undo2}
        title="Sent back by Pitchype"
        className={className}
      >
        <p>Edit the draft, then submit it again.</p>
        <p className="mt-1">Our note: “{campaign.reviewNote}”</p>
      </Callout>
    );
  }
  if (campaign.status === "draft") {
    return (
      <>
        <Callout
          tone="info"
          icon={PencilLine}
          title="Draft: only you can see it"
          className={className}
        >
          {campaign.paymentModel === "per_click"
            ? "We check every pay-per-click campaign before it goes live, to confirm the link is yours. Usually within a working day."
            : hasAttachments
              ? "Campaigns with attachments are checked by our team before they go live, usually within a working day."
              : trusted
                ? "Publishing makes it visible to creators straight away."
                : "We check a business’s first campaign before it goes live, usually within a working day."}
        </Callout>
        {campaign.draftsRequired && (
          <Callout
            tone="info"
            icon={ClipboardCheck}
            title="Creators send a draft for your approval before they post"
            className={className}
          >
            {DRAFT_SILENCE_NOTICE}
          </Callout>
        )}
      </>
    );
  }
  if (campaign.status === "pending_review") {
    return (
      <Callout
        tone="attention"
        icon={Clock}
        title={
          campaign.paymentModel === "per_click"
            ? "We’re checking your campaign and its link"
            : hasAttachments
              ? "We’re checking your campaign and its attachments"
              : "We’re checking your first campaign"
        }
        className={className}
      >
        Usually within a working day. To change it, withdraw it first.
      </Callout>
    );
  }
  if (campaign.status === "paused") {
    return (
      <Callout tone="info" icon={Pause} title="Paused" className={className}>
        Creators can’t see it until you resume.
      </Callout>
    );
  }
  if (campaign.status === "open") {
    return (
      <Callout tone="success" icon={Globe} title="Live" className={className}>
        Creators who qualify can see it.
      </Callout>
    );
  }
  return null;
}

/** One figure in the campaign's summary row. */
function Stat({
  label,
  value,
  note,
}: {
  label: ReactNode;
  value: string;
  note?: string;
}) {
  return (
    <div className="rounded-card p-4 panel">
      <dt className="flex items-center gap-1.5 text-[0.8125rem] font-medium text-muted">
        {label}
      </dt>
      <dd className="mt-1.5 font-display text-[1.75rem] leading-none font-semibold tracking-[-0.03em] text-ink tabular-nums">
        {value}
      </dd>
      {note && <dd className="mt-1.5 text-[0.8125rem] text-muted">{note}</dd>}
    </div>
  );
}
