import { CircleAlert, CircleCheck, Clock } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Callout } from "@/components/ui/callout";
import { PageLoading, Skeleton } from "@/components/ui/skeleton";
import { hypeCreatorFor } from "@/lib/db/hypes";
import { confirmHype, HYPE_REFERENCE } from "@/lib/payments";
import { PaystackError } from "@/lib/paystack";

import { hypeReturnView, type HypeReturnView } from "./view";

export const metadata: Metadata = {
  title: { absolute: "Your Hype · Pitchype" },
  robots: { index: false },
};

type SearchParams = Promise<{ reference?: string; trxref?: string }>;

const ICONS = {
  success: CircleCheck,
  waiting: Clock,
  problem: CircleAlert,
} as const;
const TONES = {
  success: "success",
  waiting: "info",
  problem: "danger",
} as const;

export default function HypeReturnPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <main
      id="main"
      className="hub-theme-porcelain min-h-dvh px-5 pt-12 pb-10 text-(--hub-ink)"
    >
      <div className="mx-auto w-full max-w-[30rem]">
        <Suspense
          fallback={
            <PageLoading label="Checking your payment…">
              <Skeleton className="h-24 w-full rounded-card" />
              <Skeleton className="mt-4 h-11 w-48" />
            </PageLoading>
          }
        >
          <HypeReturn searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

// Paystack sends the fan here after paying (callback pitchype.me/hype/return).
// Nothing in the URL is believed except which Hype to look up: the page asks
// Paystack, then records through the same confirmHype() as the webhook, so
// whichever comes first records it and the other is a duplicate.
async function HypeReturn({ searchParams }: { searchParams: SearchParams }) {
  const query = await searchParams;
  const reference =
    typeof query.reference === "string" ? query.reference : query.trxref;
  if (typeof reference !== "string" || !HYPE_REFERENCE.test(reference))
    notFound();
  const creator = await hypeCreatorFor(reference);
  if (!creator) notFound();

  let view: HypeReturnView;
  try {
    const result = await confirmHype(reference);
    if (result === "unknown_reference") notFound();
    view = hypeReturnView(result, creator.displayName, reference);
  } catch (error) {
    // The webhook still records the payment when Paystack answers it.
    if (!(error instanceof PaystackError)) throw error;
    view = hypeReturnView("unreachable", creator.displayName, reference);
  }

  return (
    <>
      <Callout
        tone={TONES[view.tone]}
        icon={ICONS[view.tone]}
        title={<h1>{view.title}</h1>}
      >
        <p>{view.body}</p>
      </Callout>
      {creator.handle ? (
        <a
          href={`/${creator.handle}`}
          className="link mt-6 inline-flex min-h-11 items-center text-sm"
        >
          Back to {creator.displayName}’s page
        </a>
      ) : null}
    </>
  );
}
