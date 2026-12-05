import assert from "node:assert/strict";
import { test } from "node:test";

import type { EmailMessage } from "./resend.ts";
import { sendHypeReceipt } from "./send-hype-receipt.ts";

const REF = "pit_hy_0123456789abcdef0123456789abcdef";
const CLAIMED = {
  email: "fan@example.com",
  creatorName: "Ada Test",
  handle: "ada-test",
  supporterName: "Bola",
  amountKobo: 100_000,
  chargeKobo: 1_700,
  totalKobo: 101_700,
  reference: REF,
  paidAt: "2026-12-02T09:00:00.000Z",
};

function deps(
  claimed: typeof CLAIMED | null,
  send?: (m: EmailMessage) => Promise<void>,
) {
  const sent: EmailMessage[] = [];
  const logged: string[] = [];
  return {
    sent,
    logged,
    d: {
      claim: async () => claimed,
      send: send ?? (async (message: EmailMessage) => void sent.push(message)),
      log: (line: string) => void logged.push(line),
    },
  };
}

test("a claimed Hype sends one receipt to the fan, keyed on the reference", async () => {
  const { sent, d } = await deps(CLAIMED);
  await sendHypeReceipt(REF, d);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "fan@example.com");
  assert.equal(sent[0].idempotencyKey, `hype-receipt:${REF}`);
  assert.equal(sent[0].subject, "Your ₦1,000 Hype to Ada Test");
});

test("nothing is sent once the receipt was claimed before", async () => {
  const { sent, d } = deps(null);
  await sendHypeReceipt(REF, d);
  assert.equal(sent.length, 0);
});

test("a failed send is logged without the fan's address and never throws", async () => {
  const { logged, d } = deps(CLAIMED, async () => {
    throw new Error("Resend 500 for fan@example.com");
  });
  await sendHypeReceipt(REF, d);
  assert.equal(logged.length, 1);
  assert.ok(logged[0].includes(REF));
  assert.ok(!logged[0].includes("fan@example.com"));
});
