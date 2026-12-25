import { Clapperboard, Link2, MousePointerClick, Rocket } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ActionCard } from "@/components/ui/action-card";
import { buttonVariants } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { requireRole } from "@/lib/auth";
import { lagosToday } from "@/lib/campaign";
import { campaignGoal, CAMPAIGN_GOALS } from "@/lib/campaign-goals";
import { isTrustedBusiness } from "@/lib/db/campaigns";
import { listClickPrices } from "@/lib/db/click-prices";
import { listNiches } from "@/lib/db/creators";

import { CampaignForm } from "../campaign-form";
import { UgcCampaignForm } from "../ugc-campaign-form";
import {
  CardGridSkeleton,
  HeaderSkeleton,
  PageLoading,
} from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "New campaign" };

type SearchParams = Promise<{ type?: string; goal?: string }>;

const GOAL_LOOK = {
  launch: { icon: Rocket, tone: "lilac" },
  ads: { icon: Clapperboard, tone: "mint" },
  visits: { icon: MousePointerClick, tone: "sun" },
} as const;

const BLANK_LINK =
  "inline-flex min-h-11 items-center font-semibold text-ink underline underline-offset-4";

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
            <CardGridSkeleton variant="action" count={3} />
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
  const params = await searchParams;
  const goal = campaignGoal(params.goal);
  // A goal decides the form. Without one, ?type= opens a blank form.
  const type = goal?.type ?? params.type;

  // Anything else asks what the business wants to achieve.
  if (type !== "ugc" && type !== "influencer") {
    return (
      <>
        <PageHeader
          title="New campaign"
          lead="What do you want to achieve?"
          crumbs={[{ href: "/business/campaigns", label: "Campaigns" }]}
        />
        <div className="grid gap-4 sm:grid-cols-3">
          {CAMPAIGN_GOALS.map((option) => (
            <ActionCard
              key={option.goal}
              href={`/business/campaigns/new?goal=${option.goal}`}
              icon={GOAL_LOOK[option.goal].icon}
              tone={GOAL_LOOK[option.goal].tone}
              title={option.title}
            >
              {option.summary}
            </ActionCard>
          ))}
        </div>
        <p className="mt-6 flex flex-wrap items-center gap-x-5 text-ink">
          Or start blank:
          <Link
            href="/business/campaigns/new?type=influencer"
            className={BLANK_LINK}
          >
            Influencer campaign
          </Link>
          <Link href="/business/campaigns/new?type=ugc" className={BLANK_LINK}>
            UGC campaign
          </Link>
        </p>
      </>
    );
  }

  const [niches, trusted, clickPrices] = await Promise.all([
    listNiches(),
    isTrustedBusiness(user.id),
    listClickPrices(),
  ]);
  return (
    <>
      <PageHeader
        title={type === "ugc" ? "New UGC campaign" : "New campaign"}
        crumbs={[{ href: "/business/campaigns", label: "Campaigns" }]}
        lead={
          goal && (
            <>
              Set up to {goal.setUpTo}. Change anything you like.{" "}
              <Link
                href="/business/campaigns/new"
                className="font-semibold text-ink underline underline-offset-4"
              >
                Change goal
              </Link>
            </>
          )
        }
      />
      {goal?.goal === "visits" && (
        // A link that isn't allowed is only refused on submit, so say it now.
        <Callout
          tone="attention"
          icon={Link2}
          title="Check your link first"
          className="mb-6"
          action={
            <Link
              href="/account#websites"
              className={buttonVariants({ variant: "secondary" })}
            >
              Verify your website
            </Link>
          }
        >
          Your link has to be on a website you’ve verified, or on a platform we
          support.
        </Callout>
      )}
      {type === "ugc" ? (
        <UgcCampaignForm
          // A different goal is a different form: don't keep what was chosen.
          key={goal?.goal ?? "blank"}
          niches={niches}
          today={lagosToday()}
          trusted={trusted}
          preset={goal?.type === "ugc" ? goal.preset : undefined}
        />
      ) : (
        <CampaignForm
          key={goal?.goal ?? "blank"}
          niches={niches}
          clickPrices={clickPrices}
          today={lagosToday()}
          trusted={trusted}
          preset={goal?.type === "influencer" ? goal.preset : undefined}
        />
      )}
    </>
  );
}
