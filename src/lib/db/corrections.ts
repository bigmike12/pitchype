// Data access for money corrections (20261215100100_ledger_corrections.sql).
// Every change is a database function that checks the admin role, locks the
// person, checks the balance or the payout's state and writes one balanced
// ledger group plus one append-only record. Nothing here writes a table.

import { createSessionClient } from "@/lib/supabase/server";

import { list, num, obj, str } from "./json";
import { refused, type Result } from "./refusal";

/** Paystack reversed a transfer after it was marked paid. `returnedKobo` is the cash it gave back. */
export async function reversePaidPayout(input: {
  payoutId: string;
  returnedKobo: number;
  reference: string;
  reason: string;
}): Promise<Result<string>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("reverse_paid_payout", {
    payout: input.payoutId,
    returned_kobo: input.returnedKobo,
    reference: input.reference,
    reason: input.reason,
  });
  if (error) return refused(error, "payout reversal");
  return { ok: true, value: data };
}

/** An admin sent a business's wallet balance to its bank by hand. */
export async function payOutBusinessWallet(input: {
  businessId: string;
  amountKobo: number;
  reference: string;
  reason: string;
}): Promise<Result<string>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("pay_out_business_wallet", {
    business: input.businessId,
    amount_kobo: input.amountKobo,
    reference: input.reference,
    reason: input.reason,
  });
  if (error) return refused(error, "business wallet payout");
  return { ok: true, value: data };
}

export type CorrectionRow = {
  id: string;
  kind: string;
  userId: string;
  name: string;
  payoutId: string | null;
  amountKobo: number;
  cashKobo: number;
  reference: string;
  reason: string;
  createdBy: string;
  createdAt: string;
};

/** The most recent corrections, newest first, for admins. */
export async function listCorrections(limit = 50): Promise<CorrectionRow[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("admin_ledger_corrections", {
    page_limit: limit,
    page_offset: 0,
  });
  if (error) throw new Error(`corrections lookup failed (${error.code})`);
  return list(data).map((item) => {
    const row = obj(item);
    return {
      id: str(row.id) ?? "",
      kind: str(row.kind) ?? "",
      userId: str(row.userId) ?? "",
      name: str(row.name) ?? "",
      payoutId: str(row.payoutId),
      amountKobo: num(row.amountKobo) ?? 0,
      cashKobo: num(row.cashKobo) ?? 0,
      reference: str(row.reference) ?? "",
      reason: str(row.reason) ?? "",
      createdBy: str(row.createdBy) ?? "",
      createdAt: str(row.createdAt) ?? "",
    };
  });
}

export type BusinessWallet = { id: string; name: string; balanceKobo: number };

/** Businesses with something in their wallet, largest first, for admins. */
export async function listBusinessWallets(): Promise<BusinessWallet[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("admin_business_wallets");
  if (error) throw new Error(`business wallets lookup failed (${error.code})`);
  return list(data).map((item) => {
    const row = obj(item);
    return {
      id: str(row.id) ?? "",
      name: str(row.name) ?? "",
      balanceKobo: num(row.balanceKobo) ?? 0,
    };
  });
}

/** The ids of payouts already reversed, so the page doesn't offer them again. */
export async function listReversedPayoutIds(): Promise<Set<string>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("ledger_corrections")
    .select("payout_id")
    .eq("kind", "payout_reversed");
  if (error) throw new Error(`reversals lookup failed (${error.code})`);
  return new Set(data.flatMap((row) => (row.payout_id ? [row.payout_id] : [])));
}

/** What a payout took from the wallet and what the transfer cost, or null if there is no such payout. */
export async function getPayoutAmounts(
  payoutId: string,
): Promise<{ amountKobo: number; transferFeeKobo: number } | null> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("payouts")
    .select("amount_kobo, transfer_fee_kobo")
    .eq("id", payoutId)
    .maybeSingle();
  if (error) throw new Error(`payout lookup failed (${error.code})`);
  if (!data) return null;
  return {
    amountKobo: data.amount_kobo,
    transferFeeKobo: data.transfer_fee_kobo,
  };
}
