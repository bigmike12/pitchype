// Data access for Hypes (migrations 20261207100800 to 20261207101400). Fans
// have no account, so the fan's side runs with the service role, from the
// server only. The creator's side (their Hypes, releasing early, paying debt,
// hiding a supporter) uses their session; the database functions check who is
// asking, freeze the amounts and take the locks.

import type { HypeReceiptInput } from "@/lib/hype-receipt";
import type { HypeStatusShown } from "@/lib/hype-wallet";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";

import { refused, type Result } from "./refusal";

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

// The creator's side -----------------------------------------------------------------------------

/** Where a Hype stands on the creator's pages. Unpaid ones never show. */
export type MyHypeStatus = HypeStatusShown;

const SHOWN_STATUSES: MyHypeStatus[] = [
  "held",
  "cleared",
  "released_early",
  "reversed",
];

export type MyHype = {
  id: string;
  supporterName: string | null;
  message: string | null;
  amountKobo: number;
  netKobo: number;
  status: MyHypeStatus;
  paidAt: string;
  clearsAt: string;
  disputed: boolean;
  hiddenFromSupporters: boolean;
};

type MyHypeRow = {
  id: string;
  supporter_name: string | null;
  message: string | null;
  amount_kobo: number;
  net_kobo: number;
  status: string;
  paid_at: string | null;
  clears_at: string | null;
  disputed_at: string | null;
  hidden_from_supporters: boolean;
};

function toMyHype(row: MyHypeRow): MyHype {
  return {
    id: row.id,
    supporterName: row.supporter_name,
    message: row.message,
    amountKobo: row.amount_kobo,
    netKobo: row.net_kobo,
    status: row.status as MyHypeStatus,
    // Every shown status is paid, so both are set.
    paidAt: row.paid_at ?? "",
    clearsAt: row.clears_at ?? "",
    disputed: row.disputed_at !== null,
    hiddenFromSupporters: row.hidden_from_supporters,
  };
}

export const MY_HYPES_PAGE_SIZE = 20;

/**
 * One page of the signed-in creator's paid Hypes, newest first, and totals
 * for the Hypes they keep (my_hype_totals()). Never the fan's email.
 */
export async function listMyHypes(page: number): Promise<{
  rows: MyHype[];
  count: number;
  totals: { count: number; amountKobo: number; netKobo: number };
}> {
  const supabase = await createSessionClient();
  const from = (page - 1) * MY_HYPES_PAGE_SIZE;
  const [list, totals] = await Promise.all([
    supabase
      .rpc("my_hypes", undefined, { count: "exact" })
      .in("status", SHOWN_STATUSES)
      .range(from, from + MY_HYPES_PAGE_SIZE - 1),
    supabase.rpc("my_hype_totals"),
  ]);
  if (list.error) throw new Error(`my hypes failed (${list.error.code})`);
  if (totals.error) {
    throw new Error(`my hype totals failed (${totals.error.code})`);
  }
  const sum = totals.data[0];
  return {
    rows: list.data.map(toMyHype),
    count: list.count ?? 0,
    totals: {
      count: sum?.hypes ?? 0,
      amountKobo: sum?.amount_kobo ?? 0,
      netKobo: sum?.net_kobo ?? 0,
    },
  };
}

/** The signed-in creator's Hypes still on hold, the next to clear first. */
export async function listHeldHypes(): Promise<MyHype[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .rpc("my_hypes")
    .eq("status", "held")
    .order("clears_at", { ascending: true });
  if (error) throw new Error(`held hypes failed (${error.code})`);
  return data.map(toMyHype);
}

export type EarlyRelease = {
  heldKobo: number;
  feeKobo: number;
  releasedKobo: number;
};

/** What releasing the held Hypes now would move (early_release_preview()). */
export async function getEarlyReleasePreview(): Promise<EarlyRelease> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("early_release_preview");
  if (error) throw new Error(`early release preview failed (${error.code})`);
  return data as EarlyRelease;
}

/** Releases every held Hype now, less the early-release fee. */
export async function releaseHeldHypesEarly(): Promise<Result<EarlyRelease>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("release_held_hypes_early");
  if (error) return refused(error, "release hypes early");
  return { ok: true, value: data as EarlyRelease };
}

/** Pays what the creator can of their debt from the wallet. */
export async function payCreatorDebt(): Promise<
  Result<{ paidKobo: number; debtKobo: number }>
> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("pay_creator_debt");
  if (error) return refused(error, "pay creator debt");
  return { ok: true, value: data as { paidKobo: number; debtKobo: number } };
}

/** Hides one of the creator's Hypes from their supporters list, or shows it. */
export async function setHypeHidden(
  hypeId: string,
  hidden: boolean,
): Promise<Result<null>> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("set_hype_hidden", {
    hype: hypeId,
    hidden,
  });
  if (error) return refused(error, "hide hype");
  return { ok: true, value: null };
}
