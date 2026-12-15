// Data access for Hypes (migrations 20261207100800 to 20261207101400). Fans
// have no account, so the fan's side runs with the service role, from the
// server only. The creator's side (their Hypes, releasing early, paying debt,
// hiding a supporter) uses their session; the database functions check who is
// asking, freeze the amounts and take the locks.

import type { AdminHypeRow, HypeFilter, HypeStatus } from "@/lib/hype-admin";
import type { HypeReceiptInput } from "@/lib/hype-receipt";
import type { HypeStatusShown } from "@/lib/hype-wallet";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";

import { bool, isObject, list, num, obj, str } from "./json";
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

/**
 * Clears one creator's Hypes whose hold is over, so their wallet and Hypes
 * page never wait for the daily job (design §6.5). The same function the job
 * and request_payout() run, under the same locks, so repeating it is safe. A
 * failure leaves them held for the job; the page still loads.
 */
export async function clearDueHypesOf(userId: string): Promise<void> {
  const { error } = await createAdminClient().rpc("clear_due_hypes", {
    person: userId,
  });
  if (error) console.error(`clearing due hypes failed (${error.code})`);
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

/**
 * Releases every held Hype now, less the early-release fee. Refused
 * (amount_changed) unless what's held is still the amount the creator saw.
 */
export async function releaseHeldHypesEarly(
  expectedHeldKobo: number,
): Promise<Result<EarlyRelease>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("release_held_hypes_early", {
    expected_held_kobo: expectedHeldKobo,
  });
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

// Admins: fan payments (design §6.9) ------------------------------------------------------------
// Session client; every function refuses anyone but an admin inside the
// database.

// The generated types don't model SQL nulls for function arguments.
const nullable = <T>(value: T | null | undefined) => (value ?? null) as T;

export type AdminHypeTotals = {
  collectedKobo: number;
  paystackChargesKobo: number;
  /** Our fees and card surcharges, less what Paystack charged on the same payments. */
  netRevenueKobo: number;
  creatorCreditsKobo: number;
  heldKobo: number;
  debtOutstandingKobo: number;
  releasedEarlyCount: number;
  reversedCount: number;
  needsReviewCount: number;
  disputedCount: number;
};

/** Totals for Hypes paid in [fromAt, toAt), and the balances right now. */
export async function getAdminHypeTotals(
  fromAt: string,
  toAt: string,
): Promise<AdminHypeTotals> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("admin_hype_totals", {
    from_at: fromAt,
    to_at: toAt,
  });
  if (error) throw new Error(`hype totals failed (${error.code})`);
  const t = obj(data);
  return {
    collectedKobo: num(t.collectedKobo) ?? 0,
    paystackChargesKobo: num(t.paystackChargesKobo) ?? 0,
    // The database returns the gross (fees and surcharges); Paystack's own
    // charge on these payments is ours to pay, so the kept amount is the gross less it.
    netRevenueKobo:
      (num(t.revenueKobo) ?? 0) - (num(t.paystackChargesKobo) ?? 0),
    creatorCreditsKobo: num(t.creatorCreditsKobo) ?? 0,
    heldKobo: num(t.heldKobo) ?? 0,
    debtOutstandingKobo: num(t.debtOutstandingKobo) ?? 0,
    releasedEarlyCount: num(t.releasedEarlyCount) ?? 0,
    reversedCount: num(t.reversedCount) ?? 0,
    needsReviewCount: num(t.needsReviewCount) ?? 0,
    disputedCount: num(t.disputedCount) ?? 0,
  };
}

export const ADMIN_HYPES_PAGE_SIZE = 50;

/** One page (50) of Hypes matching the filters, newest first; never the fan's email. */
export async function listAdminHypes(
  filter: Pick<HypeFilter, "status" | "creator" | "reference">,
  period: { fromAt: string; toAt: string },
  page: number,
): Promise<{ total: number; rows: AdminHypeRow[] }> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("admin_list_hypes", {
    status: nullable<HypeStatus>(filter.status),
    creator: nullable<string>(filter.creator),
    from_at: period.fromAt,
    to_at: period.toAt,
    reference: nullable<string>(filter.reference),
    page,
  });
  if (error) throw new Error(`hype list failed (${error.code})`);
  const root = obj(data);
  return {
    total: num(root.total) ?? 0,
    rows: list(root.rows).flatMap((r) => {
      if (!isObject(r) || !str(r.id)) return [];
      return [
        {
          id: str(r.id) ?? "",
          reference: str(r.reference) ?? "",
          creatorId: str(r.creator_id) ?? "",
          creatorName: str(r.creator_name),
          creatorHandle: str(r.creator_handle),
          amountKobo: num(r.amount_kobo) ?? 0,
          chargeKobo: num(r.charge_kobo) ?? 0,
          feeKobo: num(r.fee_kobo) ?? 0,
          netKobo: num(r.net_kobo) ?? 0,
          totalKobo: num(r.total_kobo) ?? 0,
          status: str(r.status) ?? "",
          paidAt: str(r.paid_at),
          clearsAt: str(r.clears_at),
          createdAt: str(r.created_at) ?? "",
          disputed: bool(r.disputed),
        },
      ];
    }),
  };
}

export type AdminHypeTrail = {
  hype: AdminHypeRow & {
    supporterName: string | null;
    anonymous: boolean;
    message: string | null;
    /** The fan's email: on this page only, for chargeback evidence. */
    email: string;
    disputedAt: string | null;
    reversedAt: string | null;
    hiddenFromSupporters: boolean;
    feeConfigId: string;
  };
  groups: {
    groupId: string;
    eventType: string;
    createdAt: string;
    actorName: string;
    reason: string | null;
    paystackReference: string | null;
    /** The early-release group, shared with the creator's other Hypes. */
    shared: boolean;
    lines: { account: string; ownerName: string | null; amountKobo: number }[];
  }[];
  addsUp: boolean;
};

/** One Hype and every ledger group that moved its money; null if there's no such Hype. */
export async function getAdminHypeTrail(
  hypeId: string,
): Promise<AdminHypeTrail | null> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("admin_hype_trail", {
    hype: hypeId,
  });
  if (error) {
    if (error.message === "no_such_hype" || error.code === "22P02") return null;
    throw new Error(`hype trail failed (${error.code})`);
  }
  const root = obj(data);
  const h = obj(root.hype);
  if (!str(h.id)) return null;
  return {
    hype: {
      id: str(h.id) ?? "",
      reference: str(h.reference) ?? "",
      creatorId: str(h.creator_id) ?? "",
      creatorName: str(h.creator_name),
      creatorHandle: str(h.creator_handle),
      amountKobo: num(h.amount_kobo) ?? 0,
      chargeKobo: num(h.charge_kobo) ?? 0,
      feeKobo: num(h.fee_kobo) ?? 0,
      netKobo: num(h.net_kobo) ?? 0,
      totalKobo: num(h.total_kobo) ?? 0,
      status: str(h.status) ?? "",
      paidAt: str(h.paid_at),
      clearsAt: str(h.clears_at),
      createdAt: str(h.created_at) ?? "",
      disputed: str(h.disputed_at) !== null && str(h.status) !== "reversed",
      supporterName: str(h.supporter_name),
      anonymous: bool(h.anonymous),
      message: str(h.message),
      email: str(h.email) ?? "",
      disputedAt: str(h.disputed_at),
      reversedAt: str(h.reversed_at),
      hiddenFromSupporters: bool(h.hidden_from_supporters),
      feeConfigId: str(h.fee_config_id) ?? "",
    },
    groups: list(root.groups).flatMap((g) => {
      if (!isObject(g) || !str(g.group_id)) return [];
      return [
        {
          groupId: str(g.group_id) ?? "",
          eventType: str(g.event_type) ?? "",
          createdAt: str(g.created_at) ?? "",
          actorName: str(g.actor_name) ?? "System",
          reason: str(g.reason),
          paystackReference: str(g.paystack_reference),
          shared: bool(g.shared),
          lines: list(g.lines).flatMap((l) => {
            if (!isObject(l)) return [];
            return [
              {
                account: str(l.account) ?? "",
                ownerName: str(l.owner_name),
                amountKobo: num(l.amount_kobo) ?? 0,
              },
            ];
          }),
        },
      ];
    }),
    addsUp: bool(root.adds_up),
  };
}

export type CreatorDebt = {
  creatorId: string;
  displayName: string;
  handle: string | null;
  debtKobo: number;
  earlyReleaseBlocked: boolean;
  blockedReason: string | null;
  blockedAt: string | null;
};

/** Creators who owe debt or have early release blocked, most owed first. */
export async function listCreatorDebts(): Promise<CreatorDebt[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("admin_creator_debts");
  if (error) throw new Error(`creator debts failed (${error.code})`);
  return data.map((row) => ({
    creatorId: row.creator_id,
    displayName: row.display_name,
    handle: row.handle,
    debtKobo: row.debt_kobo,
    earlyReleaseBlocked: row.early_release_blocked,
    blockedReason: row.blocked_reason,
    blockedAt: row.blocked_at,
  }));
}

/** Turns a creator's early release off (a reason is required) or back on. */
export async function setEarlyReleaseBlock(
  creatorId: string,
  blocked: boolean,
  reason: string | null,
): Promise<Result<null>> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("admin_set_early_release_block", {
    creator: creatorId,
    blocked,
    reason: nullable<string>(reason),
  });
  if (error) return refused(error, "set early release block");
  return { ok: true, value: null };
}
