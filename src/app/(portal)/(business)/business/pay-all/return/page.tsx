import { CircleCheck, CircleSlash, Clock, SearchCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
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
import { getBatchSummary } from "@/lib/db/money";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { confirmBatchPayment, type CardPaymentResult } from "@/lib/payments";
import { PaystackError } from "@/lib/paystack";
import { CONTACT_EMAIL } from "@/lib/site";

export const metadata: Metadata = { title: "Payment" };

type SearchParams = Promise<{ reference?: string; trxref?: string }>;

export default function PayAllReturnPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <div className="max-w-2xl">
      <Suspense
        fallback={
          <PageLoading label="Checking your payment…">
            <HeaderSkeleton crumbs />
            <PanelSkeleton lines={3} />
          </PageLoading>
        }
      >
        <PayAllReturn searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

// Paystack sends the business here after paying for several hires. Like the
// single-hire return page, it believes nothing in the URL except which batch
// to look up: it asks Paystack, records the result through the same function
// as the webhook (whichever comes first funds the hires; the other is a
// duplicate), then reads what happened to each hire from the database.
async function PayAllReturn({ searchParams }: { searchParams: SearchParams }) {
  await requireRole("business");
  const query = await searchParams;
  const reference =
    typeof query.reference === "string" ? query.reference : query.trxref;
  if (typeof reference !== "string") notFound();

  let summary = await getBatchSummary(reference);
  if (!summary) notFound();

  let result: CardPaymentResult | null = null;
  let unreachable = false;
  if (summary.status !== "succeeded") {
    try {
      result = await confirmBatchPayment(reference);
      sendEmailsAfterResponse();
    } catch (error) {
      // The webhook still records the payment when Paystack answers it.
      if (!(error instanceof PaystackError)) throw error;
      unreachable = true;
    }
    summary = (await getBatchSummary(reference)) ?? summary;
  }

  const fundedCount = summary.hires.filter((h) => h.funded).length;
  const recorded = summary.status === "succeeded";
  const refreshHref = `/business/pay-all/return?reference=${encodeURIComponent(reference)}`;

  return (
    <>
      <PageHeader
        title="Payment"
        crumbs={[{ label: "Hiring board", href: "/business/board" }]}
        lead={`${summary.hires.length} hires.`}
      />

      {recorded ? (
        <Callout
          tone={fundedCount > 0 ? "success" : "info"}
          icon={CircleCheck}
          title={
            fundedCount === summary.hires.length
              ? "Payment received. Your creators can now start"
              : fundedCount > 0
                ? `Payment received. ${fundedCount} of ${summary.hires.length} hires are paid`
                : "Your payment couldn’t be applied to these hires"
          }
          action={
            <Link href="/business/board" className={buttonVariants()}>
              Go to the hiring board
            </Link>
          }
        >
          {fundedCount === summary.hires.length
            ? "The money is held safely by Pitchype until each job is done."
            : "For a hire that isn’t paid, the money is in your Pitchype wallet; the hire was not started."}
        </Callout>
      ) : result === "failed" ? (
        <Callout
          tone="info"
          icon={CircleSlash}
          title="The payment didn’t go through"
          action={
            <Link href="/business/pay-all" className={buttonVariants()}>
              Try again
            </Link>
          }
        >
          Nothing was charged.
        </Callout>
      ) : result === "pending" || unreachable ? (
        <Callout
          tone="attention"
          icon={Clock}
          title="Your payment is still being confirmed"
          action={
            <Link
              href={refreshHref}
              className={buttonVariants({ variant: "secondary" })}
            >
              Refresh
            </Link>
          }
        >
          This page will not change by itself; refresh in a minute.
        </Callout>
      ) : (
        <Callout
          tone="attention"
          icon={SearchCheck}
          title="We’re checking this payment"
          action={
            <Link
              href="/business/board"
              className={buttonVariants({ variant: "secondary" })}
            >
              Go to the hiring board
            </Link>
          }
        >
          If you were charged, nothing is lost; we’ll sort it out. Contact{" "}
          <a
            href={`mailto:${CONTACT_EMAIL}`}
            className="font-semibold underline"
          >
            {CONTACT_EMAIL}
          </a>{" "}
          if this stays unresolved.
        </Callout>
      )}

      {recorded && (
        <ul className="mt-4 divide-y divide-hairline rounded-card panel">
          {summary.hires.map((hire) => (
            <li
              key={hire.engagementId}
              className="flex items-center justify-between gap-4 p-4"
            >
              <span className="min-w-0">
                <span className="block truncate font-semibold text-ink">
                  {hire.creatorName}
                </span>
                <span className="block truncate text-sm">
                  “{hire.campaignTitle}”
                </span>
              </span>
              <Link
                href={`/business/engagements/${hire.engagementId}`}
                className="shrink-0 text-sm font-semibold underline"
              >
                {hire.funded ? "Paid" : "In your wallet"}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
