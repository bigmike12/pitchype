// Admin alerts: what the server notices that a person has to look at (design
// in supabase/migrations/20261218100000_create_admin_alerts.sql). This file
// holds the kinds, the words an admin reads and the one-line "detail" our own
// code stores with each alert. The details are written here, from safe parts
// only (an error code, a currency code, a naira figure): never Paystack's body,
// an email or a card or bank detail. No framework imports, so node tests
// cover it.

import { formatNaira } from "./money.ts";

export const ALERT_KINDS = [
  "payment_needs_review",
  "payment_currency_mismatch",
  "hype_needs_review",
  "reconciliation_difference",
  "job_failed",
] as const;

export type AlertKind = (typeof ALERT_KINDS)[number];

export function isAlertKind(value: string): value is AlertKind {
  return (ALERT_KINDS as readonly string[]).includes(value);
}

/** The reference a reconciliation alert carries: one open alert at a time. */
export const RECONCILIATION_REFERENCE = "reconciliation";

type AlertWords = {
  title: string;
  /** What it means and what to do, for the admin reading it. */
  help: string;
  /** The page to look at, and the words on its link. */
  href: string;
  linkLabel: string;
};

const WORDS: Record<AlertKind, AlertWords> = {
  payment_needs_review: {
    title: "A card payment couldn’t be applied",
    help: "Paystack confirmed this payment, but the hire or payment wouldn’t take it, so nothing was written to the ledger. The money is in our Paystack balance and in nobody’s wallet. Find the reference in the Paystack dashboard, look at the hire, then decide how to put it right.",
    href: "/admin/money/escrow",
    linkLabel: "Hires in escrow",
  },
  payment_currency_mismatch: {
    title: "A card payment came in another currency",
    help: "Pitchype takes naira only, so nothing was recorded. The money is in our Paystack balance and in nobody’s wallet. Find the reference in the Paystack dashboard and decide whether to refund it there.",
    href: "/admin/money/ledger",
    linkLabel: "Ledger",
  },
  hype_needs_review: {
    title: "A Hype is held for review",
    help: "The amount or currency Paystack collected wasn’t what the fan was asked to pay, so the Hype was held and nothing was posted to the ledger. Open it under fan payments, check it against Paystack and decide what to do.",
    href: "/admin/money/hypes",
    linkLabel: "Hypes",
  },
  reconciliation_difference: {
    title: "The ledger and Paystack disagree",
    help: "The daily check found a difference between what the ledger expects and what Paystack holds, or a ledger that doesn’t balance. Open the checks to see the figures and the note, find the cause, and correct it with a reversing entry if the ledger is wrong.",
    href: "/admin/money/reconciliation",
    linkLabel: "Reconciliation",
  },
  job_failed: {
    title: "A daily job step failed",
    help: "A scheduled job couldn’t finish a step. It runs again tomorrow. Check the server logs for the job named here, and mark this dealt with once it’s fixed: a later failure raises a new alert.",
    href: "/admin",
    linkLabel: "Overview",
  },
};

/** The words for a kind; an unknown one (a newer kind than this code) still reads. */
export function alertWords(kind: string): AlertWords {
  if (isAlertKind(kind)) return WORDS[kind];
  return {
    title: "Something needs a look",
    help: "",
    href: "/admin/money",
    linkLabel: "Money",
  };
}

// The details our code stores -------------------------------------------------------------

/** A payment Paystack confirmed that the database refused (an impossible state). */
export function paymentReviewDetail(code: string): string {
  const safe = /^[a-z_]{1,60}$/.test(code) ? code : "unknown";
  return `Paystack confirmed the payment, but it couldn’t be applied (${safe}). Nothing was recorded.`;
}

/** A card payment whose currency wasn't naira. */
export function currencyMismatchDetail(currency: string): string {
  const code = /^[A-Za-z]{3}$/.test(currency)
    ? currency.toUpperCase()
    : "another currency";
  return `Paid in ${code}. Pitchype takes naira only, so nothing was recorded.`;
}

export function hypeReviewDetail(): string {
  return "The amount or currency Paystack collected didn’t match the Hype, so it was held. Nothing was posted.";
}

/**
 * The daily check found the ledger and Paystack apart. The day is the Lagos
 * calendar day the check ran (YYYY-MM-DD, worked out by the caller).
 */
export function reconciliationDetail(input: {
  day: string;
  differenceKobo: number;
  ledgerBalanced: boolean;
}): string {
  const parts: string[] = [];
  if (input.differenceKobo !== 0) {
    parts.push(
      `Paystack and the ledger differed by ${formatNaira(Math.abs(input.differenceKobo))}.`,
    );
  }
  if (!input.ledgerBalanced)
    parts.push("The ledger’s accounts don’t sum to zero.");
  return `Checked ${input.day}. ${parts.join(" ")}`.trim();
}

/** A scheduled job that failed. Both names are our own code's, never an error's words. */
export function jobFailedDetail(job: string, step: string | null): string {
  return step === null
    ? `The ${job} job stopped before it finished.`
    : `The ${job} job couldn’t finish this step: ${step}.`;
}
