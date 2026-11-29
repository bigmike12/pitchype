import { Star } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { RatingSummary } from "@/components/ratings/rating-summary";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { SectionCard } from "@/components/ui/section-card";
import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
} from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth";
import { ownRatingSummary, ownReceivedRatings } from "@/lib/db/ratings";
import { pageOf, pagedHref, parsePage } from "@/lib/paging";

import { ReceivedRatingItem } from "./received-rating";

export const metadata: Metadata = { title: "Ratings" };

const PAGE_SIZE = 10;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function RatingsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <div className="max-w-3xl">
      <Suspense
        fallback={
          <PageLoading label="Loading ratings…">
            <HeaderSkeleton />
            <PanelSkeleton lines={2} />
            <PanelSkeleton lines={4} className="mt-6" />
          </PageLoading>
        }
      >
        <Ratings searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

// The signed-in business's or creator's own ratings: their summary, as the
// other side sees it, then every revealed rating they received (not one per
// rater), each with a reply and a report.
async function Ratings({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  if (user.role === "admin") redirect("/admin/reports?about=ratings");
  const [summary, ratings, query] = await Promise.all([
    ownRatingSummary(),
    ownReceivedRatings(),
    searchParams,
  ]);
  const paged = pageOf(ratings, parsePage(query.page), PAGE_SIZE);
  const business = user.role === "business";
  const others = business ? "creators" : "businesses";
  const hireHref = (engagementId: string) =>
    business
      ? `/business/engagements/${engagementId}`
      : `/jobs/${engagementId}`;

  return (
    <>
      <PageHeader
        title="Ratings"
        lead={`What ${others} said after working with you, and your replies.`}
      />

      <div className="space-y-6">
        <SectionCard id="summary-title" title="Your rating" padded>
          <RatingSummary summary={summary} className="text-lg font-semibold" />
          <p className="mt-2 text-sm text-muted">
            {business ? "Creators" : "Businesses"} see your average once 3
            different {others} have rated you. Each counts once, by their latest
            rating. Ratings Pitchype removed don’t count.
          </p>
        </SectionCard>

        {ratings.length === 0 ? (
          <EmptyState
            icon={Star}
            tone="sun"
            title="Ratings you receive will show here"
          >
            <p>
              After a hire ends, you and the other side can rate each other.
              Ratings show once you’ve both rated, or 14 days after the hire
              ends.
            </p>
          </EmptyState>
        ) : (
          <SectionCard id="received-title" title="Ratings you’ve received">
            <ul className="divide-y divide-hairline">
              {paged.items.map((rating) => (
                <ReceivedRatingItem
                  key={rating.ratingId}
                  rating={rating}
                  hireHref={hireHref(rating.engagementId)}
                  hireWord={business ? "hire" : "job"}
                />
              ))}
            </ul>
            <Pagination
              page={paged.page}
              pages={paged.pages}
              total={paged.total}
              pageSize={PAGE_SIZE}
              noun={["rating", "ratings"]}
              hrefFor={(page) => pagedHref("/ratings", {}, page)}
              framed
            />
          </SectionCard>
        )}
      </div>
    </>
  );
}
