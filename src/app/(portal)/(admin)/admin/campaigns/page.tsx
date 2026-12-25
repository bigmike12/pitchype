import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Chip } from "@/components/brand/fragments";
import { RightsSummary } from "@/components/ugc/rights-summary";
import { PageHeader } from "@/components/ui/page-header";
import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
} from "@/components/ui/skeleton";
import { requireRole } from "@/lib/auth";
import { attachmentSummary } from "@/lib/campaign";
import { formatDateTime } from "@/lib/creator-profile";
import {
  countCampaignAttachments,
  type AttachmentCounts,
} from "@/lib/db/campaign-files";
import { destinationState } from "@/lib/db/domains";
import { linkChecksFor, type LinkCheck } from "@/lib/db/link-scans";
import type { DestinationState } from "@/lib/domain-verify";
import {
  listCampaignsForReview,
  type CampaignForReview,
} from "@/lib/db/campaigns";
import { getOwnUgcCampaign } from "@/lib/db/ugc";
import { formatNaira } from "@/lib/money";
import { pageOf, pagedHref, parsePage } from "@/lib/paging";
import { UGC_CONTENT_FORMATS, type UgcCampaignInput } from "@/lib/ugc";

import { QUEUE_PAGE_SIZE, QueueCard } from "../queue";
import { CampaignReviewActions } from "./review-actions";

export const metadata: Metadata = { title: "Campaigns to review" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function CampaignReviewPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <div className="max-w-4xl">
      <Suspense
        fallback={
          <PageLoading label="Loading campaigns…">
            <HeaderSkeleton />
            <div className="space-y-3">
              <PanelSkeleton lines={3} />
              <PanelSkeleton lines={3} />
            </div>
          </PageLoading>
        }
      >
        <CampaignReview searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function CampaignReview({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireRole("admin");
  const [campaigns, query] = await Promise.all([
    listCampaignsForReview(),
    searchParams,
  ]);
  const paged = pageOf(campaigns, parsePage(query.page), QUEUE_PAGE_SIZE);
  const attachments = await countCampaignAttachments(
    paged.items.map((c) => c.id),
  );
  const linkChecks = await linkChecksFor(paged.items);
  // A UGC campaign is judged on its brief and the rights asked for, so the
  // queue shows both; the whole brief is on the campaign page.
  const ugcTerms = new Map<string, UgcCampaignInput | "unavailable">(
    await Promise.all(
      paged.items
        .filter((c) => c.campaignType === "ugc")
        .map(async (c) => {
          // One campaign's terms failing to load must not hide the queue, but
          // the row must say so: an admin must not approve rights unseen.
          try {
            const ugc = await getOwnUgcCampaign(c.id);
            return [c.id, ugc ?? "unavailable"] as const;
          } catch (error) {
            console.error(
              "admin campaigns: ugc terms failed",
              error instanceof Error ? error.message : error,
            );
            return [c.id, "unavailable"] as const;
          }
        }),
    ),
  );
  const linkStates = new Map<string, DestinationState>(
    await Promise.all(
      paged.items
        .filter((c) => c.destinationUrl)
        .map(
          async (c) =>
            [
              c.id,
              await destinationState(c.businessId, c.destinationUrl ?? ""),
            ] as const,
        ),
    ),
  );

  return (
    <>
      <PageHeader
        title="Campaigns to review"
        lead="A business’s first campaign waits here, every pay-per-click campaign, every campaign with attachments and every campaign whose link is on another platform (Instagram, Spotify, a Shopify store) rather than a verified website. Later fixed-price campaigns from an approved business go live without review when nothing is attached."
      />
      <p className="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <Link href="/admin/campaigns/platforms" className="link">
          Platform links that wait for review
        </Link>
        <Link href="/admin/campaigns/click-prices" className="link">
          Click prices by niche
        </Link>
      </p>
      <QueueCard
        id="campaign-review-title"
        title="Waiting for review"
        note="Read it, then approve it or send it back with a note the business sees. Open each link to check where it goes."
        empty="Nothing waiting."
        paged={paged}
        noun={["campaign", "campaigns"]}
        hrefFor={(page) => pagedHref("/admin/campaigns", {}, page)}
      >
        {(c) => (
          <CampaignReviewItem
            key={c.id}
            campaign={c}
            attachments={attachments.get(c.id)}
            linkState={linkStates.get(c.id)}
            linkChecks={linkChecks.get(c.id)}
            ugc={ugcTerms.get(c.id)}
          />
        )}
      </QueueCard>
    </>
  );
}

function CampaignReviewItem({
  campaign,
  attachments,
  linkState,
  linkChecks,
  ugc,
}: {
  campaign: CampaignForReview;
  attachments?: AttachmentCounts;
  linkState?: DestinationState;
  linkChecks?: LinkCheck[];
  ugc?: UgcCampaignInput | "unavailable";
}) {
  return (
    <li className="p-4 sm:p-5">
      <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
        <Link href={`/campaigns/${campaign.id}?from=review`} className="link">
          {campaign.title}
        </Link>
        {campaign.campaignType === "ugc" && <Chip>UGC</Chip>}
      </p>
      <p className="text-sm text-muted">
        {campaign.businessName}, submitted{" "}
        {formatDateTime(campaign.submittedAt)}
      </p>
      {ugc === "unavailable" && (
        <p className="mt-2 text-sm text-ink">
          Terms couldn’t load; open the campaign to read them.
        </p>
      )}
      {ugc && ugc !== "unavailable" && (
        <div className="mt-2 space-y-2 text-sm text-ink">
          <p>
            {ugc.terms.deliverables_per_creator}{" "}
            {ugc.terms.deliverables_per_creator === 1 ? "piece" : "pieces"} (
            {UGC_CONTENT_FORMATS.find(
              (f) => f.value === ugc.terms.content_format,
            )?.label.toLowerCase()}
            ) per creator for {formatNaira(ugc.shared.price_kobo)}, for{" "}
            {ugc.shared.places}{" "}
            {ugc.shared.places === 1 ? "creator" : "creators"}. Product:{" "}
            {ugc.terms.product}.
          </p>
          <p className="text-muted">The business asks for:</p>
          <RightsSummary terms={ugc.terms} />
          <p>Open the campaign to read the whole brief and the terms.</p>
        </div>
      )}
      {campaign.destinationUrl && linkState && (
        <p className="mt-1 text-sm text-ink">
          Link: {campaign.destinationUrl}.{" "}
          {linkState === "verified"
            ? "The business has verified this website."
            : "This is a page on another platform, not a verified website: check that it belongs to the business."}
        </p>
      )}
      {linkChecks && (
        <ul className="mt-1 space-y-0.5 text-sm text-ink">
          {linkChecks.map((l) => (
            <li key={l.url} className="break-words">
              {l.url}:{" "}
              {l.state === "unsafe"
                ? `flagged by the safety check (${l.threats.join(", ").toLowerCase().replaceAll("_", " ")})`
                : l.state === "clean"
                  ? "the safety check found nothing"
                  : "not checked: look at it yourself"}
            </li>
          ))}
        </ul>
      )}
      {attachments && (
        <p className="mt-1 text-sm text-ink">
          Attachments: {attachmentSummary(attachments)}. Open the campaign to
          check them.
        </p>
      )}
      <div className="mt-4">
        <CampaignReviewActions campaignId={campaign.id} />
      </div>
    </li>
  );
}
