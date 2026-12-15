"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import { parseCorrectionText, parseReturnedAmount } from "@/lib/corrections";
import {
  getPayoutAmounts,
  payOutBusinessWallet,
  reversePaidPayout,
} from "@/lib/db/corrections";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { isUuid, text, type FormState } from "@/lib/form-data";
import { formatNaira } from "@/lib/money";
import { refusalText } from "@/lib/refusals";
import { parseNairaAmount } from "@/lib/settle-preview";

// Sign-in and the admin role first, then the inputs, then the database
// function, which checks the admin role, the payout's state and the balance
// again under its locks. The confirmation box is required here too.

export type ReversePayoutState = FormState<
  "amount" | "reference" | "reason" | "confirm"
>;
export type WalletPayoutState = FormState<
  "amount" | "reference" | "reason" | "confirm"
>;

const CONFIRM_FIRST = "Tick the box to say you’ve checked this.";

export async function reversePayoutAction(
  _previous: ReversePayoutState,
  form: FormData,
): Promise<ReversePayoutState> {
  await requireRole("admin");
  const values = {
    amount: text(form, "amount"),
    reference: text(form, "reference"),
    reason: text(form, "reason"),
  };
  const payoutId = text(form, "payoutId");
  if (!isUuid(payoutId)) {
    return { status: "error", message: refusalText("no_such_payout") };
  }
  const payout = await getPayoutAmounts(payoutId);
  if (!payout) {
    return { status: "error", message: refusalText("no_such_payout") };
  }

  const returned = parseReturnedAmount(values.amount, payout);
  const wording = parseCorrectionText(values);
  const errors: NonNullable<ReversePayoutState["errors"]> = {};
  if (!returned.ok) errors.amount = returned.error;
  if (!wording.ok) Object.assign(errors, wording.errors);
  if (text(form, "confirm") !== "on") errors.confirm = CONFIRM_FIRST;
  if (!returned.ok || !wording.ok || errors.confirm) {
    return { status: "error", errors, values };
  }

  const result = await reversePaidPayout({
    payoutId,
    returnedKobo: returned.kobo,
    reference: wording.reference,
    reason: wording.reason,
  });
  if (!result.ok) {
    return { status: "error", message: refusalText(result.reason), values };
  }
  sendEmailsAfterResponse();
  refresh();
  return {
    status: "success",
    message: `Recorded. ${formatNaira(payout.amountKobo)} is back in the creator’s wallet and they’ve been told.`,
  };
}

export async function payOutWalletAction(
  _previous: WalletPayoutState,
  form: FormData,
): Promise<WalletPayoutState> {
  await requireRole("admin");
  const values = {
    amount: text(form, "amount"),
    reference: text(form, "reference"),
    reason: text(form, "reason"),
  };
  const businessId = text(form, "businessId");
  if (!isUuid(businessId)) {
    return { status: "error", message: refusalText("no_such_business") };
  }

  const amount = parseNairaAmount(values.amount);
  const wording = parseCorrectionText(values);
  const errors: NonNullable<WalletPayoutState["errors"]> = {};
  if (!amount.ok) errors.amount = amount.error;
  if (!wording.ok) Object.assign(errors, wording.errors);
  if (text(form, "confirm") !== "on") errors.confirm = CONFIRM_FIRST;
  if (!amount.ok || !wording.ok || errors.confirm) {
    return { status: "error", errors, values };
  }

  const result = await payOutBusinessWallet({
    businessId,
    amountKobo: amount.kobo,
    reference: wording.reference,
    reason: wording.reason,
  });
  if (!result.ok) {
    return { status: "error", message: refusalText(result.reason), values };
  }
  sendEmailsAfterResponse();
  refresh();
  return {
    status: "success",
    message: `Recorded. ${formatNaira(amount.kobo)} is out of the business’s wallet and they’ve been told.`,
  };
}
