import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AdminCheckpoints } from "@/components/checkpoints/admin-checkpoints";
import { AdminDrafts } from "@/components/drafts/admin-drafts";
import { DisputeThread } from "@/components/engagement/dispute-thread";
import { AgreementCard } from "@/components/ugc/agreement-card";
import { PageHeader } from "@/components/ui/page-header";
import { ClickSummary } from "@/components/clicks/click-summary";
import { SectionCard } from "@/components/ui/section-card";
import { requireRole } from "@/lib/auth";
import { getEngagementClicks } from "@/lib/db/clicks";
import { getEngagementDetails } from "@/lib/db/applications";
import { getDispute } from "@/lib/db/disputes";
import { getEscrowEngagement } from "@/lib/db/money";
import { listSubmissions } from "@/lib/db/submissions";
import { getUsageAgreement } from "@/lib/db/ugc";

import { addAdminStatementAction } from "../actions";
import { removeSubmissionVideoAction } from "../video-actions";
import { DecideForm } from "../decide-form";

export const metadata: Metadata = { title: "Dispute" };

export default async function AdminDisputePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireRole("admin");
  const { id } = await params;
  const dispute = await getDispute(id);
  if (!dispute) notFound();
  const [hire, rounds, agreement] = await Promise.all([
    getEngagementDetails(dispute.engagementId),
    listSubmissions(dispute.engagementId),
    // Null for an influencer hire: only a UGC hire has a usage agreement.
    getUsageAgreement(dispute.engagementId),
  ]);
  if (!hire) notFound();
  // The fee snapshot and the funding charge the decision is previewed from.
  const escrow =
    dispute.status === "open" ? await getEscrowEngagement(hire.id) : null;
  // A per-click hire is paid for its counted clicks; the decision previews that.
  const clicks =
    dispute.status === "open" ? await getEngagementClicks(hire.id) : null;

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Dispute"
        crumbs={[{ href: "/admin/disputes", label: "Disputes" }]}
        lead={`“${hire.campaign.title}”: ${hire.business.name} hired ${hire.creator.name}.`}
        actions={
          <Link
            href={`/admin/money/engagements/${hire.id}`}
            className="link inline-flex min-h-11 items-center text-sm font-semibold"
          >
            Money trail
          </Link>
        }
      />
      <DisputeThread
        dispute={dispute}
        hire={hire}
        rounds={rounds}
        viewer={{ id: user.id, role: "admin" }}
        statementAction={addAdminStatementAction}
        removeVideoAction={removeSubmissionVideoAction}
      />
      {agreement && (
        <div className="mt-4">
          <AgreementCard agreement={agreement} viewer="admin" />
        </div>
      )}
      <AdminDrafts engagementId={hire.id} className="mt-4" />
      <AdminCheckpoints
        engagementId={hire.id}
        campaign={hire.campaign}
        className="mt-4"
      />
      {clicks && (
        <SectionCard id="clicks-title" title="Clicks" padded className="mt-4">
          <ClickSummary stats={clicks} viewer="admin" />
        </SectionCard>
      )}
      {dispute.status === "open" && (
        <SectionCard
          id="decide-title"
          title="Decide this dispute"
          anchor="decide"
          padded
          className="mt-4"
        >
          {escrow &&
          escrow.businessFeeKobo !== null &&
          escrow.creatorFeeBps !== null &&
          escrow.creatorMinFeeKobo !== null ? (
            <DecideForm
              disputeId={dispute.id}
              facts={{
                agreedPriceKobo: escrow.agreedPriceKobo,
                businessFeeKobo: escrow.businessFeeKobo,
                creatorFeeBps: escrow.creatorFeeBps,
                creatorMinFeeKobo: escrow.creatorMinFeeKobo,
                paystackChargeKobo: escrow.paystackChargeKobo,
                clickEarnedKobo: clicks?.earnedKobo ?? null,
              }}
              clicks={
                clicks
                  ? { billable: clicks.billable, earnedKobo: clicks.earnedKobo }
                  : null
              }
            />
          ) : (
            <p className="text-sm text-danger">
              This hire’s escrow or fee details can’t be read, so it can’t be
              decided here. Open its money trail.
            </p>
          )}
        </SectionCard>
      )}
    </div>
  );
}
