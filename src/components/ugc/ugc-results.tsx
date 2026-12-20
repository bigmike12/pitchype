// How a UGC campaign is going, for its business: counts from the database's
// summary and a row per creator. No reach, views or clicks: those aren't part
// of UGC results. A stacked list on a phone and a table from 640px.

import Link from "next/link";

import { RatingSummary } from "@/components/ratings/rating-summary";
import { Skeleton } from "@/components/ui/skeleton";
import { TABLE } from "@/components/ui/table";
import type { UgcHireRow } from "@/lib/db/ugc";
import { formatNaira } from "@/lib/money";
import {
  deliveredWords,
  deliveryDaysWords,
  hireStatusWords,
  revisionRateWords,
  type UgcSummary,
} from "@/lib/ugc-results";

function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div className="rounded-card bg-surface-soft p-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-1 text-xl font-semibold text-ink tabular-nums">
        {value}
      </dd>
      {note && <dd className="mt-1 text-[0.8125rem] text-muted">{note}</dd>}
    </div>
  );
}

function Creator({ row }: { row: UgcHireRow }) {
  return (
    <div className="min-w-0">
      <Link
        href={`/business/engagements/${row.engagementId}`}
        className="link font-semibold break-words"
      >
        {row.creatorName}
      </Link>
      <p className="text-[0.8125rem] text-muted">
        {hireStatusWords(row.status)}
      </p>
    </div>
  );
}

function Rating({ row }: { row: UgcHireRow }) {
  return row.rating ? <RatingSummary summary={row.rating} /> : <span>–</span>;
}

export function UgcResults({
  summary,
  rows,
  deliverablesPerCreator,
}: {
  summary: UgcSummary;
  rows: UgcHireRow[];
  deliverablesPerCreator: number;
}) {
  const perDeliverable =
    summary.costPerDeliverableKobo === null
      ? "–"
      : formatNaira(summary.costPerDeliverableKobo);
  return (
    <div>
      <dl className="grid grid-cols-2 gap-3 p-4 sm:p-5 md:grid-cols-4">
        <Stat label="Creators hired" value={String(summary.hired)} />
        <Stat
          label="Paid for"
          value={String(summary.paid)}
          note={`${summary.deliverablesExpected} ${summary.deliverablesExpected === 1 ? "piece" : "pieces"} expected`}
        />
        <Stat
          label="Delivered"
          value={String(summary.submitted)}
          note={summary.paid > 0 ? `of ${summary.paid} paid` : undefined}
        />
        <Stat label="Approved" value={String(summary.approved)} />
        <Stat
          label="Sent back for changes"
          value={revisionRateWords(summary.revisionRate)}
          note={
            summary.submissions > 0
              ? `${summary.denials} of ${summary.submissions} ${summary.submissions === 1 ? "delivery" : "deliveries"}`
              : undefined
          }
        />
        <Stat
          label="Average time to deliver"
          value={deliveryDaysWords(summary.avgDeliveryDays)}
          note="From starting work to the first delivery"
        />
        <Stat
          label="Spent so far"
          value={formatNaira(summary.spentKobo)}
          note="Released to creators, before our fee"
        />
        <Stat
          label="Average cost per approved deliverable"
          value={perDeliverable}
          note={
            summary.approved === 0 ? "Shown once a hire is approved" : undefined
          }
        />
      </dl>

      {rows.length > 0 && (
        <>
          <ul className={`${TABLE.list} border-t border-hairline sm:hidden`}>
            {rows.map((row) => (
              <li key={row.engagementId} className={TABLE.listRow}>
                <Creator row={row} />
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted">Delivered</dt>
                    <dd className="text-ink tabular-nums">
                      {deliveredWords(
                        row.linksInLatest,
                        deliverablesPerCreator,
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted">Rounds</dt>
                    <dd className="text-ink tabular-nums">{row.rounds}</dd>
                  </div>
                  <div className="col-span-2 flex justify-between gap-2">
                    <dt className="text-muted">Rating</dt>
                    <dd className="text-ink">
                      <Rating row={row} />
                    </dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>

          <div className="hidden overflow-x-auto border-t border-hairline sm:block">
            <table className={TABLE.table}>
              <thead className={TABLE.head}>
                <tr>
                  <th scope="col" className={TABLE.th}>
                    Creator
                  </th>
                  <th scope="col" className={TABLE.th}>
                    Delivered
                  </th>
                  <th scope="col" className={`${TABLE.th} text-right`}>
                    Rounds
                  </th>
                  <th scope="col" className={TABLE.th}>
                    Rating
                  </th>
                </tr>
              </thead>
              <tbody className={TABLE.body}>
                {rows.map((row) => (
                  <tr
                    key={row.engagementId}
                    className={`${TABLE.row} align-top`}
                  >
                    <td className={TABLE.td}>
                      <Creator row={row} />
                    </td>
                    <td className={`${TABLE.td} tabular-nums`}>
                      {deliveredWords(
                        row.linksInLatest,
                        deliverablesPerCreator,
                      )}
                    </td>
                    <td className={`${TABLE.td} text-right tabular-nums`}>
                      {row.rounds}
                    </td>
                    <td className={TABLE.td}>
                      <Rating row={row} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <p className="border-t border-hairline px-4 py-3 text-sm text-muted sm:px-5">
        A delivery is one round of work from a creator. Ratings show once a
        creator has at least 3 raters.
      </p>
    </div>
  );
}

/** Stands in for the panel while it loads: the stat tiles and a table. */
export function UgcResultsSkeleton() {
  return (
    <div className="overflow-hidden rounded-card panel">
      <div className="flex min-h-12 items-center border-b border-hairline px-4 sm:px-5">
        <Skeleton className="h-5 w-40" />
      </div>
      <div className="grid grid-cols-2 gap-3 p-4 sm:p-5 md:grid-cols-4">
        {Array.from({ length: 8 }, (_, tile) => (
          <Skeleton key={tile} className="h-20 rounded-card" />
        ))}
      </div>
      <div className="divide-y divide-hairline border-t border-hairline">
        {Array.from({ length: 3 }, (_, row) => (
          <div key={row} className="space-y-2 p-4 sm:px-5">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  );
}
