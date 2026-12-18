import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";

import { MoneyStateError } from "./db/money-errors.ts";
import {
  confirmBatchPayment,
  confirmCardPayment,
  confirmHype,
  confirmHypeDispute,
  confirmTransfer,
  handlePaystackWebhook,
  stuckPayoutCutoff,
  type BatchDeps,
  type CardDeps,
  type HypeDeps,
  type HypeDisputeDeps,
  type TransferDeps,
  type WebhookDeps,
} from "./payments.ts";
import { PaystackError } from "./paystack.ts";

const REF = "pit_0123456789abcdef0123456789abcdef";
const PO_REF = "pit_po_0123456789abcdef0123456789abcdef";
const HY_REF = "pit_hy_0123456789abcdef0123456789abcdef";
const BT_REF = "pit_bt_0123456789abcdef0123456789abcdef";
const SECRET = "sk_test_payments_unit_secret";

const realSecret = process.env.PAYSTACK_SECRET_KEY;
const realConsoleError = console.error;
let logged: string[] = [];

beforeEach(() => {
  process.env.PAYSTACK_SECRET_KEY = SECRET;
  logged = [];
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };
});

afterEach(() => {
  console.error = realConsoleError;
  if (realSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
  else process.env.PAYSTACK_SECRET_KEY = realSecret;
});

// Card payments -------------------------------------------------------------------------------

type Verified = Awaited<ReturnType<CardDeps["verifyTransaction"]>>;
type Recorded = Parameters<CardDeps["recordCardPayment"]>[0];

type Alert = { kind: string; reference: string; detail: string };

function cardDeps(
  verified: Verified | (() => Promise<Verified>),
  recordResult:
    Awaited<ReturnType<CardDeps["recordCardPayment"]>> | Error = "funded",
  alertFails = false,
) {
  const records: Recorded[] = [];
  const verifies: string[] = [];
  const alerts: Alert[] = [];
  const deps: CardDeps = {
    raiseAdminAlert: async (kind, reference, detail) => {
      if (alertFails) throw new Error("database down");
      alerts.push({ kind, reference, detail });
    },
    verifyTransaction: async (reference) => {
      verifies.push(reference);
      return typeof verified === "function" ? verified() : verified;
    },
    recordCardPayment: async (input) => {
      records.push(input);
      if (recordResult instanceof Error) throw recordResult;
      return recordResult;
    },
  };
  return { deps, records, verifies, alerts };
}

function success(overrides: Partial<Verified> = {}): Verified {
  return {
    status: "success",
    amountKobo: 5_250_000,
    feesKobo: 88_750,
    currency: "NGN",
    raw: {
      id: 4099260516,
      reference: REF,
      amount: 5_250_000,
      fees: 88_750,
      currency: "NGN",
      status: "success",
      channel: "card",
      paid_at: "2026-11-13T10:00:00.000Z",
      customer: { email: "owner@example.com", phone: "08012345678" },
      authorization: {
        authorization_code: "AUTH_secret",
        last4: "4081",
        bin: "408408",
      },
      metadata: { note: "anything" },
      log: { history: [] },
    },
    ...overrides,
  };
}

test("a verified card payment is recorded once with Paystack's amount and fee", async () => {
  const { deps, records, verifies } = cardDeps(success());
  const result = await confirmCardPayment(REF, deps);

  assert.equal(result, "funded");
  assert.deepEqual(verifies, [REF]);
  assert.equal(records.length, 1);
  const [record] = records;
  assert.equal(record.reference, REF);
  assert.equal(record.paidKobo, 5_250_000);
  assert.equal(record.paystackFeeKobo, 88_750);
  assert.equal(record.eventKey, `charge.success:${REF}`);
  assert.deepEqual(Object.keys(record.payload as object).sort(), [
    "amount",
    "channel",
    "currency",
    "fees",
    "id",
    "paid_at",
    "reference",
    "status",
  ]);
  const stored = JSON.stringify(record.payload);
  for (const secret of [
    "owner@example.com",
    "08012345678",
    "AUTH_secret",
    "408408",
    "customer",
    "authorization",
  ]) {
    assert.ok(!stored.includes(secret), secret);
  }
});

test("payload values that are not plain values are dropped, never stored", async () => {
  const verified = success();
  (verified.raw as Record<string, unknown>).channel = {
    nested: "card details",
  };
  const { deps, records } = cardDeps(verified);
  await confirmCardPayment(REF, deps);
  assert.equal((records[0].payload as Record<string, unknown>).channel, null);
});

test("a payment Paystack still holds is pending and nothing is recorded", async () => {
  const { deps, records } = cardDeps(
    success({ status: "pending", feesKobo: 0 }),
  );
  assert.equal(await confirmCardPayment(REF, deps), "pending");
  assert.equal(records.length, 0);
});

test("failed and abandoned payments write nothing", async () => {
  for (const status of ["failed", "abandoned"] as const) {
    const { deps, records } = cardDeps(success({ status }));
    assert.equal(await confirmCardPayment(REF, deps), "failed");
    assert.equal(records.length, 0);
  }
});

test("a payment in another currency is a mismatch without touching the database", async () => {
  const { deps, records, alerts } = cardDeps(success({ currency: "USD" }));
  assert.equal(await confirmCardPayment(REF, deps), "mismatch");
  assert.equal(records.length, 0);
  // Logged for a person to follow up: the event and the reference, no amounts.
  assert.deepEqual(logged, ["card payment currency mismatch " + REF]);
  // And an alert for the admins, in our own words: the currency, no amounts.
  assert.deepEqual(alerts, [
    {
      kind: "payment_currency_mismatch",
      reference: REF,
      detail:
        "Paid in USD. Pitchype takes naira only, so nothing was recorded.",
    },
  ]);
});

test("a failing alert write never changes the answer, and is logged", async () => {
  const mismatch = cardDeps(success({ currency: "USD" }), "funded", true);
  assert.equal(await confirmCardPayment(REF, mismatch.deps), "mismatch");
  const review = cardDeps(
    success(),
    new MoneyStateError("payment_total_wrong"),
    true,
  );
  assert.equal(await confirmCardPayment(REF, review.deps), "needs_review");
  assert.ok(
    logged.includes("admin alert not saved payment_currency_mismatch " + REF),
  );
  assert.ok(
    logged.includes("admin alert not saved payment_needs_review " + REF),
  );
});

test("funded, stranded and duplicate payments raise no alert", async () => {
  for (const answer of ["funded", "stranded", "duplicate"] as const) {
    const { deps, alerts } = cardDeps(success(), answer);
    await confirmCardPayment(REF, deps);
    assert.deepEqual(alerts, []);
  }
});

test("Paystack's collected amount, not ours, is what gets recorded", async () => {
  // Paystack added its charge on top (a dashboard setting): the database
  // applies what was collected, so it must be handed the verified amount.
  const { deps, records } = cardDeps(success({ amountKobo: 5_350_000 }));
  assert.equal(await confirmCardPayment(REF, deps), "funded");
  assert.equal(records[0]?.paidKobo, 5_350_000);
  assert.deepEqual(logged, []);
});

test("the database's own answers pass through", async () => {
  for (const answer of ["funded", "stranded", "duplicate"] as const) {
    const { deps } = cardDeps(success(), answer);
    assert.equal(await confirmCardPayment(REF, deps), answer);
  }
});

test("a reference we never issued is unknown", async () => {
  const { deps } = cardDeps(success(), "unknown_reference");
  assert.equal(await confirmCardPayment(REF, deps), "unknown");
});

test("an impossible money state is left for review with one safe log line", async () => {
  const { deps, alerts } = cardDeps(
    success(),
    new MoneyStateError("payment_total_wrong"),
  );
  assert.equal(await confirmCardPayment(REF, deps), "needs_review");
  assert.deepEqual(alerts, [
    {
      kind: "payment_needs_review",
      reference: REF,
      detail:
        "Paystack confirmed the payment, but it couldn’t be applied (payment_total_wrong). Nothing was recorded.",
    },
  ]);
  assert.equal(logged.length, 1);
  assert.ok(logged[0].includes(REF));
  assert.ok(logged[0].includes("payment_total_wrong"));
  assert.ok(!logged[0].includes(SECRET));
  assert.ok(!logged[0].includes("5250000"));
  assert.ok(!logged[0].includes("owner@example.com"));
});

test("other errors propagate", async () => {
  const paystackDown = cardDeps(async () => {
    throw new PaystackError("Could not reach Paystack", 0);
  });
  await assert.rejects(
    confirmCardPayment(REF, paystackDown.deps),
    PaystackError,
  );
  assert.equal(paystackDown.records.length, 0);

  const dbDown = cardDeps(success(), new Error("record failed (08006)"));
  await assert.rejects(confirmCardPayment(REF, dbDown.deps), /record failed/);
});

// Transfers -----------------------------------------------------------------------------------

type Finished = Parameters<TransferDeps["finishPayout"]>[0];
type TransferVerified = Awaited<ReturnType<TransferDeps["verifyTransfer"]>>;

const NOW = new Date("2026-11-13T12:00:00.000Z");
const minutesAgo = (minutes: number) =>
  new Date(NOW.getTime() - minutes * 60_000).toISOString();

function transferDeps(
  verified: TransferVerified,
  options: {
    payout?: { id: string; status: string; approvedAt: string | null } | null;
    finishResult?: Awaited<ReturnType<TransferDeps["finishPayout"]>>;
  } = {},
) {
  const finishes: Finished[] = [];
  const verifies: string[] = [];
  const payout =
    options.payout === undefined
      ? { id: "payout-1", status: "processing", approvedAt: minutesAgo(1) }
      : options.payout;
  const deps: TransferDeps = {
    getPayoutByReference: async () => payout,
    verifyTransfer: async (reference) => {
      verifies.push(reference);
      return verified;
    },
    finishPayout: async (input) => {
      finishes.push(input);
      return options.finishResult ?? input.outcome;
    },
    now: () => NOW,
  };
  return { deps, finishes, verifies };
}

const transferRaw = {
  id: 37272792,
  reference: PO_REF,
  status: "success",
  amount: 4_742_500,
  transfer_code: "TRF_abc",
  transferred_at: "2026-11-13T11:59:00.000Z",
  recipient: {
    details: { account_number: "9876543210", bank_name: "Test Bank" },
  },
};

test("a successful transfer marks the payout paid with a trimmed payload", async () => {
  const { deps, finishes } = transferDeps({
    status: "success",
    raw: transferRaw,
  });
  assert.equal(await confirmTransfer(PO_REF, deps), "paid");
  assert.equal(finishes.length, 1);
  assert.equal(finishes[0].outcome, "paid");
  assert.equal(finishes[0].eventKey, `transfer.success:${PO_REF}`);
  assert.equal(finishes[0].reference, PO_REF);
  assert.deepEqual(Object.keys(finishes[0].payload as object).sort(), [
    "amount",
    "id",
    "reference",
    "status",
    "transfer_code",
    "transferred_at",
  ]);
  assert.ok(!JSON.stringify(finishes[0].payload).includes("9876543210"));
});

test("failed and reversed count only because Paystack reports them", async () => {
  for (const status of ["failed", "reversed"] as const) {
    const { deps, finishes } = transferDeps({
      status,
      raw: { ...transferRaw, status },
    });
    assert.equal(await confirmTransfer(PO_REF, deps), "failed");
    assert.equal(finishes.length, 1);
    assert.equal(finishes[0].outcome, "failed");
    assert.equal(finishes[0].eventKey, `transfer.${status}:${PO_REF}`);
  }
});

test("a pending transfer writes nothing", async () => {
  const { deps, finishes } = transferDeps({
    status: "pending",
    raw: transferRaw,
  });
  assert.equal(await confirmTransfer(PO_REF, deps), "pending");
  assert.equal(finishes.length, 0);
});

test("a transfer Paystack can't find fails only after 15 minutes in processing", async () => {
  const early = transferDeps(
    { status: "not_found", raw: null },
    { payout: { id: "p", status: "processing", approvedAt: minutesAgo(5) } },
  );
  // Told apart from "pending": Paystack has nothing, it isn't still working on it.
  assert.equal(await confirmTransfer(PO_REF, early.deps), "not_sent_yet");
  assert.equal(early.finishes.length, 0);

  const late = transferDeps(
    { status: "not_found", raw: null },
    { payout: { id: "p", status: "processing", approvedAt: minutesAgo(20) } },
  );
  assert.equal(await confirmTransfer(PO_REF, late.deps), "failed");
  assert.equal(late.finishes.length, 1);
  assert.equal(late.finishes[0].outcome, "failed");
  assert.equal(late.finishes[0].eventKey, `transfer.not_found:${PO_REF}`);
});

test("an ignored transfer result is logged and returned", async () => {
  const { deps } = transferDeps(
    { status: "failed", raw: transferRaw },
    { finishResult: "ignored" },
  );
  assert.equal(await confirmTransfer(PO_REF, deps), "ignored");
  assert.equal(logged.length, 1);
  assert.ok(logged[0].includes("payout event ignored"));
  assert.ok(logged[0].includes(PO_REF));
});

test("a reference with no payout is unknown and Paystack isn't asked", async () => {
  const { deps, verifies, finishes } = transferDeps(
    { status: "success", raw: transferRaw },
    { payout: null },
  );
  assert.equal(await confirmTransfer(PO_REF, deps), "unknown");
  assert.equal(verifies.length, 0);
  assert.equal(finishes.length, 0);
});

test("transfer and card event keys never collide", async () => {
  const card = cardDeps(success());
  await confirmCardPayment(REF, card.deps);
  const transfer = transferDeps({ status: "success", raw: transferRaw });
  await confirmTransfer(PO_REF, transfer.deps);
  assert.ok(card.records[0].eventKey.startsWith("charge.success:"));
  assert.ok(transfer.finishes[0].eventKey.startsWith("transfer.success:"));
});

test("stuckPayoutCutoff is exactly 15 minutes earlier", () => {
  assert.equal(
    stuckPayoutCutoff(NOW).toISOString(),
    "2026-11-13T11:45:00.000Z",
  );
});

// Webhook -------------------------------------------------------------------------------------

const sign = (body: string) =>
  createHmac("sha512", SECRET).update(body).digest("hex");

function webhookDeps(
  card: () => Promise<
    Awaited<ReturnType<WebhookDeps["confirmCardPayment"]>>
  > = async () => "funded",
  transfer: () => Promise<
    Awaited<ReturnType<WebhookDeps["confirmTransfer"]>>
  > = async () => "paid",
  hype: () => Promise<
    Awaited<ReturnType<WebhookDeps["confirmHype"]>>
  > = async () => "held",
  dispute: () => Promise<
    Awaited<ReturnType<WebhookDeps["confirmHypeDispute"]>>
  > = async () => "disputed",
) {
  const cardCalls: string[] = [];
  const batchCalls: string[] = [];
  const transferCalls: string[] = [];
  const hypeCalls: string[] = [];
  const disputeCalls: string[] = [];
  const deps: WebhookDeps = {
    confirmCardPayment: async (reference) => {
      cardCalls.push(reference);
      return card();
    },
    confirmBatchPayment: async (reference) => {
      batchCalls.push(reference);
      return "funded";
    },
    confirmTransfer: async (reference) => {
      transferCalls.push(reference);
      return transfer();
    },
    confirmHype: async (reference) => {
      hypeCalls.push(reference);
      return hype();
    },
    confirmHypeDispute: async (id, name) => {
      disputeCalls.push(`${name}:${id}`);
      return dispute();
    },
  };
  return {
    deps,
    cardCalls,
    batchCalls,
    transferCalls,
    hypeCalls,
    disputeCalls,
  };
}

const event = (name: string, reference: unknown) =>
  JSON.stringify({
    event: name,
    data: { reference, amount: 1, status: "success" },
  });

test("a bad or missing signature is refused before the body is read", async () => {
  const notJson = "{this is not json";
  for (const signature of [null, "", "deadbeef", sign("something else")]) {
    const { deps, cardCalls, transferCalls } = webhookDeps();
    const response = await handlePaystackWebhook(notJson, signature, deps);
    assert.equal(response.status, 401);
    assert.equal(response.body.ok, false);
    assert.equal(cardCalls.length + transferCalls.length, 0);
  }
  const good = event("charge.success", REF);
  const { deps, cardCalls } = webhookDeps();
  const wrong = await handlePaystackWebhook(good, sign(good + " "), deps);
  assert.equal(wrong.status, 401);
  assert.equal(cardCalls.length, 0);
});

test("a signed body that isn't JSON is a 400", async () => {
  const body = "{this is not json";
  const { deps } = webhookDeps();
  const response = await handlePaystackWebhook(body, sign(body), deps);
  assert.equal(response.status, 400);
});

test("charge.success with our reference confirms that payment once", async () => {
  const body = event("charge.success", REF);
  const { deps, cardCalls, transferCalls } = webhookDeps();
  const response = await handlePaystackWebhook(body, sign(body), deps);
  assert.deepEqual(response, {
    status: 200,
    body: { ok: true, result: "funded" },
  });
  assert.deepEqual(cardCalls, [REF]);
  assert.equal(transferCalls.length, 0);
});

test("references and events that aren't ours are ignored", async () => {
  for (const body of [
    event("charge.success", "T123456789"),
    event("charge.success", PO_REF),
    event("charge.success", 42),
    event("charge.success", "pit_not-ours"),
    event("transfer.success", REF),
    event("subscription.create", REF),
    JSON.stringify({ event: "charge.success" }),
    JSON.stringify([1, 2]),
  ]) {
    const { deps, cardCalls, transferCalls } = webhookDeps();
    const response = await handlePaystackWebhook(body, sign(body), deps);
    assert.deepEqual(
      response,
      { status: 200, body: { ok: true, result: "ignored" } },
      body,
    );
    assert.equal(cardCalls.length + transferCalls.length, 0, body);
  }
});

test("transfer events with a payout reference confirm the transfer", async () => {
  for (const name of [
    "transfer.success",
    "transfer.failed",
    "transfer.reversed",
  ]) {
    const body = event(name, PO_REF);
    const { deps, cardCalls, transferCalls } = webhookDeps();
    const response = await handlePaystackWebhook(body, sign(body), deps);
    assert.equal(response.status, 200);
    assert.deepEqual(transferCalls, [PO_REF]);
    assert.equal(cardCalls.length, 0);
  }
});

test("a charge Paystack still calls pending asks for a retry", async () => {
  const body = event("charge.success", REF);
  const { deps } = webhookDeps(async () => "pending");
  const response = await handlePaystackWebhook(body, sign(body), deps);
  assert.equal(response.status, 503);
});

test("a pending transfer is acknowledged: the poller covers it", async () => {
  const body = event("transfer.success", PO_REF);
  const { deps } = webhookDeps(undefined, async () => "pending");
  const response = await handlePaystackWebhook(body, sign(body), deps);
  assert.equal(response.status, 200);
});

test("outcomes that need a person still answer 200", async () => {
  for (const outcome of [
    "needs_review",
    "unknown",
    "mismatch",
    "stranded",
    "duplicate",
    "failed",
  ] as const) {
    const body = event("charge.success", REF);
    const { deps } = webhookDeps(async () => outcome);
    const response = await handlePaystackWebhook(body, sign(body), deps);
    assert.deepEqual(response, {
      status: 200,
      body: { ok: true, result: outcome },
    });
  }
});

test("Paystack outages and unexpected errors return 500 so Paystack retries", async () => {
  for (const error of [
    new PaystackError("Could not reach Paystack", 0),
    new PaystackError("Bad gateway", 502),
    new Error("database down"),
  ]) {
    const body = event("charge.success", REF);
    const { deps } = webhookDeps(async () => {
      throw error;
    });
    const response = await handlePaystackWebhook(body, sign(body), deps);
    assert.equal(response.status, 500);
    assert.equal(response.body.ok, false);
    assert.ok(!logged.join("\n").includes(SECRET));
  }
});

test("a Paystack 4xx is logged once and acknowledged", async () => {
  const body = event("transfer.failed", PO_REF);
  const { deps } = webhookDeps(undefined, async () => {
    throw new PaystackError("Transfer not found", 404);
  });
  const response = await handlePaystackWebhook(body, sign(body), deps);
  assert.equal(response.status, 200);
  assert.equal(logged.length, 1);
  assert.ok(!logged[0].includes(body));
});

test("the same event twice calls through both times (idempotency lives in the database)", async () => {
  const body = event("charge.success", REF);
  let calls = 0;
  const { deps, cardCalls } = webhookDeps(async () =>
    ++calls === 1 ? "funded" : "duplicate",
  );
  const first = await handlePaystackWebhook(body, sign(body), deps);
  const second = await handlePaystackWebhook(body, sign(body), deps);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(second.body.result, "duplicate");
  assert.equal(cardCalls.length, 2);
});

test("Paystack rate limits and key errors are retried; only an unknown reference is acknowledged", async () => {
  const cases: [number, number][] = [
    [429, 500],
    [401, 500],
    [403, 500],
    [400, 200],
    [404, 200],
  ];
  for (const [paystackStatus, expected] of cases) {
    const fail = async (): Promise<never> => {
      throw new PaystackError("Paystack said no", paystackStatus);
    };
    const charge = event("charge.success", REF);
    const card = webhookDeps(fail);
    const cardResponse = await handlePaystackWebhook(
      charge,
      sign(charge),
      card.deps,
    );
    assert.equal(cardResponse.status, expected, `charge ${paystackStatus}`);

    const transfer = event("transfer.reversed", PO_REF);
    const payout = webhookDeps(undefined, fail);
    const payoutResponse = await handlePaystackWebhook(
      transfer,
      sign(transfer),
      payout.deps,
    );
    assert.equal(payoutResponse.status, expected, `transfer ${paystackStatus}`);
  }
});

test("a not_found from Paystack never fails a payout that isn't processing", async () => {
  for (const status of ["requested", "paid", "failed", "rejected"]) {
    const { deps, finishes } = transferDeps(
      { status: "not_found", raw: null },
      { payout: { id: "p", status, approvedAt: minutesAgo(60) } },
    );
    assert.equal(await confirmTransfer(PO_REF, deps), "pending", status);
    assert.equal(finishes.length, 0, status);
  }
});

// Hypes (Creator Hub design §6.4) ------------------------------------------------------------

type RecordedHype = Parameters<HypeDeps["recordHypePayment"]>[0];

function hypeDeps(
  verified: Verified | (() => Promise<Verified>),
  recordResult: Awaited<ReturnType<HypeDeps["recordHypePayment"]>> = "held",
) {
  const records: RecordedHype[] = [];
  const alerts: Alert[] = [];
  const deps: HypeDeps = {
    raiseAdminAlert: async (kind, reference, detail) => {
      alerts.push({ kind, reference, detail });
    },
    verifyTransaction: async () =>
      typeof verified === "function" ? verified() : verified,
    recordHypePayment: async (input) => {
      records.push(input);
      return recordResult;
    },
  };
  return { deps, records, alerts };
}

const hypePaid = (overrides: Partial<Verified> = {}) =>
  success({
    amountKobo: 101_700,
    feesKobo: 1_524,
    raw: {
      reference: HY_REF,
      amount: 101_700,
      fees: 1_524,
      currency: "NGN",
      status: "success",
      paid_at: "2026-12-02T09:00:00.000Z",
      customer: { email: "fan@example.com" },
    },
    ...overrides,
  });

test("a verified Hype is recorded with Paystack's amount, currency, fee and time", async () => {
  const { deps, records } = hypeDeps(hypePaid());
  assert.equal(await confirmHype(HY_REF, deps), "held");
  assert.equal(records.length, 1);
  assert.deepEqual(
    { ...records[0], payload: undefined },
    {
      reference: HY_REF,
      eventKey: `charge.success:${HY_REF}`,
      paidKobo: 101_700,
      currency: "NGN",
      paystackFeeKobo: 1_524,
      paidAt: "2026-12-02T09:00:00.000Z",
      payload: undefined,
    },
  );
  assert.ok(!JSON.stringify(records[0].payload).includes("fan@example.com"));
});

test("a Hype in another currency still goes to the database, which holds it for review", async () => {
  const { deps, records, alerts } = hypeDeps(
    hypePaid({ currency: "USD" }),
    "needs_review",
  );
  assert.equal(await confirmHype(HY_REF, deps), "needs_review");
  assert.equal(records[0].currency, "USD");
  assert.deepEqual(
    alerts.map((a) => [a.kind, a.reference]),
    [["hype_needs_review", HY_REF]],
  );
});

test("a Hype that is held, or a repeat, raises no alert", async () => {
  for (const answer of ["held", "duplicate"] as const) {
    const { deps, alerts } = hypeDeps(hypePaid(), answer);
    await confirmHype(HY_REF, deps);
    assert.deepEqual(alerts, []);
  }
});

test("a pending, failed or abandoned Hype writes nothing", async () => {
  for (const status of ["pending", "failed", "abandoned"] as const) {
    const { deps, records } = hypeDeps(hypePaid({ status }));
    assert.equal(
      await confirmHype(HY_REF, deps),
      status === "pending" ? "pending" : "failed",
    );
    assert.equal(records.length, 0);
  }
});

test("charge.success with a Hype reference confirms the Hype, not a card payment", async () => {
  const body = event("charge.success", HY_REF);
  const { deps, cardCalls, hypeCalls } = webhookDeps();
  assert.deepEqual(await handlePaystackWebhook(body, sign(body), deps), {
    status: 200,
    body: { ok: true, result: "held" },
  });
  assert.deepEqual(hypeCalls, [HY_REF]);
  assert.equal(cardCalls.length, 0);
});

test("a Hype Paystack still calls pending asks for a retry", async () => {
  const body = event("charge.success", HY_REF);
  const { deps } = webhookDeps(undefined, undefined, async () => "pending");
  assert.equal(
    (await handlePaystackWebhook(body, sign(body), deps)).status,
    503,
  );
});

test("a Hype Paystack doesn't know is acknowledged; other errors are retried", async () => {
  const body = event("charge.success", HY_REF);
  const unknown = webhookDeps(undefined, undefined, async () => {
    throw new PaystackError("Not found", 404);
  });
  assert.deepEqual(
    await handlePaystackWebhook(body, sign(body), unknown.deps),
    {
      status: 200,
      body: { ok: true, result: "not_verified" },
    },
  );
  const down = webhookDeps(undefined, undefined, async () => {
    throw new Error("database down");
  });
  assert.equal(
    (await handlePaystackWebhook(body, sign(body), down.deps)).status,
    500,
  );
});

test("a Hype reference of the wrong length is ignored", async () => {
  for (const reference of [
    "pit_hy_abc",
    `${HY_REF}0`,
    "pit_hy_0123456789ABCDEF0123456789abcdef",
  ]) {
    const body = event("charge.success", reference);
    const { deps, cardCalls, hypeCalls } = webhookDeps();
    assert.deepEqual(await handlePaystackWebhook(body, sign(body), deps), {
      status: 200,
      body: { ok: true, result: "ignored" },
    });
    assert.equal(cardCalls.length + hypeCalls.length, 0, reference);
  }
});

// Hype chargebacks ---------------------------------------------------------------------------

function disputeDeps(
  dispute: Partial<Awaited<ReturnType<HypeDisputeDeps["fetchDispute"]>>> = {},
) {
  const calls: string[] = [];
  const deps: HypeDisputeDeps = {
    fetchDispute: async (id) => ({
      id,
      status: "resolved",
      resolution: "merchant-accepted",
      refundAmountKobo: 101_700,
      currency: "NGN",
      reference: HY_REF,
      ...dispute,
    }),
    markHypeDisputed: async (reference, key) => {
      calls.push(`mark ${reference} ${key}`);
      return "disputed";
    },
    clearHypeDispute: async (reference, key) => {
      calls.push(`clear ${reference} ${key}`);
      return "resolved";
    },
    reverseHype: async (reference, key, refunded, fee) => {
      calls.push(`reverse ${reference} ${key} ${refunded} ${fee}`);
      return "reversed";
    },
  };
  return { deps, calls };
}

test("a new dispute (or a reminder) on a Hype marks it disputed", async () => {
  for (const name of ["charge.dispute.create", "charge.dispute.remind"]) {
    const { deps, calls } = disputeDeps({
      status: "awaiting-merchant-feedback",
      resolution: null,
    });
    assert.equal(await confirmHypeDispute(31, name, deps), "disputed");
    assert.deepEqual(calls, [`mark ${HY_REF} dispute:31:open`]);
  }
});

test("a resolved dispute we lost reverses the Hype for what Paystack refunded", async () => {
  for (const resolution of ["merchant-accepted", "auto-accepted"]) {
    const { deps, calls } = disputeDeps({
      resolution,
      refundAmountKobo: 101_700,
    });
    assert.equal(
      await confirmHypeDispute(32, "charge.dispute.resolve", deps),
      "reversed",
    );
    assert.deepEqual(calls, [`reverse ${HY_REF} dispute:32:resolve 101700 0`]);
  }
});

test("a dispute declined in our favour, or with nothing refunded, clears the mark", async () => {
  for (const dispute of [
    { resolution: "declined" },
    { resolution: "merchant-accepted", refundAmountKobo: 0 },
  ]) {
    const { deps, calls } = disputeDeps(dispute);
    assert.equal(
      await confirmHypeDispute(33, "charge.dispute.resolve", deps),
      "resolved",
    );
    assert.deepEqual(calls, [`clear ${HY_REF} dispute:33:resolve`]);
  }
});

test("a late create or reminder for a dispute Paystack already resolved settles it, never re-marks it", async () => {
  // The create delivery failed and was retried after the resolve: marking
  // the Hype disputed now would hold it for ever.
  for (const name of ["charge.dispute.create", "charge.dispute.remind"]) {
    const won = disputeDeps({ resolution: "declined" });
    assert.equal(await confirmHypeDispute(37, name, won.deps), "resolved");
    assert.deepEqual(won.calls, [`clear ${HY_REF} dispute:37:resolve`]);

    const lost = disputeDeps({ refundAmountKobo: 101_700 });
    assert.equal(await confirmHypeDispute(38, name, lost.deps), "reversed");
    assert.deepEqual(lost.calls, [
      `reverse ${HY_REF} dispute:38:resolve 101700 0`,
    ]);
  }
});

test("a resolve event Paystack's dispute doesn't show as resolved yet is pending", async () => {
  const { deps, calls } = disputeDeps({
    status: "awaiting-bank-feedback",
    resolution: null,
  });
  assert.equal(
    await confirmHypeDispute(34, "charge.dispute.resolve", deps),
    "pending",
  );
  assert.deepEqual(calls, []);
});

test("a lost dispute without a whole refund amount is pending, never guessed", async () => {
  const { deps, calls } = disputeDeps({ refundAmountKobo: null });
  assert.equal(
    await confirmHypeDispute(35, "charge.dispute.resolve", deps),
    "pending",
  );
  assert.deepEqual(calls, []);
});

test("disputes on hires, unknown references or other currencies are left alone", async () => {
  for (const dispute of [
    { reference: REF },
    { reference: null },
    { currency: "USD" },
  ]) {
    const { deps, calls } = disputeDeps(dispute);
    assert.equal(
      await confirmHypeDispute(36, "charge.dispute.resolve", deps),
      "ignored",
    );
    assert.deepEqual(calls, []);
  }
});

test("the webhook sends dispute events on by the dispute's id, whatever else the body says", async () => {
  const { deps, disputeCalls, hypeCalls, cardCalls } = webhookDeps();
  const body = JSON.stringify({
    event: "charge.dispute.create",
    data: { id: 358949, transaction: { reference: REF } },
  });
  const response = await handlePaystackWebhook(body, sign(body), deps);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { ok: true, result: "disputed" });
  assert.deepEqual(disputeCalls, ["charge.dispute.create:358949"]);
  assert.deepEqual(hypeCalls, []);
  assert.deepEqual(cardCalls, []);
});

test("a dispute event without a numeric id, or an unknown dispute event, is ignored", async () => {
  for (const payload of [
    { event: "charge.dispute.create", data: { id: "abc" } },
    { event: "charge.dispute.create", data: {} },
    { event: "charge.dispute.other", data: { id: 5 } },
  ]) {
    const { deps, disputeCalls } = webhookDeps();
    const body = JSON.stringify(payload);
    const response = await handlePaystackWebhook(body, sign(body), deps);
    assert.deepEqual(response.body, { ok: true, result: "ignored" });
    assert.deepEqual(disputeCalls, []);
  }
});

test("a pending dispute answer asks Paystack to retry; 404 is acknowledged; other errors are 500", async () => {
  const body = JSON.stringify({
    event: "charge.dispute.resolve",
    data: { id: 7 },
  });
  const pending = webhookDeps(
    undefined,
    undefined,
    undefined,
    async () => "pending",
  );
  assert.equal(
    (await handlePaystackWebhook(body, sign(body), pending.deps)).status,
    503,
  );

  const missing = webhookDeps(undefined, undefined, undefined, async () => {
    throw new PaystackError("Dispute not found", 404);
  });
  assert.deepEqual(
    (await handlePaystackWebhook(body, sign(body), missing.deps)).body,
    {
      ok: true,
      result: "not_verified",
    },
  );

  const down = webhookDeps(undefined, undefined, undefined, async () => {
    throw new PaystackError("Bad gateway", 502);
  });
  assert.equal(
    (await handlePaystackWebhook(body, sign(body), down.deps)).status,
    500,
  );
});

// Pay for all ---------------------------------------------------------------------------------

function batchDeps(
  verified: Verified,
  recordResult:
    Awaited<ReturnType<BatchDeps["recordBatchPayment"]>> | Error = "funded",
) {
  const records: Recorded[] = [];
  const alerts: Alert[] = [];
  const deps: BatchDeps = {
    raiseAdminAlert: async (kind, reference, detail) => {
      alerts.push({ kind, reference, detail });
    },
    verifyTransaction: async () => verified,
    recordBatchPayment: async (input) => {
      records.push(input);
      if (recordResult instanceof Error) throw recordResult;
      return recordResult;
    },
  };
  return { deps, records, alerts };
}

test("a verified batch payment is recorded once with Paystack's amount and fee", async () => {
  const { deps, records } = batchDeps(
    success({ amountKobo: 15_750_000, feesKobo: 100_001 }),
  );
  assert.equal(await confirmBatchPayment(BT_REF, deps), "funded");
  assert.equal(records.length, 1);
  assert.equal(records[0].reference, BT_REF);
  assert.equal(records[0].paidKobo, 15_750_000);
  assert.equal(records[0].paystackFeeKobo, 100_001);
  assert.equal(records[0].eventKey, `charge.success:${BT_REF}`);
});

test("a batch payment's pending, failed and foreign-currency answers write nothing", async () => {
  for (const [verified, expected] of [
    [success({ status: "pending" }), "pending"],
    [success({ status: "failed" }), "failed"],
    [success({ currency: "USD" }), "mismatch"],
  ] as const) {
    const { deps, records, alerts } = batchDeps(verified);
    assert.equal(await confirmBatchPayment(BT_REF, deps), expected);
    assert.equal(records.length, 0);
    assert.equal(
      alerts.length,
      expected === "mismatch" ? 1 : 0,
      "only a currency mismatch raises an alert",
    );
  }
});

test("a short batch payment is left for review and raises one alert", async () => {
  const { deps, alerts } = batchDeps(
    success(),
    new MoneyStateError("batch_underpaid"),
  );
  assert.equal(await confirmBatchPayment(BT_REF, deps), "needs_review");
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, "payment_needs_review");
  assert.equal(alerts[0].reference, BT_REF);
});

test("the batch webhook routes pit_bt_ references to the batch, not the single payment", async () => {
  const { deps, cardCalls, batchCalls } = webhookDeps();
  const body = event("charge.success", BT_REF);
  const response = await handlePaystackWebhook(body, sign(body), deps);
  assert.equal(response.status, 200);
  assert.deepEqual(batchCalls, [BT_REF]);
  assert.deepEqual(cardCalls, []);
});
