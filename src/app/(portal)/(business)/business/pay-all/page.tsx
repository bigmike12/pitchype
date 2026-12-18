import { Lock, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
} from "@/components/ui/skeleton";
import { requireRole } from "@/lib/auth";
import { getEngagementDetails, listMyHires } from "@/lib/db/applications";
import { getWalletBalance } from "@/lib/db/money";
import { hirePipeline } from "@/lib/home";
import { formatNaira } from "@/lib/money";

import { PayAllForm, type PayableHire } from "./pay-all-form";

const MAX_LISTED = 40;

export const metadata: Metadata = { title: "Pay for all hires" };

export default function PayAllPage() {
  return (
    <div className="max-w-2xl">
      <Suspense
        fallback={
          <PageLoading label="Loading your hires…">
            <HeaderSkeleton crumbs />
            <PanelSkeleton lines={5} />
          </PageLoading>
        }
      >
        <PayAll />
      </Suspense>
    </div>
  );
}

// One card payment for several hires waiting to be paid. Hires paid this way
// are funded exactly like hires paid one at a time (CLAUDE.md §6.6, "Paying
// several hires at once").
async function PayAll() {
  const user = await requireRole("business");
  // Unpaid and still inside their 48 hours, the most urgent first. Each is
  // read through engagement_details, which also knows the creator's name and
  // never shows a hire past its deadline as payable.
  const unpaid = hirePipeline(await listMyHires(user.id), new Date()).toPay;
  const details = await Promise.all(
    unpaid.slice(0, MAX_LISTED).map((hire) => getEngagementDetails(hire.id)),
  );
  const hires: PayableHire[] = details.flatMap((d) =>
    d && d.status === "awaiting_payment"
      ? [
          {
            id: d.id,
            campaignTitle: d.campaign.title,
            creatorName: d.creator.name,
            agreedPriceKobo: d.agreedPriceKobo,
            payBy: d.payBy,
          },
        ]
      : [],
  );
  const walletKobo = await getWalletBalance(user.id, "business_wallet");

  return (
    <>
      <PageHeader
        title="Pay for all hires"
        crumbs={[{ label: "Hiring board", href: "/business/board" }]}
        lead="Pay for the creators you’ve hired in one go, instead of one by one."
      />

      {walletKobo > 0 ? (
        <Callout
          tone="info"
          icon={Wallet}
          title={`You have ${formatNaira(walletKobo)} in your wallet`}
          action={
            hires[0] ? (
              <Link
                href={`/business/engagements/${hires[0].id}/pay`}
                className={buttonVariants({ variant: "secondary" })}
              >
                Pay one hire
              </Link>
            ) : undefined
          }
        >
          Your wallet is used first, so pay each hire from its own page. Paying
          for several at once is by card only.
        </Callout>
      ) : hires.length < 2 ? (
        <Callout
          tone="info"
          icon={Lock}
          title={
            hires.length === 0
              ? "Nothing is waiting to be paid"
              : "Only one hire is waiting to be paid"
          }
          action={
            <Link
              href={
                hires[0]
                  ? `/business/engagements/${hires[0].id}/pay`
                  : "/business/board"
              }
              className={buttonVariants({ variant: "secondary" })}
            >
              {hires[0] ? "Pay this hire" : "Go to the hiring board"}
            </Link>
          }
        >
          Pay for all needs at least two hires waiting for payment.
        </Callout>
      ) : (
        <PayAllForm hires={hires} />
      )}
    </>
  );
}
