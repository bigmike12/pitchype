import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BadgeCheck,
  BellRing,
  Banknote,
  Building2,
  Coins,
  EyeOff,
  PanelTop,
  Flag,
  MessageSquarePlus,
  Gavel,
  LockKeyhole,
  Megaphone,
  ShieldAlert,
  UserCheck,
  Users,
} from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/ui/page-header";
import {
  HeaderSkeleton,
  PageLoading,
  Skeleton,
} from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { requireRole } from "@/lib/auth";
import {
  listCampaignsForReview,
  listOpenCampaignReports,
} from "@/lib/db/campaigns";
import { countOpenAlerts } from "@/lib/db/admin-alerts";
import { getPlatformOverview } from "@/lib/db/admin-overview";
import { countOpenDisputes } from "@/lib/db/disputes";
import { countIdentityAttention } from "@/lib/db/identity";
import { getStandingReview } from "@/lib/db/moderation";
import { countEscrowEngagements } from "@/lib/db/money";
import { countPayoutsAwaitingApproval } from "@/lib/db/payouts";
import { listHomeCreatorPicks } from "@/lib/db/creators";
import { countNewFeedback } from "@/lib/db/feedback";
import { listRatingReports } from "@/lib/db/ratings";
import { listHiddenCreators, listOpenReports } from "@/lib/db/reports";
import { listVerificationQueue } from "@/lib/db/verification";
import { formatNaira } from "@/lib/money";
import { isPaymentTestMode } from "@/lib/payment-test-mode";

export const metadata: Metadata = { title: "Admin" };

export default function AdminPage() {
  return (
    <div className="max-w-4xl">
      <Suspense
        fallback={
          <PageLoading label="Loading…">
            <HeaderSkeleton />
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                <Skeleton key={i} className="h-28 rounded-card" />
              ))}
            </div>
          </PageLoading>
        }
      >
        <Overview />
      </Suspense>
    </div>
  );
}

// The admin area's front page: platform counts and money from real records,
// then how much waits in each queue, each queue figure a link to the page that
// handles it. Nothing is decided here.
async function Overview() {
  await requireRole("admin");
  const [
    standing,
    campaignsToReview,
    queue,
    reports,
    campaignReports,
    ratingReports,
    hidden,
    payouts,
    escrow,
    disputes,
    identity,
    overview,
    newFeedback,
    homePicks,
    alerts,
  ] = await Promise.all([
    getStandingReview(),
    listCampaignsForReview(),
    listVerificationQueue(),
    listOpenReports(),
    listOpenCampaignReports(),
    listRatingReports(),
    listHiddenCreators(),
    countPayoutsAwaitingApproval(),
    countEscrowEngagements(),
    countOpenDisputes(),
    countIdentityAttention(),
    getPlatformOverview(),
    countNewFeedback(),
    listHomeCreatorPicks(),
    countOpenAlerts(),
  ]);
  const testMode = isPaymentTestMode();
  const modeNote = testMode ? " · Test mode" : "";

  return (
    <>
      <PageHeader
        title="Admin"
        lead="How the platform is doing, and what is waiting on an admin."
      />

      <h2 className="mb-3 text-[0.9375rem] font-semibold text-ink">Platform</h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard
          label="Businesses"
          value={String(overview.businesses)}
          detail="Signed up"
          icon={Building2}
          tone="sky"
        />
        <StatCard
          label="Creators"
          value={String(overview.creators)}
          detail="Signed up"
          icon={Users}
          tone="lilac"
        />
        <StatCard
          label="Campaigns"
          value={String(overview.campaignsTotal)}
          detail={`${overview.campaignsLive} live`}
          icon={Megaphone}
          tone="sun"
        />
      </div>

      <h2 className="mt-6 mb-3 text-[0.9375rem] font-semibold text-ink">
        Money so far
      </h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard
          label="Paid in by businesses"
          value={formatNaira(overview.paidInKobo)}
          detail={`Card payments${modeNote}`}
          icon={ArrowDownToLine}
          tone="mint"
        />
        <StatCard
          label="Paid out to creators"
          value={formatNaira(overview.paidOutKobo)}
          detail={`Paid payouts, after transfer costs${modeNote}`}
          icon={ArrowUpFromLine}
          tone="peach"
        />
        <StatCard
          label="Pitchype revenue"
          value={formatNaira(overview.netRevenueKobo)}
          detail={`Our fees and card surcharges, less Paystack’s charges and refunds${modeNote}`}
          icon={Coins}
          tone="sun"
          emphasis
        />
      </div>

      <h2 className="mt-6 mb-3 text-[0.9375rem] font-semibold text-ink">
        Review
      </h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard
          label="Alerts"
          value={String(alerts)}
          detail={
            alerts > 0 ? "Payments and checks to look at" : "Nothing to look at"
          }
          icon={BellRing}
          tone="rose"
          href="/admin/alerts"
        />
        <StatCard
          label="Appeals and suspensions"
          value={String(standing.appeals.length + standing.suspended.length)}
          detail={`${standing.appeals.length} ${standing.appeals.length === 1 ? "appeal" : "appeals"}, ${standing.suspended.length} suspended`}
          icon={ShieldAlert}
          tone="rose"
          href="/admin/standing"
        />
        <StatCard
          label="Campaigns to review"
          value={String(campaignsToReview.length)}
          detail="First campaigns waiting"
          icon={Megaphone}
          tone="sun"
          href="/admin/campaigns"
        />
        <StatCard
          label="Handles to verify"
          value={String(queue.length)}
          detail="Oldest first"
          icon={BadgeCheck}
          tone="sky"
          href="/admin/verification"
        />
        <StatCard
          label="Identity to review"
          value={String(identity)}
          detail="Held checks, screenings, caps"
          icon={UserCheck}
          tone="mint"
          href="/admin/identity"
        />
        <StatCard
          label="Open reports"
          value={String(
            reports.length + campaignReports.length + ratingReports.length,
          )}
          detail={`${reports.length} on creators, ${campaignReports.length} on campaigns, ${ratingReports.length} on ratings`}
          icon={Flag}
          tone="peach"
          href="/admin/reports"
        />
        <StatCard
          label="New feedback"
          value={String(newFeedback)}
          detail="Ideas and problems to triage"
          icon={MessageSquarePlus}
          tone="lilac"
          href="/admin/feedback"
        />
        <StatCard
          label="Hidden profiles"
          value={String(hidden.length)}
          detail="Out of the directory"
          icon={EyeOff}
          tone="lilac"
          href="/admin/hidden"
        />
      </div>

      <h2 className="mt-6 mb-3 text-[0.9375rem] font-semibold text-ink">
        Money
      </h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard
          label="Payouts to approve"
          value={String(payouts)}
          detail={payouts > 0 ? "Review and approve" : "See all payouts"}
          icon={Banknote}
          tone="mint"
          href="/admin/money/payouts"
        />
        <StatCard
          label="Hires in escrow"
          value={String(escrow)}
          detail="Paid for, not settled yet"
          icon={LockKeyhole}
          tone="lilac"
          href="/admin/money/escrow"
        />
        <StatCard
          label="Open disputes"
          value={String(disputes)}
          detail={disputes > 0 ? "Read and decide" : "Oldest first"}
          icon={Gavel}
          tone="rose"
          href="/admin/disputes"
        />
      </div>

      <h2 className="mt-6 mb-3 text-[0.9375rem] font-semibold text-ink">
        Site
      </h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard
          label="Home page creators"
          value={`${homePicks.length} of 4`}
          detail="Picked by an admin; the rest fill themselves"
          icon={PanelTop}
          tone="sky"
          href="/admin/home-creators"
        />
      </div>
    </>
  );
}
