import assert from "node:assert/strict";
import { test } from "node:test";

import { describeLedgerRow } from "./ledger-words.ts";

const row = (eventType: string, account: string, amountKobo: number) =>
  describeLedgerRow({ eventType, account, amountKobo });

test("money into a wallet is stored negative and shown as coming in", () => {
  assert.deepEqual(row("hire_settled", "business_wallet", -5_000_000), {
    label: "Refund for a hire",
    direction: "in",
    walletAmountKobo: 5_000_000,
  });
  assert.deepEqual(row("hire_settled", "creator_wallet", -4_750_000), {
    label: "Payment for a job",
    direction: "in",
    walletAmountKobo: 4_750_000,
  });
});

test("money out of a wallet is stored positive and shown as going out", () => {
  assert.deepEqual(row("hire_funded", "business_wallet", 2_000_000), {
    label: "Paid for a hire",
    direction: "out",
    walletAmountKobo: 2_000_000,
  });
  assert.deepEqual(row("payout_requested", "creator_wallet", 1_500_000), {
    label: "Payout requested",
    direction: "out",
    walletAmountKobo: 1_500_000,
  });
});

test("every known event has its words", () => {
  assert.equal(
    row("payment_received", "business_wallet", -100).label,
    "Payment received",
  );
  assert.equal(
    row("payment_received", "creator_wallet", -100).label,
    "Payment received",
  );
  assert.equal(
    row("payout_rejected", "creator_wallet", -100).label,
    "Payout returned to your wallet",
  );
  assert.equal(
    row("payout_failed", "creator_wallet", -100).label,
    "Payout returned to your wallet",
  );
  // The two corrections that touch a wallet: a payout the bank returned (into
  // a creator's wallet) and a business balance paid out to its bank.
  assert.equal(
    row("correction", "creator_wallet", -100).label,
    "Payout returned by the bank",
  );
  assert.equal(
    row("correction", "business_wallet", 100).label,
    "Paid out to your bank",
  );
  // Anything else on a wallet stays a plain adjustment.
  assert.equal(row("correction", "business_wallet", -100).label, "Adjustment");
  assert.equal(row("correction", "creator_wallet", 100).label, "Adjustment");
});

test("an unknown event, or a known one on an unexpected account, is plain wallet activity", () => {
  assert.equal(
    row("something_new", "creator_wallet", -100).label,
    "Wallet activity",
  );
  assert.equal(row("hire_settled", "escrow", -100).label, "Wallet activity");
  assert.equal(
    row("payout_requested", "business_wallet", 100).label,
    "Wallet activity",
  );
});

test("the wallet amount is never negative", () => {
  for (const amount of [-5, -1, 0, 1, 5_000_000, -5_000_000]) {
    assert.ok(
      row("hire_funded", "business_wallet", amount).walletAmountKobo >= 0,
    );
    assert.ok(row("nope", "creator_wallet", amount).walletAmountKobo >= 0);
  }
});

test("a zero amount counts as out and stays zero", () => {
  assert.deepEqual(row("correction", "creator_wallet", 0), {
    label: "Adjustment",
    direction: "out",
    walletAmountKobo: 0,
  });
});

test("a card payment that used wallet money reads as money out, not received", () => {
  // record_card_payment funding a hire posts business_wallet +wallet part.
  assert.deepEqual(row("payment_received", "business_wallet", 1_000_000), {
    label: "Paid for a hire",
    direction: "out",
    walletAmountKobo: 1_000_000,
  });
  assert.equal(
    row("payment_received", "business_wallet", 0).label,
    "Paid for a hire",
  );
  // A stranded card payment lands in the wallet: money in.
  assert.deepEqual(row("payment_received", "business_wallet", -1_000_000), {
    label: "Payment received",
    direction: "in",
    walletAmountKobo: 1_000_000,
  });
});

test("a label never contradicts its sign", () => {
  // Money in labelled as out, or the reverse, becomes plain wallet activity.
  const contradictions: [string, string, number][] = [
    ["hire_settled", "business_wallet", 5_000_000],
    ["hire_settled", "creator_wallet", 4_750_000],
    ["hire_funded", "business_wallet", -2_000_000],
    ["payout_requested", "creator_wallet", -1_500_000],
    ["payout_rejected", "creator_wallet", 1_500_000],
    ["payout_failed", "creator_wallet", 1_500_000],
    ["payment_received", "creator_wallet", 100],
  ];
  for (const [eventType, account, amount] of contradictions) {
    const words = row(eventType, account, amount);
    assert.equal(
      words.label,
      "Wallet activity",
      `${eventType} ${account} ${amount}`,
    );
    assert.equal(words.walletAmountKobo, Math.abs(amount));
  }
});

test("an adjustment is true in either direction", () => {
  assert.equal(row("correction", "business_wallet", -100).direction, "in");
  assert.equal(row("correction", "business_wallet", 100).direction, "out");
});

test("a hire payment is a business wallet event only", () => {
  assert.equal(
    row("hire_funded", "creator_wallet", 100).label,
    "Wallet activity",
  );
});

test("a creator's job payment shows what was earned and the fee taken", () => {
  const line = describeLedgerRow({
    eventType: "hire_settled",
    account: "creator_wallet",
    amountKobo: -2_375_000,
    releasedKobo: 2_500_000,
  });
  assert.equal(line.walletAmountKobo, 2_375_000);
  assert.equal(line.detail, "₦25,000 earned, less our ₦1,250 fee");
});

test("no detail without a release, or when nothing was taken", () => {
  const plain = describeLedgerRow({
    eventType: "hire_settled",
    account: "creator_wallet",
    amountKobo: -2_375_000,
  });
  assert.equal("detail" in plain, false);
  const none = describeLedgerRow({
    eventType: "hire_settled",
    account: "creator_wallet",
    amountKobo: -2_500_000,
    releasedKobo: 2_500_000,
  });
  assert.equal("detail" in none, false);
  // A business's refund and a payout never get one.
  const refund = describeLedgerRow({
    eventType: "hire_settled",
    account: "business_wallet",
    amountKobo: -5_000_000,
    releasedKobo: 0,
  });
  assert.equal("detail" in refund, false);
});

test("each Hype event reads from the creator's side", () => {
  assert.equal(
    row("hype_received", "creator_wallet_held", -95_000).label,
    "Hype received, on hold",
  );
  assert.equal(
    row("hype_cleared", "creator_wallet", -95_000).label,
    "Hype now available",
  );
  assert.equal(
    row("hype_released_early", "creator_wallet", -92_150).label,
    "Released early, less our 3% fee",
  );
  assert.equal(
    row("hype_reversed", "creator_wallet", 50_000).label,
    "Hype reversed by the fan’s bank",
  );
  assert.equal(
    row("hype_reversed", "creator_wallet_held", 95_000).label,
    "Hype reversed by the fan’s bank",
  );
  assert.equal(
    row("hype_debt_paid", "creator_wallet", 20_000).label,
    "Paid towards what you owe",
  );
});

test("Hype words never contradict their sign", () => {
  const contradictions: [string, string, number][] = [
    ["hype_cleared", "creator_wallet", 95_000],
    ["hype_released_early", "creator_wallet", 92_150],
    ["hype_reversed", "creator_wallet", -50_000],
    ["hype_debt_paid", "creator_wallet", -20_000],
    ["hype_received", "creator_wallet_held", 95_000],
    ["hype_cleared", "business_wallet", -95_000],
  ];
  for (const [eventType, account, amount] of contradictions) {
    assert.equal(
      row(eventType, account, amount).label,
      "Wallet activity",
      `${eventType} ${account} ${amount}`,
    );
  }
});
