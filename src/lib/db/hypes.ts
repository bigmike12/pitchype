// Data access for Hypes (migrations 20261207100800, 20261207100900). Fans have
// no account, so everything here runs with the service role, from the server
// only; the database functions do the checks and freeze the amounts.

import type { HypeReceiptInput } from "@/lib/hype-receipt";
import { createAdminClient } from "@/lib/supabase/admin";

export type HypeRefusal =
  "unavailable" | "amount" | "name" | "message" | "email";

const REFUSALS: Record<string, HypeRefusal> = {
  hype_unavailable: "unavailable",
  hype_amount: "amount",
  hype_name: "name",
  hype_message: "message",
  hype_email: "email",
};

/** The creator behind a handle, for checkout; null if there's none. */
async function creatorIdFor(handle: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from("influencer_profiles")
    .select("user_id")
    .eq("slug", handle)
    .maybeSingle();
  if (error) throw new Error(`hype creator lookup failed (${error.code})`);
  return data?.user_id ?? null;
}

/**
 * Starts a Hype for a fan: start_hype() checks the creator can be Hyped and
 * freezes the amounts. Answers the reference and what to charge, or why not.
 */
export async function startHype(input: {
  handle: string;
  amountKobo: number;
  supporterName: string | null;
  anonymous: boolean;
  message: string | null;
  email: string;
}): Promise<{ reference: string; totalKobo: number } | { error: HypeRefusal }> {
  const creator = await creatorIdFor(input.handle);
  if (!creator) return { error: "unavailable" };
  const { data, error } = await createAdminClient().rpc("start_hype", {
    creator,
    amount: input.amountKobo,
    // The generated types don't model SQL nulls for function arguments.
    supporter_name: input.supporterName as string,
    anonymous: input.anonymous,
    message: input.message as string,
    email: input.email,
  });
  if (error) {
    const refusal = REFUSALS[error.message];
    if (refusal) return { error: refusal };
    throw new Error(`start hype failed (${error.code})`);
  }
  const started = data as { reference: string; totalKobo: number };
  return { reference: started.reference, totalKobo: started.totalKobo };
}

/** record_hype_payment(): see its comment in the migration. */
export async function recordHypePayment(input: {
  reference: string;
  eventKey: string;
  paidKobo: number;
  currency: string;
  paystackFeeKobo: number;
  paidAt: string;
  payload: unknown;
}): Promise<"held" | "duplicate" | "needs_review" | "unknown_reference"> {
  const { data, error } = await createAdminClient().rpc("record_hype_payment", {
    reference: input.reference,
    event_key: input.eventKey,
    paid_kobo: input.paidKobo,
    currency: input.currency,
    paystack_fee_kobo: input.paystackFeeKobo,
    paid_at: input.paidAt,
    payload: input.payload as never,
  });
  if (error) throw new Error(`record hype failed (${error.code})`);
  if (
    data !== "held" &&
    data !== "duplicate" &&
    data !== "needs_review" &&
    data !== "unknown_reference"
  ) {
    throw new Error("record hype: unknown answer");
  }
  return data;
}

/**
 * Claims a paid Hype's receipt: what the email needs the first time, null
 * every time after (or if it isn't paid).
 */
export async function claimHypeReceipt(
  reference: string,
): Promise<(HypeReceiptInput & { email: string }) | null> {
  const { data, error } = await createAdminClient().rpc("claim_hype_receipt", {
    hype_reference: reference,
  });
  if (error) throw new Error(`claim hype receipt failed (${error.code})`);
  return (data as (HypeReceiptInput & { email: string }) | null) ?? null;
}

/** For the return page: the creator's name and handle for a Hype's reference. */
export async function hypeCreatorFor(
  reference: string,
): Promise<{ displayName: string; handle: string | null } | null> {
  const { data, error } = await createAdminClient().rpc("hype_creator", {
    hype_reference: reference,
  });
  if (error) throw new Error(`hype creator lookup failed (${error.code})`);
  return (
    (data as { displayName: string; handle: string | null } | null) ?? null
  );
}

/** The daily job: clears every held Hype past its hold (clear_due_hypes()). */
export async function clearDueHypes(): Promise<number> {
  const { data, error } = await createAdminClient().rpc("clear_due_hypes", {});
  if (error) throw new Error(`clear due hypes failed (${error.code})`);
  return data ?? 0;
}

/** The daily job: Hypes started over 24 hours ago and never paid. */
export async function abandonStaleHypes(): Promise<number> {
  const { data, error } = await createAdminClient().rpc("abandon_stale_hypes");
  if (error) throw new Error(`abandon stale hypes failed (${error.code})`);
  return data ?? 0;
}

/** mark_hype_disputed(): a Paystack dispute opened on this Hype. */
export async function markHypeDisputed(
  reference: string,
  eventKey: string,
): Promise<"disputed" | "duplicate" | "unknown_reference"> {
  const { data, error } = await createAdminClient().rpc("mark_hype_disputed", {
    reference,
    event_key: eventKey,
  });
  if (error) throw new Error(`mark hype disputed failed (${error.code})`);
  return data as "disputed" | "duplicate" | "unknown_reference";
}

/** clear_hype_dispute(): a dispute Pitchype won. */
export async function clearHypeDispute(
  reference: string,
  eventKey: string,
): Promise<"resolved" | "duplicate" | "unknown_reference"> {
  const { data, error } = await createAdminClient().rpc("clear_hype_dispute", {
    reference,
    event_key: eventKey,
  });
  if (error) throw new Error(`clear hype dispute failed (${error.code})`);
  return data as "resolved" | "duplicate" | "unknown_reference";
}

/** reverse_hype(): a dispute Pitchype lost; see its comment in the migration. */
export async function reverseHype(
  reference: string,
  eventKey: string,
  refundedKobo: number,
  chargebackFeeKobo: number,
): Promise<"reversed" | "duplicate" | "unknown_reference" | "not_paid"> {
  const { data, error } = await createAdminClient().rpc("reverse_hype", {
    reference,
    event_key: eventKey,
    refunded_kobo: refundedKobo,
    chargeback_fee_kobo: chargebackFeeKobo,
  });
  if (error) throw new Error(`reverse hype failed (${error.code})`);
  return (
    data as {
      result: "reversed" | "duplicate" | "unknown_reference" | "not_paid";
    }
  ).result;
}
