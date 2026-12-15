// What an admin types for a money correction, checked before the database
// function checks it again (20261215100100_ledger_corrections.sql). The limits
// mirror that migration: change them together.

import { parseNairaAmount } from "./settle-preview.ts";

export const CORRECTION_REASON_MIN = 10;
export const CORRECTION_REASON_MAX = 500;
export const CORRECTION_REFERENCE_MIN = 3;
export const CORRECTION_REFERENCE_MAX = 100;

export type CorrectionKind = "payout_reversed" | "business_wallet_paid_out";

export function correctionKindWords(kind: string): string {
  return kind === "payout_reversed"
    ? "Payout reversed by Paystack"
    : kind === "business_wallet_paid_out"
      ? "Business wallet paid out by hand"
      : "Correction";
}

export type CorrectionTextErrors = { reason?: string; reference?: string };

/** The reason and outside reference, trimmed, or what to tell the admin. */
export function parseCorrectionText(input: {
  reason: string;
  reference: string;
}):
  | { ok: true; reason: string; reference: string }
  | { ok: false; errors: CorrectionTextErrors } {
  const reason = input.reason.trim();
  const reference = input.reference.trim();
  const errors: CorrectionTextErrors = {};
  if (
    reason.length < CORRECTION_REASON_MIN ||
    reason.length > CORRECTION_REASON_MAX
  ) {
    errors.reason = `Write a reason of ${CORRECTION_REASON_MIN} to ${CORRECTION_REASON_MAX} characters.`;
  }
  if (
    reference.length < CORRECTION_REFERENCE_MIN ||
    reference.length > CORRECTION_REFERENCE_MAX
  ) {
    errors.reference = `Enter the Paystack or bank reference, ${CORRECTION_REFERENCE_MIN} to ${CORRECTION_REFERENCE_MAX} characters.`;
  }
  if (errors.reason || errors.reference) return { ok: false, errors };
  return { ok: true, reason, reference };
}

/**
 * The cash Paystack returned for a reversed payout, in kobo: it must lie
 * between what the bank was sent (the amount less our transfer cost) and the
 * whole amount taken from the wallet. The database checks the same range.
 */
export function parseReturnedAmount(
  input: string,
  payout: { amountKobo: number; transferFeeKobo: number },
): { ok: true; kobo: number } | { ok: false; error: string } {
  const parsed = parseNairaAmount(input);
  if (!parsed.ok) return parsed;
  const least = payout.amountKobo - payout.transferFeeKobo;
  if (parsed.kobo < least || parsed.kobo > payout.amountKobo) {
    return {
      ok: false,
      error:
        "Enter what Paystack gave back: the amount the bank was sent, or the whole amount if it returned the transfer cost too.",
    };
  }
  return { ok: true, kobo: parsed.kobo };
}
