import {
  BadgeCheck,
  CalendarClock,
  CircleAlert,
  ClipboardCheck,
  MapPin,
  Users,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { removeAttachmentAction } from "@/app/(portal)/(admin)/admin/campaigns/attachment-actions";
import { CampaignReviewActions } from "@/app/(portal)/(admin)/admin/campaigns/review-actions";
import { CampaignAttachmentsCard } from "@/components/campaigns/campaign-attachments";
import { CampaignSchedule } from "@/components/campaigns/campaign-schedule";
import { UgcTermsCard } from "@/components/ugc/ugc-terms-card";
import { RatingList } from "@/components/ratings/rating-list";
import { RatingSummary } from "@/components/ratings/rating-summary";
import {
  DeliverableList,
  LinkSiteNote,
  PerClickTerms,
  RequirementList,
  StatusPill,
} from "@/components/campaigns/campaign-facts";
import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { BusinessLogo } from "@/components/ui/business-logo";
import { SectionCard } from "@/components/ui/section-card";
import { requireUser } from "@/lib/auth";
import { campaignBusinessLogoUrl } from "@/lib/business-logos";
import { isIdentityVerified } from "@/lib/db/identity";
import {
  closedCampaignText,
  creatorReceivesKobo,
  contentStyleLabel,
  formatDay,
  lagosToday,
  placesStatus,
  problemText,
  takingApplications,
} from "@/lib/campaign";
import { formatDate } from "@/lib/creator-profile";
import {
  DRAFT_CREATOR_TERM,
  DRAFT_CREATOR_TERM_THIRD_PERSON,
} from "@/lib/drafts";
import {
  listApplicationSampleLinks,
  listMyApplications,
} from "@/lib/db/applications";
import { getCampaign, isCampaignNoLongerOpen } from "@/lib/db/campaigns";
import { campaignDestinationState } from "@/lib/db/domains";
import { listNiches } from "@/lib/db/creators";
import { getOwnUgcCampaign } from "@/lib/db/ugc";
import { listCampaignBusinessRatings } from "@/lib/db/ratings";
import { formatNaira } from "@/lib/money";
import { stateLabel } from "@/lib/profile";

import { ApplicationPanel } from "./application-panel";
import { ApplyForm } from "./apply-form";
import { ApplyUgcForm } from "./apply-ugc-form";
import { CampaignReportForm } from "./report-form";
import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
} from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Campaign" };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// Admins open this page from the review queue or from a report; `?from=` says
// which, so the way back leads there. Anything else falls back to the admin home.
const ADMIN_BACK = {
  review: { href: "/admin/campaigns", label: "Campaigns to review" },
  reports: { href: "/admin/reports", label: "Reports" },
} as const;

export default function CampaignPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  return (
    <div className="max-w-6xl">
      <Suspense
        fallback={
          <PageLoading label="Loading the campaign…">
            <HeaderSkeleton crumbs />
            <div className="space-y-4">
              <PanelSkeleton lines={2} />
              <PanelSkeleton lines={4} />
            </div>
          </PageLoading>
        }
      >
        <Campaign params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Campaign({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const user = await requireUser();
  if (user.role === "business") redirect("/business/campaigns");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  // Creators get it while open, or afterwards if they applied; admins always.
  const campaign = await getCampaign(id);
  const isCreator = user.role === "influencer";
  if (!campaign) {
    if (isCreator && (await isCampaignNoLongerOpen(id))) {
      return <ClosedCampaign />;
    }
    notFound();
  }
  const closed =
    isCreator &&
    !takingApplications(campaign.status, campaign.applicationsCloseOn);
  // Creators and admins (the only viewers here) may read the business's
  // ratings; there are none to list under 3 raters.
  const businessRating = campaign.businessRating;
  const [niches, myApplications, verified, businessRatings, logoUrl] =
    await Promise.all([
      listNiches(),
      isCreator ? listMyApplications() : Promise.resolve([]),
      isCreator ? isIdentityVerified(user.id) : Promise.resolve(true),
      businessRating?.average != null
        ? listCampaignBusinessRatings(campaign.id)
        : Promise.resolve([]),
      // The page is authorised (getCampaign above), so the logo may be read.
      campaignBusinessLogoUrl(campaign.id),
    ]);
  // An admin reviewing a UGC campaign reads its terms and rights in place of
  // the platform, timeline and follower sections, which don't apply to it.
  // A creator reads the same terms from the campaign card (campaign.ugc).
  const adminUgc =
    !isCreator && campaign.campaignType === "ugc"
      ? await getOwnUgcCampaign(campaign.id)
      : null;
  const creatorUgc = isCreator && campaign.campaignType === "ugc";
  const linkState = campaign.destinationHost
    ? await campaignDestinationState(campaign.id)
    : null;
  const application = myApplications.find((a) => a.campaign.id === campaign.id);
  // What the creator sent with a UGC application (theirs alone: the database
  // gives a creator only their own).
  const sampleLinks =
    creatorUgc && application
      ? ((await listApplicationSampleLinks(campaign.id)).get(application.id) ??
        [])
      : [];
  const nicheName = new Map(niches.map((n) => [n.slug, n.name]));
  const nicheNames = campaign.niches.flatMap((s) => nicheName.get(s) ?? []);
  const qualifies = campaign.problems.length === 0;
  // Only once somebody has been hired; before that it is just the number wanted.
  const places =
    campaign.placesTaken !== null && campaign.placesTaken > 0
      ? placesStatus(campaign.places, campaign.placesTaken)
      : null;

  // The creator's view of a UGC job's terms. Drawn twice (one hidden by CSS at
  // each width), so the card comes before the agreement form on every screen.
  const creatorTermsCard = (id: string) =>
    campaign.ugc && campaign.priceKobo !== null ? (
      <UgcTermsCard
        id={id}
        shared={{
          price_kobo: campaign.priceKobo,
          places: campaign.places,
          applications_close_on: campaign.applicationsCloseOn,
          deliver_by: campaign.deliverBy,
          states: campaign.states,
          content_style: campaign.contentStyle,
        }}
        terms={campaign.ugc}
        nicheNames={nicheNames}
        viewer="creator"
        draftsRequired={campaign.draftsRequired}
      />
    ) : null;

  return (
    <>
      <PageHeader
        title={campaign.title}
        crumbs={[
          isCreator
            ? creatorUgc
              ? { href: "/ugc", label: "UGC jobs" }
              : { href: "/campaigns", label: "Campaigns" }
            : query.from === "review" || query.from === "reports"
              ? ADMIN_BACK[query.from]
              : { href: "/admin", label: "Admin" },
        ]}
        badge={
          !isCreator && (
            <StatusPill
              status={campaign.status}
              takenDown={Boolean(campaign.removedReason)}
            />
          )
        }
        lead={
          <span className="flex items-center gap-2 text-base text-muted">
            <BusinessLogo name={campaign.businessName} url={logoUrl} />
            <MapPin className="size-4 shrink-0" aria-hidden="true" />
            {campaign.businessName}, {campaign.businessCity},{" "}
            {stateLabel(campaign.businessState)}
          </span>
        }
      />

      {closed && (
        <Callout
          tone="info"
          icon={CircleAlert}
          title="No longer taking applications"
          className="mt-6"
        >
          {closedCampaignText(campaign.status)} You can still read it because
          you applied; your application and any hire aren’t affected.
        </Callout>
      )}

      <div className="mt-6 grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-3 xl:order-2 xl:sticky xl:top-0">
          <dl className="grid gap-4 rounded-card p-4 panel sm:grid-cols-3 sm:p-5 xl:grid-cols-1">
            {campaign.paymentModel === "per_click" &&
            campaign.cpcKobo !== null &&
            campaign.priceKobo !== null ? (
              <div>
                <dt className="text-sm text-muted">Pay per click</dt>
                <dd className="mt-1 font-display text-[1.75rem] leading-none font-semibold tracking-[-0.03em] text-ink tabular-nums">
                  {formatNaira(campaign.cpcKobo)}
                </dd>
                <dd className="mt-1.5 text-[0.8125rem] text-muted">
                  Up to {formatNaira(campaign.priceKobo)}, less our 5% fee
                </dd>
              </div>
            ) : (
              campaign.priceKobo !== null && (
                <div>
                  <dt className="text-sm text-muted">Pay per creator</dt>
                  <dd className="mt-1 font-display text-[1.75rem] leading-none font-semibold tracking-[-0.03em] text-ink tabular-nums">
                    {formatNaira(campaign.priceKobo)}
                  </dd>
                  <dd className="mt-1.5 text-[0.8125rem] text-muted">
                    You receive{" "}
                    {formatNaira(creatorReceivesKobo(campaign.priceKobo))} after
                    our 5% fee
                  </dd>
                </div>
              )
            )}
            <div>
              <dt className="flex items-center gap-1.5 text-sm text-muted">
                <Users className="size-4" aria-hidden="true" />
                {places ? "Places left" : "Creators"}
              </dt>
              <dd className="mt-1 font-display text-[1.75rem] leading-none font-semibold tracking-[-0.03em] text-ink tabular-nums">
                {places ? places.left : campaign.places}
              </dd>
              {places && (
                <dd className="mt-1.5 text-[0.8125rem] text-muted">
                  of {campaign.places}
                </dd>
              )}
            </div>
            <div>
              <dt className="flex items-center gap-1.5 text-sm text-muted">
                <CalendarClock className="size-4" aria-hidden="true" />
                Applications close
              </dt>
              <dd className="mt-1 font-display text-[1.75rem] leading-none font-semibold tracking-[-0.03em] text-ink tabular-nums">
                {formatDay(campaign.applicationsCloseOn)}
              </dd>
            </div>
          </dl>

          {creatorUgc && (
            <div className="xl:hidden">
              {creatorTermsCard("ugc-terms-title-narrow")}
            </div>
          )}
          {isCreator &&
            (application ? (
              <ApplicationPanel
                application={application}
                paymentModel={campaign.paymentModel}
                identityRequired={!verified}
                closed={closed}
                ugc={creatorUgc ? campaign.ugc : null}
                sampleLinks={sampleLinks}
              />
            ) : closed ? null : places?.left === 0 ? (
              <Callout
                tone="info"
                icon={CircleAlert}
                title="All places are filled"
              >
                The business has hired every creator it needed for this
                campaign, so it isn’t taking more applications.
              </Callout>
            ) : qualifies && creatorUgc ? (
              <section
                aria-labelledby="apply-title"
                className="rounded-card p-4 panel sm:p-5"
              >
                <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <BadgeCheck
                    className="size-4 text-brand-green"
                    aria-hidden="true"
                  />
                  You qualify for this job
                </p>
                <h2 id="apply-title" className="mt-2 mb-5 text-display-md">
                  Apply
                </h2>
                {campaign.ugc && campaign.priceKobo !== null ? (
                  <ApplyUgcForm
                    campaignId={campaign.id}
                    campaignPriceKobo={campaign.priceKobo}
                    terms={campaign.ugc}
                    samplesRequired={campaign.ugc.samples_required}
                    identityRequired={!verified}
                  />
                ) : (
                  <p className="text-sm text-muted">
                    This job’s terms can’t be shown right now, so you can’t
                    apply yet. Try again in a little while.
                  </p>
                )}
              </section>
            ) : qualifies && campaign.priceKobo !== null ? (
              <section
                aria-labelledby="apply-title"
                className="rounded-card p-4 panel sm:p-5"
              >
                <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <BadgeCheck
                    className="size-4 text-brand-green"
                    aria-hidden="true"
                  />
                  You qualify for this campaign
                </p>
                <h2 id="apply-title" className="mt-2 mb-5 text-display-md">
                  Apply
                </h2>
                <ApplyForm
                  campaignId={campaign.id}
                  campaignPriceKobo={campaign.priceKobo}
                  campaignCpcKobo={campaign.cpcKobo}
                  campaignMinCpcKobo={campaign.minCpcKobo}
                  paymentModel={campaign.paymentModel}
                  identityRequired={!verified}
                />
              </section>
            ) : (
              <Callout
                tone="info"
                icon={CircleAlert}
                title="You don’t qualify yet"
                action={
                  <Link href="/profile" className="link">
                    Update your profile
                  </Link>
                }
              >
                <ul className="list-disc space-y-1 pl-5">
                  {campaign.problems.map((p, i) => (
                    <li key={i}>
                      {problemText(p, { nicheNames, states: campaign.states })}
                      {p.code === "low_views" && (
                        <>
                          {" "}
                          <Link
                            href={`/profile#audience-${p.platform}`}
                            className="link"
                          >
                            Request a recheck
                          </Link>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </Callout>
            ))}
        </div>
        <div className="space-y-3 xl:order-1">
          {campaign.paymentModel === "per_click" &&
            campaign.cpcKobo !== null &&
            campaign.priceKobo !== null && (
              <SectionCard id="clicks-title" title="Pay per click" padded>
                <PerClickTerms
                  cpcKobo={campaign.cpcKobo}
                  budgetKobo={campaign.priceKobo}
                  // Admins reviewing it see the whole link; creators the host.
                  destination={
                    campaign.destinationUrl ?? campaign.destinationHost
                  }
                  blockedChannels={campaign.blockedChannels}
                  deliverBy={campaign.deliverBy}
                  linkState={linkState}
                />
                <p className="mt-3 text-sm text-muted">
                  {!closed &&
                    "You can suggest a different price per click when you apply; the business decides. "}
                  You get your own short link when you start. Only real, unique
                  visits count; link previews, bots and repeat visits within 24
                  hours don’t.
                </p>
              </SectionCard>
            )}
          {campaign.paymentModel !== "per_click" &&
            campaign.destinationHost && (
              <SectionCard id="link-title" title="Link" padded>
                <p className="min-w-0 break-words text-ink">
                  Your short link sends people to {campaign.destinationHost}
                  <LinkSiteNote state={linkState} />
                </p>
              </SectionCard>
            )}
          {adminUgc ? (
            <UgcTermsCard
              shared={adminUgc.shared}
              terms={adminUgc.terms}
              nicheNames={nicheNames}
              viewer="admin"
            />
          ) : creatorUgc ? (
            // Below xl the same card sits above the apply form in the first
            // column (xl:hidden copy), so the terms are read before the tick.
            <div className="hidden xl:block">
              {creatorTermsCard("ugc-terms-title")}
            </div>
          ) : (
            <>
              <SectionCard id="timeline-title" title="Timeline" padded>
                <CampaignSchedule
                  start={campaign.postFrom}
                  liveFrom={lagosToday()}
                  deliverBy={campaign.deliverBy}
                  endsOn={campaign.endsOn}
                  today={lagosToday()}
                  checkpointsEnabled={campaign.checkpointsEnabled}
                  checkpointIntervalDays={campaign.checkpointIntervalDays}
                  checkpointEvidence={campaign.checkpointEvidence}
                  checkpointDates={campaign.checkpointDates}
                  finalRequirements={campaign.finalRequirements}
                />
              </SectionCard>
              <SectionCard id="posts-title" title="What you post" padded>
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
                  {campaign.draftsRequired && (
                    <p className="mt-4 flex items-start gap-2 rounded-card bg-surface-soft p-3 text-sm text-ink">
                      <ClipboardCheck
                        className="mt-0.5 size-4 shrink-0"
                        aria-hidden="true"
                      />
                      {isCreator
                        ? DRAFT_CREATOR_TERM
                        : DRAFT_CREATOR_TERM_THIRD_PERSON}
                    </p>
                  )}
                </div>
              </SectionCard>

              <SectionCard id="who-title" title="Who can apply" padded>
                <div>
                  <RequirementList
                    platforms={campaign.platforms}
                    verifiedOnly={campaign.verifiedOnly}
                    viewsFitOnly={campaign.viewsFitOnly}
                    nicheNames={nicheNames}
                    states={campaign.states}
                    problems={isCreator ? campaign.problems : undefined}
                  />
                </div>
              </SectionCard>
            </>
          )}

          <SectionCard id="brief-title" title="Brief" padded>
            {campaign.revisedAt && (
              <p className="mt-2 text-sm text-muted">
                Edited {formatDate(campaign.revisedAt)}
              </p>
            )}
            <p className="max-w-[65ch] whitespace-pre-line">{campaign.brief}</p>
            {campaign.guidelines && (
              <>
                <h3 className="mt-6 font-semibold text-ink">
                  Notes from the business
                </h3>
                <p className="mt-1 max-w-[65ch] whitespace-pre-line">
                  {campaign.guidelines}
                </p>
              </>
            )}
          </SectionCard>

          <CampaignAttachmentsCard
            campaignId={campaign.id}
            campaignTitle={campaign.title}
            // Only admins get here other than creators (businesses are sent away).
            removeAction={isCreator ? undefined : removeAttachmentAction}
          />

          {!isCreator && campaign.status === "pending_review" && (
            <SectionCard id="review-title" title="Review this campaign" padded>
              <p className="mb-4 text-sm text-muted">
                Read the brief and open each attachment, then approve it or send
                it back with a note the business sees.
              </p>
              <CampaignReviewActions campaignId={campaign.id} />
            </SectionCard>
          )}

          {businessRating && (
            <SectionCard
              id="business-ratings-title"
              title={`Ratings for ${campaign.businessName}`}
              padded
            >
              <p className="text-sm text-muted">
                From creators who worked with them on Pitchype, one per creator.
              </p>
              <RatingSummary
                summary={businessRating}
                className="mt-3 font-semibold"
              />
              {businessRatings.length > 0 && (
                <div className="mt-5 max-w-[65ch]">
                  <RatingList
                    ratings={businessRatings}
                    ratedName={campaign.businessName}
                  />
                </div>
              )}
            </SectionCard>
          )}

          {isCreator && (
            <div className="max-w-xl pt-6">
              <CampaignReportForm campaignId={campaign.id} />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/** A listed campaign that has closed, for a creator who never applied. */
function ClosedCampaign() {
  return (
    <>
      <PageHeader
        title="Campaign"
        crumbs={[{ href: "/campaigns", label: "Campaigns" }]}
      />
      <Callout
        tone="info"
        icon={CircleAlert}
        title="This campaign isn’t taking applications any more"
        className="mt-6"
        action={
          <Link href="/campaigns" className="link">
            Browse open campaigns
          </Link>
        }
      >
        The business has closed or paused it, or the date to apply has passed.
      </Callout>
    </>
  );
}
