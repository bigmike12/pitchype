import { HandHeart } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { SectionCard } from "@/components/ui/section-card";
import { StatCard } from "@/components/ui/stat-card";
import { requireRole } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/creator-profile";
import {
  clearDueHypesOf,
  listMyHypes,
  MY_HYPES_PAGE_SIZE,
  type MyHype,
} from "@/lib/db/hypes";
import { hypeStatusWords } from "@/lib/hype-wallet";
import { formatNaira } from "@/lib/money";
import { pageCount, pagedHref, parsePage } from "@/lib/paging";

import { setHypeHiddenAction } from "./actions";
import { HypesSkeleton } from "./skeleton";

export const metadata: Metadata = { title: "Hypes" };

type SearchParams = Promise<{ page?: string | string[] }>;

export default function HypesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <div className="max-w-3xl">
      <Suspense fallback={<HypesSkeleton />}>
        <HypesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function when(hype: MyHype): string {
  switch (hype.status) {
    case "held":
      return hype.disputed
        ? `Paid ${formatDate(hype.paidAt)}`
        : `Available ${formatDateTime(hype.clearsAt)}`;
    case "cleared":
      return `Available since ${formatDate(hype.clearsAt)}`;
    default:
      return `Paid ${formatDate(hype.paidAt)}`;
  }
}

function HideControl({ hype }: { hype: MyHype }) {
  // Only named Hypes that stand can show on the page.
  if (hype.supporterName === null || hype.status === "reversed") return null;
  return (
    <form action={setHypeHiddenAction}>
      <input type="hidden" name="hypeId" value={hype.id} />
      <input
        type="hidden"
        name="hidden"
        value={hype.hiddenFromSupporters ? "false" : "true"}
      />
      <button
        type="submit"
        aria-pressed={hype.hiddenFromSupporters}
        className="inline-flex min-h-11 items-center font-semibold text-ink underline underline-offset-4"
      >
        {hype.hiddenFromSupporters
          ? "Hidden from supporters · Show"
          : "Hide from supporters"}
      </button>
    </form>
  );
}

async function HypesContent({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireRole("influencer");
  // Shown as cleared, not "on hold" with a date already past.
  await clearDueHypesOf(user.id);
  const { page: pageParam } = await searchParams;
  const page = parsePage(pageParam);
  const { rows, count, totals } = await listMyHypes(page);

  return (
    <>
      <PageHeader
        title="Hypes"
        lead="Money fans send you from your page. Each one is held for 7 days, then moves to your wallet."
      />

      {count === 0 ? (
        <EmptyState
          icon={HandHeart}
          tone="rose"
          title="No Hypes yet"
          action={
            <Link
              href="/my-page"
              className="inline-flex min-h-11 items-center font-semibold text-ink underline underline-offset-4"
            >
              Go to My page
            </Link>
          }
        >
          When a fan sends you a Hype from your page, it shows up here. Turn
          Hype on in My page if you haven’t yet.
        </EmptyState>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <StatCard
              label="Fans sent"
              value={formatNaira(totals.amountKobo)}
              detail={`${totals.count.toLocaleString("en-NG")} ${totals.count === 1 ? "Hype" : "Hypes"}, not counting reversed ones`}
              icon={HandHeart}
              tone="rose"
            />
            <StatCard
              emphasis
              label="Yours after our 5%"
              value={formatNaira(totals.netKobo)}
              detail="On hold or already in your wallet"
              icon={HandHeart}
              tone="lilac"
            />
          </div>

          <SectionCard id="hypes" title="Every Hype">
            <ul className="divide-y divide-hairline">
              {rows.map((hype) => (
                <li key={hype.id} className="px-4 py-3.5 sm:px-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-ink">
                        {hype.supporterName ?? "Someone"}
                      </p>
                      {hype.message && (
                        <p className="mt-0.5 break-words">“{hype.message}”</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-semibold text-ink tabular-nums">
                        {formatNaira(hype.amountKobo)}
                      </p>
                      <p className="text-sm text-muted tabular-nums">
                        {formatNaira(hype.netKobo)} yours
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
                    <p>
                      <span className="font-medium text-ink">
                        {hypeStatusWords(hype.status, hype.disputed)}
                      </span>
                      <span className="text-muted"> · {when(hype)}</span>
                    </p>
                    <HideControl hype={hype} />
                  </div>
                </li>
              ))}
            </ul>
            <Pagination
              framed
              page={page}
              pages={pageCount(count, MY_HYPES_PAGE_SIZE)}
              total={count}
              pageSize={MY_HYPES_PAGE_SIZE}
              noun={["Hype", "Hypes"]}
              hrefFor={(to) => pagedHref("/hypes", {}, to)}
            />
          </SectionCard>
          <p className="text-sm text-muted">
            Named Hypes show on your page when the Supporters section is on in
            My page, without amounts. Hide any you’d rather keep private.
          </p>
        </div>
      )}
    </>
  );
}
