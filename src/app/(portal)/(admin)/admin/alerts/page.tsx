import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
  SectionTitleSkeleton,
} from "@/components/ui/skeleton";
import { alertWords, RECONCILIATION_REFERENCE } from "@/lib/admin-alerts";
import { requireRole } from "@/lib/auth";
import { formatDateTime } from "@/lib/creator-profile";
import {
  listOpenAlerts,
  listResolvedAlerts,
  type AdminAlert,
} from "@/lib/db/admin-alerts";

import { ResolveAlertForm } from "./resolve-form";

export const metadata: Metadata = { title: "Alerts" };

export default function AlertsPage() {
  return (
    <div className="max-w-4xl">
      <Suspense
        fallback={
          <PageLoading label="Loading alerts…">
            <HeaderSkeleton />
            <SectionTitleSkeleton />
            <PanelSkeleton lines={3} />
            <div className="mt-10">
              <SectionTitleSkeleton />
              <PanelSkeleton lines={2} />
            </div>
          </PageLoading>
        }
      >
        <Alerts />
      </Suspense>
    </div>
  );
}

// What the server noticed and an admin has to look at: a card payment it
// couldn't apply, one in another currency, a Hype held for review, a ledger
// that disagrees with Paystack. An alert changes no money; it is a to-do list.
async function Alerts() {
  await requireRole("admin");
  const [open, resolved] = await Promise.all([
    listOpenAlerts(),
    listResolvedAlerts(),
  ]);

  return (
    <>
      <PageHeader
        title="Alerts"
        lead="Things the server noticed that need an admin. Look into each one, then resolve it with a note on what you found. Nothing here moves money."
      />

      <SectionCard id="open-title" title={`Open (${open.length})`} padded>
        {open.length === 0 ? (
          <p className="text-sm text-muted">Nothing needs a look.</p>
        ) : (
          <ul className="divide-y divide-hairline">
            {open.map((alert) => (
              <OpenAlert key={alert.id} alert={alert} />
            ))}
          </ul>
        )}
      </SectionCard>

      <div className="mt-10">
        <SectionCard id="resolved-title" title="Recently resolved" padded>
          {resolved.length === 0 ? (
            <p className="text-sm text-muted">No resolved alerts yet.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {resolved.map((alert) => (
                <ResolvedAlert key={alert.id} alert={alert} />
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </>
  );
}

function Reference({ alert }: { alert: AdminAlert }) {
  if (alert.reference === RECONCILIATION_REFERENCE) return null;
  // The Paystack reference, to paste into the dashboard's search.
  return (
    <p className="mt-1 text-sm break-all text-muted">
      Reference: <span className="font-mono">{alert.reference}</span>
    </p>
  );
}

function OpenAlert({ alert }: { alert: AdminAlert }) {
  const words = alertWords(alert.kind);
  return (
    <li className="space-y-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-col gap-1 sm:flex-row sm:justify-between sm:gap-4">
        <p className="font-semibold break-words text-ink">{words.title}</p>
        <p className="shrink-0 text-sm text-muted">
          {formatDateTime(alert.createdAt)}
        </p>
      </div>
      <div>
        <p className="break-words text-ink">{alert.detail}</p>
        <Reference alert={alert} />
      </div>
      {words.help && <p className="text-sm text-muted">{words.help}</p>}
      <p className="text-sm">
        <Link href={words.href} className="link">
          {words.linkLabel}
        </Link>
      </p>
      <ResolveAlertForm alertId={alert.id} />
    </li>
  );
}

function ResolvedAlert({ alert }: { alert: AdminAlert }) {
  const words = alertWords(alert.kind);
  return (
    <li className="space-y-1 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-col gap-1 sm:flex-row sm:justify-between sm:gap-4">
        <p className="font-semibold break-words text-ink">{words.title}</p>
        <p className="shrink-0 text-sm text-muted">
          Resolved {alert.resolvedAt ? formatDateTime(alert.resolvedAt) : ""}
        </p>
      </div>
      <p className="text-sm break-words text-muted">{alert.detail}</p>
      <Reference alert={alert} />
      {alert.resolutionNote && (
        <p className="break-words text-ink">{alert.resolutionNote}</p>
      )}
    </li>
  );
}
