import { Clapperboard, Megaphone } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { ActionCard } from "@/components/ui/action-card";
import { PageHeader } from "@/components/ui/page-header";
import { requireRole } from "@/lib/auth";
import { lagosToday } from "@/lib/campaign";
import { isTrustedBusiness } from "@/lib/db/campaigns";
import { listNiches } from "@/lib/db/creators";

import { CampaignForm } from "../campaign-form";
import { UgcCampaignForm } from "../ugc-campaign-form";
import {
  CardGridSkeleton,
  HeaderSkeleton,
  PageLoading,
} from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "New campaign" };

type SearchParams = Promise<{ type?: string }>;

export default function NewCampaignPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    // Wide enough for the campaign builder's summary column.
    <div className="max-w-6xl">
      <Suspense
        fallback={
          <PageLoading label="Loading…">
            <HeaderSkeleton crumbs />
            <CardGridSkeleton variant="action" count={2} />
          </PageLoading>
        }
      >
        <NewCampaign searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewCampaign({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireRole("business");
  const { type } = await searchParams;

  // Anything but a known type asks which kind of campaign it is.
  if (type !== "ugc" && type !== "influencer") {
    return (
      <>
        <PageHeader
          title="New campaign"
          lead="What kind of campaign do you want to run?"
          crumbs={[{ href: "/business/campaigns", label: "Campaigns" }]}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <ActionCard
            href="/business/campaigns/new?type=influencer"
            icon={Megaphone}
            tone="lilac"
            title="Influencer campaign"
          >
            Creators post about you on their own accounts, and you choose them
            by their platforms and followers.
          </ActionCard>
          <ActionCard
            href="/business/campaigns/new?type=ugc"
            icon={Clapperboard}
            tone="mint"
            title="UGC campaign"
          >
            Creators make videos or images for you to use in your own ads and
            pages, and you choose them by their sample work.
          </ActionCard>
        </div>
      </>
    );
  }

  const [niches, trusted] = await Promise.all([
    listNiches(),
    isTrustedBusiness(user.id),
  ]);
  return (
    <>
      <PageHeader
        title={type === "ugc" ? "New UGC campaign" : "New campaign"}
        crumbs={[{ href: "/business/campaigns", label: "Campaigns" }]}
      />
      {type === "ugc" ? (
        <UgcCampaignForm
          niches={niches}
          today={lagosToday()}
          trusted={trusted}
        />
      ) : (
        <CampaignForm niches={niches} today={lagosToday()} trusted={trusted} />
      )}
    </>
  );
}
