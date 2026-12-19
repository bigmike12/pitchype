import { TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { requireRole } from "@/lib/auth";
import { lagosToday } from "@/lib/campaign";
import { clickWindowEnded } from "@/lib/campaign";
import { getCampaignAttachments } from "@/lib/db/campaign-files";
import { getOwnCampaign, isTrustedBusiness } from "@/lib/db/campaigns";
import { listNiches } from "@/lib/db/creators";
import { getOwnUgcCampaign } from "@/lib/db/ugc";

import { CampaignForm } from "../../campaign-form";
import { UgcCampaignForm } from "../../ugc-campaign-form";
import { LiveEditForm } from "./live-edit-form";
import {
  FormSkeleton,
  HeaderSkeleton,
  PageLoading,
} from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Edit campaign" };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{ attachments?: string }>;

export default function EditCampaignPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  return (
    // Wide enough for the campaign builder's summary column; the live-edit
    // form keeps the reading width itself.
    <div className="max-w-6xl">
      <Suspense
        fallback={
          <PageLoading label="Loading the campaign…">
            <HeaderSkeleton crumbs />
            <FormSkeleton fields={4} />
          </PageLoading>
        }
      >
        <EditCampaign params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function EditCampaign({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const user = await requireRole("business");
  const { id } = await params;
  // The draft was saved but its attachments weren't (saveCampaignAction).
  const attachmentsFailed = (await searchParams).attachments === "failed";
  const campaign = await getOwnCampaign(user.id, id);
  if (!campaign) notFound();
  if (campaign.campaignType === "ugc") {
    return <EditUgcDraft campaignId={campaign.id} userId={user.id} />;
  }
  if (!["draft", "open", "paused"].includes(campaign.status)) {
    redirect(`/business/campaigns/${campaign.id}`);
  }

  // Read once so the form below and its key agree.
  const attachments =
    campaign.status === "draft"
      ? await getCampaignAttachments(campaign.id, campaign.title)
      : null;
  // A fresh form whenever what's saved changes or a save failed, so the
  // attachments field starts from the database, not from what the person
  // had on screen before the redirect.
  const formKey = [
    attachmentsFailed ? "failed" : "ok",
    ...(attachments?.links.map((link) => link.id) ?? []),
    attachments?.pdf?.id ?? "",
    ...(attachments?.images.map((image) => image.id) ?? []),
  ].join("|");

  return (
    <>
      <PageHeader
        title={
          campaign.status === "draft" ? "Edit draft" : "Edit live campaign"
        }
        crumbs={[
          { href: "/business/campaigns", label: "Campaigns" },
          { href: `/business/campaigns/${campaign.id}`, label: campaign.title },
        ]}
        lead={
          campaign.status === "draft"
            ? undefined
            : "Price, requirements and what creators post are locked now that it’s live, so nobody applies to one thing and gets another."
        }
      />
      {campaign.status === "draft" ? (
        <div className="space-y-6">
          {attachmentsFailed && (
            <Callout
              tone="danger"
              icon={TriangleAlert}
              title="Your campaign was saved, but its attachments weren’t. Please add them again."
            />
          )}
          <CampaignForm
            key={formKey}
            niches={await listNiches()}
            today={lagosToday()}
            campaign={campaign}
            attachments={attachments}
            trusted={await isTrustedBusiness(user.id)}
          />
        </div>
      ) : (
        <div className="max-w-3xl">
          <LiveEditForm
            campaign={{
              ...campaign,
              deliverByLocked:
                campaign.paymentModel === "per_click" &&
                clickWindowEnded(campaign.deliverBy),
            }}
          />
        </div>
      )}
    </>
  );
}

/**
 * A UGC campaign opens in its own form, never the influencer one. Only a
 * draft can be edited: its brief and usage rights lock when it is submitted.
 */
async function EditUgcDraft({
  campaignId,
  userId,
}: {
  campaignId: string;
  userId: string;
}) {
  const campaign = await getOwnUgcCampaign(campaignId);
  if (!campaign) notFound();
  if (campaign.status !== "draft")
    redirect(`/business/campaigns/${campaignId}`);
  return (
    <>
      <PageHeader
        title="Edit draft"
        crumbs={[
          { href: "/business/campaigns", label: "Campaigns" },
          {
            href: `/business/campaigns/${campaignId}`,
            label: campaign.shared.title,
          },
        ]}
      />
      <UgcCampaignForm
        niches={await listNiches()}
        today={lagosToday()}
        trusted={await isTrustedBusiness(userId)}
        initial={{ ...campaign, id: campaignId }}
      />
    </>
  );
}
