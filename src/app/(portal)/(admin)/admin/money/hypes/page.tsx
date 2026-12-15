import {
  CircleAlert,
  HandCoins,
  Landmark,
  Lock,
  Receipt,
  Scale,
  Undo2,
  UserRound,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { SelectField, TextField } from "@/components/ui/field";
import { FilterBar, type ActiveFilter } from "@/components/ui/filter-bar";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { SectionCard } from "@/components/ui/section-card";
import { StatCard } from "@/components/ui/stat-card";
import { requireRole } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/creator-profile";
import {
  ADMIN_HYPES_PAGE_SIZE,
  getAdminHypeTotals,
  listAdminHypes,
  listCreatorDebts,
} from "@/lib/db/hypes";
import {
  HYPE_STATUSES,
  hypeFilterQuery,
  hypePeriod,
  parseHypeFilter,
  type HypeFilter,
} from "@/lib/hype-admin";
import { formatNaira } from "@/lib/money";
import { pageCount } from "@/lib/paging";

import { EarlyReleaseSwitch } from "./early-release-switch";
import { FanPaymentsSkeleton } from "./skeleton";

export const metadata: Metadata = { title: "Fan payments: Hypes" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function FanPaymentsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <div className="max-w-5xl">
      <Suspense fallback={<FanPaymentsSkeleton />}>
        <FanPayments searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const words = (value: string) => value.replaceAll("_", " ");

const statusOptions = HYPE_STATUSES.map((value) => ({
  value,
  label: words(value),
}));

const PATH = "/admin/money/hypes";

function hrefWith(filter: HypeFilter, page?: number): string {
  return `${PATH}?${hypeFilterQuery(filter, page)}`;
}

async function FanPayments({ searchParams }: { searchParams: SearchParams }) {
  await requireRole("admin");
  const filter = parseHypeFilter(await searchParams, new Date());
  const period = hypePeriod(filter);
  const [totals, firstTry, debts] = await Promise.all([
    getAdminHypeTotals(period.fromAt, period.toAt),
    listAdminHypes(filter, period, filter.page),
    listCreatorDebts(),
  ]);
  let list = firstTry;
  const pages = pageCount(list.total, ADMIN_HYPES_PAGE_SIZE);
  // A link to a page past the end shows the last page, not an empty one.
  if (filter.page > pages) {
    filter.page = pages;
    list = await listAdminHypes(filter, period, pages);
  }

  const active: ActiveFilter[] = [];
  if (filter.status) {
    active.push({
      label: "Status",
      value: words(filter.status),
      href: hrefWith({ ...filter, status: null }),
    });
  }
  if (filter.creator) {
    active.push({
      label: "Creator",
      value: `${filter.creator.slice(0, 8)}…`,
      href: hrefWith({ ...filter, creator: null }),
    });
  }
  if (filter.reference) {
    active.push({
      label: "Reference",
      value: `${filter.reference.slice(0, 14)}…`,
      href: hrefWith({ ...filter, reference: null }),
    });
  }

  const periodWords = `${formatDate(period.fromAt)} to ${formatDate(`${filter.to}T12:00:00+01:00`)}`;

  return (
    <>
      <PageHeader
        title="Fan payments: Hypes"
        crumbs={[{ href: "/admin/money", label: "Money" }]}
        lead="Money fans send creators from their pages, apart from hire money. Amounts for the period are Hypes paid in it; balances are as they stand now."
        actions={
          <Button asChild variant="secondary">
            <a href={`${PATH}/export?${hypeFilterQuery(filter)}`}>Export CSV</a>
          </Button>
        }
      />

      <FilterBar
        action={PATH}
        label="Filter fan payments"
        submitLabel="Apply filters"
        active={active}
        fieldsClassName="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5"
      >
        <TextField
          compact
          label="From (Lagos day)"
          name="from"
          type="date"
          defaultValue={filter.from}
        />
        <TextField
          compact
          label="To (Lagos day)"
          name="to"
          type="date"
          defaultValue={filter.to}
        />
        <SelectField
          compact
          label="Status"
          name="status"
          placeholder="Any status"
          options={statusOptions}
          defaultValue={filter.status ?? ""}
        />
        <TextField
          compact
          label="Creator (id)"
          name="creator"
          autoComplete="off"
          defaultValue={filter.creator ?? ""}
        />
        <TextField
          compact
          label="Reference"
          name="reference"
          autoComplete="off"
          placeholder="pit_hy_…"
          defaultValue={filter.reference ?? ""}
        />
      </FilterBar>

      {(totals.needsReviewCount > 0 || totals.disputedCount > 0) && (
        <div className="mt-6 space-y-3">
          {totals.needsReviewCount > 0 && (
            <Callout
              tone="attention"
              icon={CircleAlert}
              title={`${totals.needsReviewCount} ${totals.needsReviewCount === 1 ? "Hype needs" : "Hypes need"} review`}
            >
              <p>
                Paystack collected a different amount or currency, so nothing
                was booked. Check each in Paystack and settle it by hand.{" "}
                <Link
                  href={hrefWith({ ...filter, status: "needs_review" })}
                  className="link"
                >
                  Show them
                </Link>
              </p>
            </Callout>
          )}
          {totals.disputedCount > 0 && (
            <Callout
              tone="attention"
              icon={Scale}
              title={`${totals.disputedCount} ${totals.disputedCount === 1 ? "Hype has" : "Hypes have"} an open bank dispute`}
            >
              <p>
                They won’t clear until the dispute is resolved. Answer each in
                Paystack’s dashboard; they’re flagged in the list below.
              </p>
            </Callout>
          )}
        </div>
      )}

      <h2 className="mt-8 text-display-md">{periodWords}</h2>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Collected from fans"
          value={formatNaira(totals.collectedKobo)}
          detail="What fans paid, card processing included"
          icon={HandCoins}
          tone="rose"
        />
        <StatCard
          label="Paystack’s charges"
          value={formatNaira(totals.paystackChargesKobo)}
          detail="On those payments"
          icon={Landmark}
          tone="sky"
        />
        <StatCard
          emphasis
          label="Our revenue"
          value={formatNaira(totals.netRevenueKobo)}
          detail="Our fees and card surcharges, less Paystack’s charges and reversals"
          icon={Receipt}
          tone="lilac"
        />
        <StatCard
          label="Creator credits"
          value={formatNaira(totals.creatorCreditsKobo)}
          detail="What creators were credited"
          icon={UserRound}
          tone="mint"
        />
      </div>

      <h2 className="mt-8 text-display-md">Right now</h2>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="On hold"
          value={formatNaira(totals.heldKobo)}
          detail="Held for creators until it clears"
          icon={Lock}
          tone="sun"
        />
        <StatCard
          label="Creator debt"
          value={formatNaira(totals.debtOutstandingKobo)}
          detail="Owed to us after reversals"
          icon={CircleAlert}
          tone="peach"
        />
        <StatCard
          label="Released early"
          value={totals.releasedEarlyCount.toLocaleString("en-NG")}
          detail="Hypes, all time"
          icon={HandCoins}
          tone="mint"
        />
        <StatCard
          label="Reversed"
          value={totals.reversedCount.toLocaleString("en-NG")}
          detail="Hypes lost to chargebacks, all time"
          icon={Undo2}
          tone="coral"
        />
      </div>

      <h2 className="mt-8 mb-3 text-display-md">Hypes</h2>
      {list.rows.length === 0 ? (
        <p className="rounded-card panel p-5 text-ink">
          No Hypes match these filters.
        </p>
      ) : (
        <div className="overflow-hidden rounded-card panel">
          <ul className="divide-y divide-hairline">
            {list.rows.map((h) => (
              <li key={h.id} className="p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">
                      <Link href={`${PATH}/${h.id}`} className="link">
                        {h.creatorName ?? "Unknown creator"}
                      </Link>
                      {h.creatorHandle && (
                        <span className="font-normal text-muted">
                          {" "}
                          @{h.creatorHandle}
                        </span>
                      )}
                    </p>
                    <p className="text-sm break-all text-muted">
                      {h.reference}
                    </p>
                  </div>
                  <p className="shrink-0 font-medium text-ink">
                    {words(h.status)}
                    {h.disputed && (
                      <span className="ml-2 rounded-full bg-attention px-2 py-0.5 text-xs font-semibold">
                        Disputed
                      </span>
                    )}
                  </p>
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                  <div>
                    <dt className="text-muted">Amount</dt>
                    <dd className="tabular-nums text-ink">
                      {formatNaira(h.amountKobo)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Fan pays</dt>
                    <dd className="tabular-nums text-ink">
                      {formatNaira(h.totalKobo)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Our fee</dt>
                    <dd className="tabular-nums text-ink">
                      {formatNaira(h.feeKobo)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Creator gets</dt>
                    <dd className="tabular-nums text-ink">
                      {formatNaira(h.netKobo)}
                    </dd>
                  </div>
                </dl>
                <p className="mt-2 text-sm text-muted">
                  {h.paidAt
                    ? `Paid ${formatDateTime(h.paidAt)}`
                    : `Started ${formatDateTime(h.createdAt)}, not paid`}
                  {h.clearsAt &&
                    h.status === "held" &&
                    ` · clears ${formatDateTime(h.clearsAt)}`}
                </p>
              </li>
            ))}
          </ul>
          <Pagination
            framed
            page={filter.page}
            pages={pageCount(list.total, ADMIN_HYPES_PAGE_SIZE)}
            total={list.total}
            pageSize={ADMIN_HYPES_PAGE_SIZE}
            noun={["Hype", "Hypes"]}
            hrefFor={(to) => hrefWith(filter, to)}
          />
        </div>
      )}

      <SectionCard id="debts" title="Creators with debt" className="mt-8">
        {debts.length === 0 ? (
          <p className="p-4 text-ink sm:p-5">
            No creator owes anything, and early release is on for everyone.
          </p>
        ) : (
          <ul className="divide-y divide-hairline">
            {debts.map((d) => (
              <li key={d.creatorId} className="p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <p className="font-semibold text-ink">
                    <Link
                      href={hrefWith({
                        ...filter,
                        creator: d.creatorId,
                        status: null,
                      })}
                      className="link"
                    >
                      {d.displayName}
                    </Link>
                    {d.handle && (
                      <span className="font-normal text-muted">
                        {" "}
                        @{d.handle}
                      </span>
                    )}
                  </p>
                  <p className="shrink-0 font-semibold tabular-nums text-ink">
                    {d.debtKobo > 0
                      ? `Owes ${formatNaira(d.debtKobo)}`
                      : "Owes nothing"}
                  </p>
                </div>
                {d.earlyReleaseBlocked && (
                  <p className="mt-1 text-sm break-words text-ink">
                    Early release off
                    {d.blockedAt && ` since ${formatDate(d.blockedAt)}`}
                    {d.blockedReason && `: “${d.blockedReason}”`}
                  </p>
                )}
                <div className="mt-3 max-w-md">
                  <EarlyReleaseSwitch
                    creatorId={d.creatorId}
                    blocked={d.earlyReleaseBlocked}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </>
  );
}
