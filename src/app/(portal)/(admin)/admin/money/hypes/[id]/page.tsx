import { CircleCheck, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
  SectionTitleSkeleton,
} from "@/components/ui/skeleton";
import { requireRole } from "@/lib/auth";
import { formatDateTime } from "@/lib/creator-profile";
import {
  getAdminHypeTrail,
  listCreatorDebts,
  type AdminHypeTrail,
} from "@/lib/db/hypes";
import { isUuid } from "@/lib/form-data";
import { formatNaira } from "@/lib/money";

import { EarlyReleaseSwitch } from "../early-release-switch";

export const metadata: Metadata = { title: "Hype trail" };

export default function HypeTrailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <div className="max-w-4xl">
      <Suspense
        fallback={
          <PageLoading label="Loading the Hype’s trail…">
            <HeaderSkeleton crumbs />
            <PanelSkeleton lines={3} />
            <div className="mt-10">
              <SectionTitleSkeleton />
              <div className="space-y-3">
                <PanelSkeleton lines={3} />
                <PanelSkeleton lines={3} />
              </div>
            </div>
          </PageLoading>
        }
      >
        <Trail params={params} />
      </Suspense>
    </div>
  );
}

const words = (value: string) => value.replaceAll("_", " ");

/** The amount as the ledger stores it: wallets, held money and revenue are negative. */
function signed(kobo: number): string {
  return `${kobo < 0 ? "−" : "+"}${formatNaira(Math.abs(kobo))}`;
}

async function Trail({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [trail, debts] = await Promise.all([
    getAdminHypeTrail(id),
    listCreatorDebts(),
  ]);
  if (!trail) notFound();
  const { hype: h } = trail;
  const creatorDebt = debts.find((d) => d.creatorId === h.creatorId);

  return (
    <>
      <PageHeader
        title="Hype trail"
        crumbs={[
          { href: "/admin/money", label: "Money" },
          { href: "/admin/money/hypes", label: "Fan payments" },
        ]}
        lead={`${h.anonymous ? "An anonymous fan" : (h.supporterName ?? "A fan")} sent ${h.creatorName ?? "a creator"} ${formatNaira(h.amountKobo)}.`}
      />

      {trail.addsUp ? (
        <Callout tone="success" icon={CircleCheck} title="Adds up">
          <p>
            Every group balances, and the creator’s held money is where this
            Hype’s status says it should be.
          </p>
        </Callout>
      ) : (
        <Callout
          tone="danger"
          icon={TriangleAlert}
          title="This Hype’s money does not add up"
        >
          <p>
            A group doesn’t balance, or the held money doesn’t match the status.
            Check the groups below against Paystack.
          </p>
        </Callout>
      )}

      <section
        aria-labelledby="facts-title"
        className="mt-8 rounded-card panel p-4 sm:p-5"
      >
        <h2 id="facts-title" className="sr-only">
          The Hype
        </h2>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label="Status" value={words(h.status)} />
          <Fact label="Reference" value={h.reference} />
          <Fact label="Amount" value={formatNaira(h.amountKobo)} />
          <Fact label="Fan paid" value={formatNaira(h.totalKobo)} />
          <Fact label="Card processing (S)" value={formatNaira(h.chargeKobo)} />
          <Fact label="Our fee (F)" value={formatNaira(h.feeKobo)} />
          <Fact label="Creator gets (N)" value={formatNaira(h.netKobo)} />
          <Fact
            label="Creator"
            value={`${h.creatorName ?? "Unknown"}${h.creatorHandle ? ` @${h.creatorHandle}` : ""}`}
          />
          <Fact
            label="From"
            value={h.anonymous ? "Anonymous" : (h.supporterName ?? "")}
          />
          <Fact label="Fan’s email (for chargeback evidence)" value={h.email} />
          {h.message && <Fact label="Message" value={`“${h.message}”`} />}
          <Fact
            label="Paid"
            value={h.paidAt ? formatDateTime(h.paidAt) : "Not paid"}
          />
          {h.clearsAt && (
            <Fact label="Hold ends" value={formatDateTime(h.clearsAt)} />
          )}
          {h.disputedAt && (
            <Fact
              label="Bank dispute opened"
              value={formatDateTime(h.disputedAt)}
            />
          )}
          {h.reversedAt && (
            <Fact label="Reversed" value={formatDateTime(h.reversedAt)} />
          )}
          <Fact
            label="On the supporters list"
            value={
              h.anonymous
                ? "No (anonymous)"
                : h.hiddenFromSupporters
                  ? "No, hidden by the creator"
                  : "Yes, when the section is on"
            }
          />
        </dl>
      </section>

      <section aria-labelledby="ledger-title" className="mt-10">
        <h2 id="ledger-title" className="text-display-md">
          Ledger, in order
        </h2>
        {trail.groups.length === 0 ? (
          <p className="mt-4 text-muted">Nothing was booked for this Hype.</p>
        ) : (
          <ol className="mt-4 space-y-4">
            {trail.groups.map((g) => (
              <GroupItem key={g.groupId} group={g} />
            ))}
          </ol>
        )}
      </section>

      <SectionCard
        id="early-release"
        title="Early release for this creator"
        padded
        className="mt-10"
      >
        <div className="space-y-3">
          {creatorDebt && creatorDebt.debtKobo > 0 && (
            <p className="text-ink">
              They owe {formatNaira(creatorDebt.debtKobo)}.
            </p>
          )}
          {creatorDebt?.earlyReleaseBlocked && (
            <p className="break-words text-ink">
              Early release is off
              {creatorDebt.blockedReason && `: “${creatorDebt.blockedReason}”`}
            </p>
          )}
          <EarlyReleaseSwitch
            creatorId={h.creatorId}
            blocked={creatorDebt?.earlyReleaseBlocked ?? false}
          />
          <p className="text-sm">
            <Link
              href={`/admin/money/hypes?creator=${h.creatorId}`}
              className="link"
            >
              All of this creator’s Hypes
            </Link>
          </p>
        </div>
      </SectionCard>
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="font-semibold break-words text-ink">{value}</dd>
    </div>
  );
}

function GroupItem({ group: g }: { group: AdminHypeTrail["groups"][number] }) {
  return (
    <li className="rounded-card panel p-4 sm:p-5">
      <div className="flex flex-col gap-1 sm:flex-row sm:justify-between sm:gap-4">
        <p className="font-semibold text-ink">{words(g.eventType)}</p>
        <p className="shrink-0 text-sm text-muted">
          {formatDateTime(g.createdAt)}
        </p>
      </div>
      <p className="text-sm break-words text-muted">
        By {g.actorName}
        {g.paystackReference && ` · ${g.paystackReference}`}
      </p>
      {g.shared && (
        <p className="mt-1 text-sm text-ink">
          One group for every Hype the creator released together, so its lines
          cover more than this one.
        </p>
      )}
      {g.reason && <p className="mt-1 break-words text-ink">“{g.reason}”</p>}
      <ul className="mt-3 divide-y divide-hairline rounded-card bg-surface-soft text-sm">
        {g.lines.map((l, index) => (
          <li
            key={`${l.account}-${index}`}
            className="flex items-start justify-between gap-3 px-3 py-2"
          >
            <span className="min-w-0 text-ink">
              {words(l.account)}
              {l.ownerName && (
                <span className="text-muted"> · {l.ownerName}</span>
              )}
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-ink">
              {signed(l.amountKobo)}
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}
