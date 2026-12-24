// The scheduled money checks (spec §3, §11 call 4, §12): settle payouts that
// are stuck in `processing`, clear Hypes past their hold and mark unpaid ones
// abandoned (Creator Hub design §6.5), then record a reconciliation run
// against Paystack's balance.
//
// Invariants:
//   - Safe to run twice or late: confirmTransfer settles through
//     finish_payout, which is idempotent, and a reconciliation run is only a
//     new append-only row.
//   - Stuck payouts are confirmed one at a time and one failure never stops
//     the rest.
//   - If Paystack's balance cannot be read, nothing is recorded: a guessed
//     balance would be a false reconciliation row, and rows can't be deleted.
//   - Logs carry references and error classes only, never messages or bodies.
//
// No Supabase or fetch of its own: the database and Paystack come in through
// `deps`, so node tests pass fakes without a mocking framework.

import {
  RECONCILIATION_REFERENCE,
  reconciliationDetail,
} from "./admin-alerts.ts";
import { lagosDateStamp } from "./ledger-filter.ts";
import {
  stuckPayoutCutoff,
  type RaiseAlert,
  type TransferResult,
} from "./payments.ts";

export type MoneyCheckDeps = {
  raiseAdminAlert: RaiseAlert;
  listProcessingPayoutsOlderThan: (
    cutoff: Date,
  ) => Promise<{ id: string; reference: string }[]>;
  confirmTransfer: (reference: string) => Promise<TransferResult>;
  getBalanceKobo: () => Promise<number>;
  clearDueHypes: () => Promise<number>;
  abandonStaleHypes: () => Promise<number>;
  recordReconciliation: (balanceKobo: number) => Promise<{
    expectedCashKobo: number;
    differenceKobo: number;
    ledgerBalanced: boolean;
  }>;
};

export type MoneyChecksResult = {
  payoutsChecked: number;
  payoutsSettled: number;
  payoutsStillPending: number;
  payoutsErrored: number;
  payoutsLookupError: boolean;
  hypesCleared: number;
  hypesAbandoned: number;
  hypesError: boolean;
  reconciliation: {
    expectedCashKobo: number;
    differenceKobo: number;
    ledgerBalanced: boolean;
  } | null;
  reconciliationError: boolean;
  /** The run found a difference and an alert was raised for the admins. */
  reconciliationAlerted: boolean;
};

// The real dependencies, in one place. The database modules are imported
// lazily because they load the Supabase clients, which node tests cannot.
async function realDeps(): Promise<MoneyCheckDeps> {
  const payments = await import("./payments.ts");
  const paystack = await import("./paystack.ts");
  const money = await import("./db/money.ts");
  const payouts = await import("./db/payouts.ts");
  const hypes = await import("./db/hypes.ts");
  const alerts = await import("./db/admin-alerts.ts");
  return {
    raiseAdminAlert: alerts.raiseAdminAlert,
    clearDueHypes: hypes.clearDueHypes,
    abandonStaleHypes: hypes.abandonStaleHypes,
    listProcessingPayoutsOlderThan: payouts.listProcessingPayoutsOlderThan,
    confirmTransfer: (reference) => payments.confirmTransfer(reference),
    getBalanceKobo: paystack.getBalanceKobo,
    recordReconciliation: money.recordReconciliation,
  };
}

/** The error's class (and HTTP status when it has one), nothing else. */
function describeError(error: unknown): string {
  const name = error instanceof Error ? error.name : "NonError";
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? `${name} ${status}` : name;
}

/** The parts that failed: a payout check, clearing Hypes, the reconciliation. */
export function moneyChecksFailedSteps(result: MoneyChecksResult): string[] {
  const steps: [string, boolean][] = [
    ["payouts", result.payoutsLookupError || result.payoutsErrored > 0],
    ["hypes", result.hypesError],
    ["reconciliation", result.reconciliationError],
  ];
  return steps.filter(([, failed]) => failed).map(([name]) => name);
}

/** HTTP status for the cron response: 500 when any step failed, so the scheduler's log shows it. */
export function cronStatus(result: MoneyChecksResult): 200 | 500 {
  return moneyChecksFailedSteps(result).length > 0 ? 500 : 200;
}

export async function runMoneyChecks(
  now: Date = new Date(),
  deps?: MoneyCheckDeps,
): Promise<MoneyChecksResult> {
  const d = deps ?? (await realDeps());
  const result: MoneyChecksResult = {
    payoutsChecked: 0,
    payoutsSettled: 0,
    payoutsStillPending: 0,
    payoutsErrored: 0,
    payoutsLookupError: false,
    hypesCleared: 0,
    hypesAbandoned: 0,
    hypesError: false,
    reconciliation: null,
    reconciliationError: false,
    reconciliationAlerted: false,
  };

  try {
    const stuck = await d.listProcessingPayoutsOlderThan(
      stuckPayoutCutoff(now),
    );
    result.payoutsChecked = stuck.length;
    for (const { reference } of stuck) {
      try {
        const outcome = await d.confirmTransfer(reference);
        if (outcome === "paid" || outcome === "failed") {
          result.payoutsSettled += 1;
        } else {
          result.payoutsStillPending += 1;
          if (outcome === "ignored") {
            console.error("stuck payout result ignored", reference);
          }
        }
      } catch (error) {
        result.payoutsErrored += 1;
        console.error(
          "stuck payout check failed",
          reference,
          describeError(error),
        );
      }
    }
  } catch (error) {
    result.payoutsLookupError = true;
    console.error("stuck payouts lookup failed", describeError(error));
  }

  // Before the reconciliation, so its run sees today's ledger. Either failing
  // is logged and the reconciliation still runs.
  try {
    result.hypesCleared = await d.clearDueHypes();
  } catch (error) {
    result.hypesError = true;
    console.error("hype clearing failed", describeError(error));
  }
  try {
    result.hypesAbandoned = await d.abandonStaleHypes();
  } catch (error) {
    result.hypesError = true;
    console.error("abandoning stale hypes failed", describeError(error));
  }

  try {
    result.reconciliation = await d.recordReconciliation(
      await d.getBalanceKobo(),
    );
  } catch (error) {
    result.reconciliationError = true;
    console.error("reconciliation failed", describeError(error));
  }

  // A difference is the one thing here that must not wait for someone to open
  // /admin/money. One open alert at a time: while an admin hasn't resolved it,
  // later runs add nothing. The run itself is already recorded, so a failure to
  // raise the alert is logged and doesn't change the result.
  const run = result.reconciliation;
  if (run && (run.differenceKobo !== 0 || !run.ledgerBalanced)) {
    try {
      await d.raiseAdminAlert(
        "reconciliation_difference",
        RECONCILIATION_REFERENCE,
        reconciliationDetail({
          day: lagosDateStamp(now),
          differenceKobo: run.differenceKobo,
          ledgerBalanced: run.ledgerBalanced,
        }),
      );
      result.reconciliationAlerted = true;
    } catch (error) {
      console.error("reconciliation alert failed", describeError(error));
    }
  }

  return result;
}
