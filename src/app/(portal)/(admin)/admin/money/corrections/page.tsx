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
import { requireRole } from "@/lib/auth";
import { correctionKindWords } from "@/lib/corrections";
import { formatDateTime } from "@/lib/creator-profile";
import {
  listBusinessWallets,
  listCorrections,
  listReversedPayoutIds,
} from "@/lib/db/corrections";
import { listRecentDecidedPayouts } from "@/lib/db/payouts";
import { formatNaira } from "@/lib/money";

import { PayOutWalletForm, ReversePayoutForm } from "./correction-forms";

export const metadata: Metadata = { title: "Corrections" };

// Paid payouts offered for reversal: the latest, so the list stays short.
const PAID_SHOWN = 20;

export default function CorrectionsPage() {
  return (
    <div className="max-w-4xl">
      <Suspense
        fallback={
          <PageLoading label="Loading corrections…">
            <HeaderSkeleton crumbs />
            <SectionTitleSkeleton />
            <PanelSkeleton lines={3} />
            <div className="mt-10">
              <SectionTitleSkeleton />
              <PanelSkeleton lines={3} />
            </div>
            <div className="mt-10">
              <SectionTitleSkeleton />
              <PanelSkeleton lines={4} />
            </div>
          </PageLoading>
        }
      >
        <Corrections />
      </Suspense>
    </div>
  );
}

async function Corrections() {
  await requireRole("admin");
  const [decided, reversed, wallets, history] = await Promise.all([
    listRecentDecidedPayouts(200),
    listReversedPayoutIds(),
    listBusinessWallets(),
    listCorrections(50),
  ]);
  const reversible = decided
    .filter((p) => p.status === "paid" && !reversed.has(p.id))
    .slice(0, PAID_SHOWN);

  return (
    <>
      <PageHeader
        title="Corrections"
        crumbs={[{ href: "/admin/money", label: "Money" }]}
        lead="Two fixes for money that moved outside what the app knew. Each one writes a balanced ledger entry with your reason and the outside reference, tells the person, and can’t be edited or undone."
      />

      <SectionCard
        id="reverse-title"
        title="Payout reversed by Paystack"
        padded
      >
        <p className="mb-4 text-sm text-muted">
          Paystack sent a payout back after we marked it paid. Pick it and
          record what Paystack returned: the creator’s wallet goes up and our
          Paystack cash with it. Check the transfer in the Paystack dashboard
          first.
        </p>
        {reversible.length === 0 ? (
          <p className="text-sm text-muted">No paid payouts to reverse.</p>
        ) : (
          <ul className="divide-y divide-hairline">
            {reversible.map((p) => (
              <li key={p.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
                <div className="flex flex-col gap-1 sm:flex-row sm:justify-between sm:gap-4">
                  <p className="font-semibold break-words text-ink">
                    {p.creatorName || "Creator"}
                    <span className="font-normal text-muted">
                      {" "}
                      · {formatNaira(p.amountKobo)} taken,{" "}
                      {formatNaira(p.amountKobo - p.transferFeeKobo)} sent
                    </span>
                  </p>
                  <p className="shrink-0 text-sm text-muted">
                    Paid {p.paidAt ? formatDateTime(p.paidAt) : "—"}
                  </p>
                </div>
                <p className="text-sm break-words text-muted">
                  {p.bankName} ••••{p.last4} · {p.accountName}
                </p>
                <ReversePayoutForm
                  payoutId={p.id}
                  amountKobo={p.amountKobo}
                  transferFeeKobo={p.transferFeeKobo}
                />
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <div className="mt-8">
        <SectionCard
          id="wallet-title"
          title="Business wallet paid out by hand"
          padded
        >
          <p className="mb-4 text-sm text-muted">
            A business asked for its wallet balance back to its bank. Send it
            first, then record it here so the wallet and our Paystack cash both
            go down.
          </p>
          {wallets.length === 0 ? (
            <p className="text-sm text-muted">
              No business has anything in its wallet.
            </p>
          ) : (
            <ul className="divide-y divide-hairline">
              {wallets.map((w) => (
                <li key={w.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-col gap-1 sm:flex-row sm:justify-between sm:gap-4">
                    <p className="font-semibold break-words text-ink">
                      {w.name || "Business"}
                    </p>
                    <p className="shrink-0 font-semibold tabular-nums text-ink">
                      {formatNaira(w.balanceKobo)}
                    </p>
                  </div>
                  <PayOutWalletForm
                    businessId={w.id}
                    balanceKobo={w.balanceKobo}
                  />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      <div className="mt-8">
        <SectionCard id="history-title" title="Recorded corrections">
          {history.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted sm:px-5">
              Nothing recorded yet.
            </p>
          ) : (
            <ul className="divide-y divide-hairline">
              {history.map((c) => (
                <li key={c.id} className="p-4 sm:p-5">
                  <div className="flex flex-col gap-1 sm:flex-row sm:justify-between sm:gap-4">
                    <p className="font-semibold break-words text-ink">
                      {correctionKindWords(c.kind)}
                      <span className="font-normal text-muted">
                        {" "}
                        · {c.name || "—"}
                      </span>
                    </p>
                    <p className="shrink-0 font-semibold tabular-nums text-ink">
                      {formatNaira(c.amountKobo)}
                    </p>
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    {formatDateTime(c.createdAt)} by {c.createdBy || "an admin"}
                    {" · "}reference {c.reference}
                    {c.cashKobo !== c.amountKobo &&
                      ` · Paystack returned ${formatNaira(c.cashKobo)}`}
                  </p>
                  <p className="mt-1 text-sm break-words text-ink">
                    “{c.reason}”
                  </p>
                  <Link
                    href={`/admin/money/ledger?person=${c.userId}`}
                    className="link mt-1 inline-flex min-h-11 items-center text-sm font-semibold"
                  >
                    This person in the ledger
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </>
  );
}
