// Where Paystack's word becomes money in our ledger: a verified card payment
// funds a hire (or is stranded into the business wallet), a verified transfer
// result settles a payout. Used by the Paystack webhook, the payment callback
// page and the stuck-payout poller.
//
// Invariants (CLAUDE.md §6 rules 4–6, spec §4 rules 3–4, §11 call 4):
//   - Paystack's verify endpoint is the only source of truth. The webhook body
//     and the browser give us a reference, nothing else.
//   - Idempotency lives in the database: record_card_payment and finish_payout
//     store the event key first and answer 'duplicate' on a repeat, so calling
//     these twice, or from the webhook and the callback at once, is safe.
//   - A payout is failed only when Paystack itself says failed or reversed, or
//     cannot find a transfer approved more than 15 minutes ago.
//   - Only a trimmed copy of Paystack's answer is stored: no customer,
//     authorization, card or bank details.
//
// No Supabase or fetch of its own: the database and Paystack come in through
// `deps`, so node tests pass fakes without a mocking framework.

import {
  currencyMismatchDetail,
  hypeReviewDetail,
  paymentReviewDetail,
  type AlertKind,
} from "./admin-alerts.ts";
import { MoneyStateError } from "./db/money-errors.ts";
import {
  PaystackError,
  fetchDispute,
  isValidSignature,
  verifyTransaction,
  verifyTransfer,
} from "./paystack.ts";

type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

/** Tells the admins something needs a look (lib/db/admin-alerts.ts). */
export type RaiseAlert = (
  kind: AlertKind,
  reference: string,
  detail: string,
) => Promise<void>;

/**
 * Raises an alert for the admins. Best effort: the payment's own answer
 * doesn't depend on it, and the log line beside each call stays as the
 * fallback, so a failure here is logged and never changes the result.
 */
async function alertAdmins(
  raise: RaiseAlert,
  kind: AlertKind,
  reference: string,
  detail: string,
): Promise<void> {
  try {
    await raise(kind, reference, detail);
  } catch {
    console.error("admin alert not saved", kind, reference);
  }
}

export type CardDeps = {
  raiseAdminAlert: RaiseAlert;
  verifyTransaction: typeof verifyTransaction;
  recordCardPayment: (input: {
    reference: string;
    paidKobo: number;
    paystackFeeKobo: number;
    eventKey: string;
    payload: Json;
  }) => Promise<"funded" | "stranded" | "duplicate" | "unknown_reference">;
};

export type TransferDeps = {
  verifyTransfer: typeof verifyTransfer;
  getPayoutByReference: (reference: string) => Promise<{
    id: string;
    status: string;
    approvedAt: string | null;
  } | null>;
  finishPayout: (input: {
    reference: string;
    outcome: "paid" | "failed";
    eventKey: string;
    payload: Json;
  }) => Promise<"paid" | "failed" | "duplicate" | "ignored">;
  now: () => Date;
};

// The real dependencies, in one place. The database modules are imported
// lazily because they load the Supabase clients, which node tests cannot.
async function realDeps(): Promise<CardDeps & TransferDeps> {
  const money = await import("./db/money.ts");
  const payouts = await import("./db/payouts.ts");
  const alerts = await import("./db/admin-alerts.ts");
  return {
    raiseAdminAlert: alerts.raiseAdminAlert,
    verifyTransaction,
    verifyTransfer,
    recordCardPayment: money.recordCardPayment,
    getPayoutByReference: payouts.getPayoutByReference,
    finishPayout: payouts.finishPayout,
    now: () => new Date(),
  };
}

/** Copies the named fields of Paystack's data object, plain values only. */
function trim(raw: unknown, keys: string[]): { [key: string]: Json } {
  const source =
    typeof raw === "object" && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const kept: { [key: string]: Json } = {};
  for (const key of keys) {
    const value = source[key];
    kept[key] =
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
        ? value
        : null;
  }
  return kept;
}

export type CardPaymentResult =
  | "funded"
  | "stranded"
  | "duplicate"
  | "mismatch"
  | "pending"
  | "failed"
  | "unknown"
  | "needs_review";

/**
 * Asks Paystack about a card payment and, if it succeeded, records it.
 * Throws when Paystack or the database can't be reached; the caller retries.
 */
export async function confirmCardPayment(
  reference: string,
  deps?: CardDeps,
): Promise<CardPaymentResult> {
  const d = deps ?? (await realDeps());
  const verified = await d.verifyTransaction(reference);
  if (verified.status === "pending") return "pending";
  if (verified.status === "failed" || verified.status === "abandoned") {
    return "failed";
  }
  // Every payment is started in naira; anything else is not ours to apply.
  // Logged (event and reference only) and raised as an alert for an admin.
  if (verified.currency !== "NGN") {
    console.error("card payment currency mismatch", reference);
    await alertAdmins(
      d.raiseAdminAlert,
      "payment_currency_mismatch",
      reference,
      currencyMismatchDetail(verified.currency),
    );
    return "mismatch";
  }

  try {
    const result = await d.recordCardPayment({
      reference,
      paidKobo: verified.amountKobo,
      paystackFeeKobo: verified.feesKobo,
      eventKey: `charge.success:${reference}`,
      payload: trim(verified.raw, [
        "reference",
        "amount",
        "fees",
        "currency",
        "status",
        "channel",
        "paid_at",
        "id",
      ]),
    });
    return result === "unknown_reference" ? "unknown" : result;
  } catch (error) {
    if (error instanceof MoneyStateError) {
      console.error("card payment needs review", reference, error.code);
      await alertAdmins(
        d.raiseAdminAlert,
        "payment_needs_review",
        reference,
        paymentReviewDetail(error.code),
      );
      return "needs_review";
    }
    throw error;
  }
}

// Pay for all: one charge that funds several hires -------------------------------------------

export type BatchDeps = {
  raiseAdminAlert: RaiseAlert;
  verifyTransaction: typeof verifyTransaction;
  recordBatchPayment: CardDeps["recordCardPayment"];
};

/**
 * Asks Paystack about a pay-for-all charge and, if it succeeded, records it
 * for every hire in the batch. The same answers as confirmCardPayment; the
 * return page then reads each hire's own result from the database.
 */
export async function confirmBatchPayment(
  reference: string,
  deps?: BatchDeps,
): Promise<CardPaymentResult> {
  const d =
    deps ??
    (await (async () => {
      const real = await realDeps();
      const money = await import("./db/money.ts");
      return {
        raiseAdminAlert: real.raiseAdminAlert,
        verifyTransaction: real.verifyTransaction,
        recordBatchPayment: money.recordBatchPayment,
      };
    })());
  const verified = await d.verifyTransaction(reference);
  if (verified.status === "pending") return "pending";
  if (verified.status === "failed" || verified.status === "abandoned") {
    return "failed";
  }
  if (verified.currency !== "NGN") {
    console.error("batch payment currency mismatch", reference);
    await alertAdmins(
      d.raiseAdminAlert,
      "payment_currency_mismatch",
      reference,
      currencyMismatchDetail(verified.currency),
    );
    return "mismatch";
  }

  try {
    const result = await d.recordBatchPayment({
      reference,
      paidKobo: verified.amountKobo,
      paystackFeeKobo: verified.feesKobo,
      eventKey: `charge.success:${reference}`,
      payload: trim(verified.raw, [
        "reference",
        "amount",
        "fees",
        "currency",
        "status",
        "channel",
        "paid_at",
        "id",
      ]),
    });
    return result === "unknown_reference" ? "unknown" : result;
  } catch (error) {
    if (error instanceof MoneyStateError) {
      console.error("batch payment needs review", reference, error.code);
      await alertAdmins(
        d.raiseAdminAlert,
        "payment_needs_review",
        reference,
        paymentReviewDetail(error.code),
      );
      return "needs_review";
    }
    throw error;
  }
}

// Hypes (Creator Hub design §6.4) ------------------------------------------------------------

export type HypeDeps = {
  raiseAdminAlert: RaiseAlert;
  verifyTransaction: typeof verifyTransaction;
  recordHypePayment: (input: {
    reference: string;
    eventKey: string;
    paidKobo: number;
    currency: string;
    paystackFeeKobo: number;
    paidAt: string;
    payload: Json;
  }) => Promise<"held" | "duplicate" | "needs_review" | "unknown_reference">;
};

export type HypeResult =
  | "held"
  | "duplicate"
  | "needs_review"
  | "unknown_reference"
  | "pending"
  | "failed";

/**
 * Asks Paystack about a fan's Hype and, if it succeeded, records it. The
 * database decides the rest: a different amount or currency is held for
 * review with nothing posted. Throws when Paystack or the database can't be
 * reached; the caller retries.
 */
export async function confirmHype(
  reference: string,
  deps?: HypeDeps,
): Promise<HypeResult> {
  const d = deps ?? (await realHypeDeps());
  const verified = await d.verifyTransaction(reference);
  if (verified.status === "pending") return "pending";
  if (verified.status === "failed" || verified.status === "abandoned") {
    return "failed";
  }

  const payload = trim(verified.raw, [
    "reference",
    "amount",
    "fees",
    "currency",
    "status",
    "channel",
    "paid_at",
    "id",
  ]);
  const result = await d.recordHypePayment({
    reference,
    eventKey: `charge.success:${reference}`,
    paidKobo: verified.amountKobo,
    currency: verified.currency,
    paystackFeeKobo: verified.feesKobo,
    paidAt:
      typeof payload.paid_at === "string"
        ? payload.paid_at
        : new Date().toISOString(),
    payload,
  });
  if (result === "needs_review") {
    console.error("hype needs review", reference);
    await alertAdmins(
      d.raiseAdminAlert,
      "hype_needs_review",
      reference,
      hypeReviewDetail(),
    );
  }
  return result;
}

// A newly held Hype gets its receipt once the response has gone out, whichever
// of the webhook and the return page recorded it.
async function realHypeDeps(): Promise<HypeDeps> {
  const [hypes, { after }, receipts, alerts] = await Promise.all([
    import("./db/hypes.ts"),
    import("next/server"),
    import("./send-hype-receipt.ts"),
    import("./db/admin-alerts.ts"),
  ]);
  return {
    raiseAdminAlert: alerts.raiseAdminAlert,
    verifyTransaction,
    recordHypePayment: async (input) => {
      const result = await hypes.recordHypePayment(input);
      if (result === "held")
        after(() => receipts.sendHypeReceipt(input.reference));
      return result;
    },
  };
}

// Hype chargebacks (Creator Hub design §6.7) --------------------------------------------------
//
// What Paystack's docs say (docs-v2.paystack.com, Manage Disputes and the
// Dispute API, read 2026-12-02; the webhook payload itself isn't documented):
// events charge.dispute.create, charge.dispute.remind (every 4 hours while
// open) and charge.dispute.resolve; a dispute has id, status
// (awaiting-merchant-feedback | awaiting-bank-feedback | pending | resolved),
// resolution (merchant-accepted | declined; "auto-accepted" appears in
// samples for disputes Paystack accepts after 16 hours), refund_amount in
// kobo and transaction.reference. Like the other events, only the dispute's
// id is read from the body: GET /dispute/:id is believed instead. Nothing
// says how Paystack's chargeback fee shows, so none is booked here; the daily
// reconciliation will show it (docs/TODO.md).

export type HypeDisputeResult =
  | "disputed"
  | "resolved"
  | "reversed"
  | "duplicate"
  | "unknown_reference"
  | "not_paid"
  | "ignored"
  | "pending";

export type HypeDisputeDeps = {
  fetchDispute: typeof fetchDispute;
  markHypeDisputed: (
    reference: string,
    eventKey: string,
  ) => Promise<"disputed" | "duplicate" | "unknown_reference">;
  clearHypeDispute: (
    reference: string,
    eventKey: string,
  ) => Promise<"resolved" | "duplicate" | "unknown_reference">;
  reverseHype: (
    reference: string,
    eventKey: string,
    refundedKobo: number,
    chargebackFeeKobo: number,
  ) => Promise<"reversed" | "duplicate" | "unknown_reference" | "not_paid">;
};

async function realHypeDisputeDeps(): Promise<HypeDisputeDeps> {
  const hypes = await import("./db/hypes.ts");
  return {
    fetchDispute,
    markHypeDisputed: hypes.markHypeDisputed,
    clearHypeDispute: hypes.clearHypeDispute,
    reverseHype: hypes.reverseHype,
  };
}

/**
 * Applies a Paystack dispute event to the Hype it's about. Disputes on hire
 * payments are out of scope (an admin handles them in Paystack) and answer
 * "ignored". "pending" means Paystack's dispute doesn't yet show what the
 * event said: the webhook asks Paystack to send it again.
 */
export async function confirmHypeDispute(
  disputeId: number,
  event: string,
  deps?: HypeDisputeDeps,
): Promise<HypeDisputeResult> {
  const d = deps ?? (await realHypeDisputeDeps());
  const dispute = await d.fetchDispute(disputeId);
  if (dispute.reference === null || !HYPE_REFERENCE.test(dispute.reference)) {
    return "ignored";
  }
  if (dispute.currency !== "NGN") {
    console.error(
      "paystack dispute in another currency",
      disputeId,
      dispute.reference,
    );
    return "ignored";
  }

  // The fetched dispute decides, not the event's name: a create retried after
  // the resolve must settle it, or the Hype would stay disputed for ever.
  if (dispute.status !== "resolved") {
    if (event === "charge.dispute.resolve") return "pending";
    return d.markHypeDisputed(dispute.reference, `dispute:${disputeId}:open`);
  }
  const key = `dispute:${disputeId}:resolve`;
  if (dispute.resolution === "declined" || dispute.refundAmountKobo === 0) {
    return d.clearHypeDispute(dispute.reference, key);
  }
  if (dispute.refundAmountKobo === null) return "pending";
  return d.reverseHype(dispute.reference, key, dispute.refundAmountKobo, 0);
}

/** 15 minutes before `now`: a transfer still unknown to Paystack after this is treated as never sent. */
export function stuckPayoutCutoff(now: Date): Date {
  return new Date(now.getTime() - 15 * 60_000);
}

export type TransferResult =
  | "paid"
  | "failed"
  | "duplicate"
  | "ignored"
  | "pending"
  // Paystack has no such transfer, but the payout was approved less than 15
  // minutes ago, so it may still be on its way: nothing is failed yet.
  | "not_sent_yet"
  | "unknown";

/** Asks Paystack about a payout's transfer and settles the payout if Paystack has an answer. */
export async function confirmTransfer(
  reference: string,
  deps?: TransferDeps,
): Promise<TransferResult> {
  const d = deps ?? (await realDeps());
  const payout = await d.getPayoutByReference(reference);
  if (!payout) return "unknown";

  const verified = await d.verifyTransfer(reference);
  let outcome: "paid" | "failed";
  let eventKey: string;
  if (verified.status === "success") {
    outcome = "paid";
    eventKey = `transfer.success:${reference}`;
  } else if (verified.status === "failed" || verified.status === "reversed") {
    outcome = "failed";
    eventKey = `transfer.${verified.status}:${reference}`;
  } else if (verified.status === "not_found") {
    // Paystack never received it (we stopped between approval and sending).
    // Give an in-flight request time to land before re-crediting the wallet,
    // and only ever for a payout we sent (finish_payout guards this too).
    if (payout.status !== "processing") return "pending";
    const approvedAt =
      payout.approvedAt === null ? NaN : Date.parse(payout.approvedAt);
    const stuck = approvedAt < stuckPayoutCutoff(d.now()).getTime();
    if (!stuck) return "not_sent_yet";
    outcome = "failed";
    eventKey = `transfer.not_found:${reference}`;
  } else {
    return "pending";
  }

  const result = await d.finishPayout({
    reference,
    outcome,
    eventKey,
    payload: trim(verified.raw, [
      "reference",
      "status",
      "amount",
      "transfer_code",
      "id",
      "transferred_at",
    ]),
  });
  if (result === "ignored") {
    // A result contradicting a final payout (e.g. reversed after paid). It
    // moves no money; the reconciliation difference shows it to an admin.
    console.error("payout event ignored", reference);
  }
  return result;
}

export type WebhookDeps = {
  confirmCardPayment: (reference: string) => Promise<CardPaymentResult>;
  confirmBatchPayment: (reference: string) => Promise<CardPaymentResult>;
  confirmTransfer: (reference: string) => Promise<TransferResult>;
  confirmHype: (reference: string) => Promise<HypeResult>;
  confirmHypeDispute: (
    disputeId: number,
    event: string,
  ) => Promise<HypeDisputeResult>;
};

type WebhookResponse = {
  status: number;
  body: { ok: boolean; result?: string };
};

// The references we create (start_payment, approve_payout, start_hype).
// Anything else is not ours, and is never sent on to Paystack.
export const HYPE_REFERENCE = /^pit_hy_[0-9a-f]{32}$/;
const CARD_REFERENCE = /^pit_[0-9a-f]{32}$/;
export const BATCH_REFERENCE = /^pit_bt_[0-9a-f]{32}$/;
const PAYOUT_REFERENCE = /^pit_po_[0-9a-f]{32}$/;
const DISPUTE_EVENTS = new Set([
  "charge.dispute.create",
  "charge.dispute.remind",
  "charge.dispute.resolve",
]);
const TRANSFER_EVENTS = new Set([
  "transfer.success",
  "transfer.failed",
  "transfer.reversed",
]);

/**
 * Decides what a Paystack webhook means. The signature is checked on the raw
 * body before anything is parsed; then only the event name and the reference
 * are read, and the payment or transfer is verified with Paystack.
 *
 * 200 tells Paystack to stop; 5xx makes it retry. Retried: a Paystack or
 * database outage, any Paystack error but 400/404 (rate limits, key
 * problems), and a charge Paystack still calls pending.
 */
export async function handlePaystackWebhook(
  rawBody: string,
  signature: string | null,
  deps: WebhookDeps = {
    confirmCardPayment,
    confirmBatchPayment,
    confirmTransfer,
    confirmHype,
    confirmHypeDispute: (id, event) => confirmHypeDispute(id, event),
  },
): Promise<WebhookResponse> {
  if (!isValidSignature(rawBody, signature)) {
    return { status: 401, body: { ok: false } };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { ok: false } };
  }

  const event =
    typeof parsed === "object" && parsed !== null
      ? (parsed as { event?: unknown }).event
      : undefined;
  const data =
    typeof parsed === "object" && parsed !== null
      ? (parsed as { data?: unknown }).data
      : undefined;
  const reference =
    typeof data === "object" && data !== null
      ? (data as { reference?: unknown }).reference
      : undefined;
  // A dispute is named by its own id; its charge's reference comes from
  // Paystack's copy of the dispute, not from this body.
  const disputeId =
    typeof data === "object" && data !== null
      ? (data as { id?: unknown }).id
      : undefined;
  const isDispute =
    typeof event === "string" &&
    DISPUTE_EVENTS.has(event) &&
    Number.isSafeInteger(disputeId) &&
    (disputeId as number) > 0;
  if (
    typeof event !== "string" ||
    (!isDispute && typeof reference !== "string")
  ) {
    return { status: 200, body: { ok: true, result: "ignored" } };
  }

  try {
    if (isDispute) {
      const result = await deps.confirmHypeDispute(disputeId as number, event);
      if (result === "pending")
        return { status: 503, body: { ok: false, result } };
      return { status: 200, body: { ok: true, result } };
    }
    if (typeof reference !== "string") {
      return { status: 200, body: { ok: true, result: "ignored" } };
    }
    // Checked before card payments, though the card pattern can't match it.
    if (event === "charge.success" && HYPE_REFERENCE.test(reference)) {
      const result = await deps.confirmHype(reference);
      if (result === "pending")
        return { status: 503, body: { ok: false, result } };
      return { status: 200, body: { ok: true, result } };
    }
    if (event === "charge.success" && CARD_REFERENCE.test(reference)) {
      const result = await deps.confirmCardPayment(reference);
      // Paystack said success but its verify endpoint doesn't agree yet.
      if (result === "pending")
        return { status: 503, body: { ok: false, result } };
      return { status: 200, body: { ok: true, result } };
    }
    if (event === "charge.success" && BATCH_REFERENCE.test(reference)) {
      const result = await deps.confirmBatchPayment(reference);
      if (result === "pending")
        return { status: 503, body: { ok: false, result } };
      return { status: 200, body: { ok: true, result } };
    }
    if (TRANSFER_EVENTS.has(event) && PAYOUT_REFERENCE.test(reference)) {
      // Pending is acknowledged: the stuck-payout poller asks again later.
      const result = await deps.confirmTransfer(reference);
      return { status: 200, body: { ok: true, result } };
    }
    return { status: 200, body: { ok: true, result: "ignored" } };
  } catch (error) {
    if (
      error instanceof PaystackError &&
      (error.status === 400 || error.status === 404)
    ) {
      // Paystack doesn't know the reference (e.g. a test-mode reference sent
      // to live keys); retrying would get the same answer. Anything else (a
      // rate limit, a key problem, an outage) is retried: nothing else polls
      // card payments, so an acknowledged miss would never be recorded.
      console.error(
        "paystack webhook: verify refused",
        event,
        isDispute ? `dispute ${String(disputeId)}` : reference,
        error.status,
      );
      return { status: 200, body: { ok: true, result: "not_verified" } };
    }
    console.error(
      "paystack webhook failed",
      event,
      isDispute ? `dispute ${String(disputeId)}` : reference,
      error instanceof PaystackError ? `paystack ${error.status}` : "error",
    );
    return { status: 500, body: { ok: false } };
  }
}
