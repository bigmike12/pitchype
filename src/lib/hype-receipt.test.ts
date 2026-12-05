import assert from "node:assert/strict";
import { test } from "node:test";

import { hypeReceipt } from "./hype-receipt.ts";
import { SITE_URL } from "./site.ts";

const HYPE = {
  creatorName: "Ada Test",
  handle: "ada-test",
  supporterName: "Bola",
  amountKobo: 100_000,
  chargeKobo: 1_700,
  totalKobo: 101_700,
  reference: "pit_hy_0123456789abcdef0123456789abcdef",
  paidAt: "2026-12-02T09:00:00.000Z",
};

test("the receipt names the creator and shows the Hype, the charge and the total", () => {
  const { subject, text, html } = hypeReceipt(HYPE, "https://pitchype.me");
  assert.equal(subject, "Your ₦1,000 Hype to Ada Test");
  for (const part of ["Ada Test", "₦1,000", "₦17", "₦1,017", HYPE.reference]) {
    assert.ok(text.includes(part), part);
    assert.ok(html.includes(part), part);
  }
  assert.ok(text.includes("https://pitchype.me/ada-test"));
  assert.ok(text.includes("Hi Bola,"));
});

test("the receipt says Hypes can't be refunded", () => {
  assert.match(
    hypeReceipt(HYPE, "https://pitchype.me").text,
    /can’t be refunded/,
  );
});

test("an anonymous fan is greeted plainly", () => {
  const { text } = hypeReceipt(
    { ...HYPE, supporterName: null },
    "https://pitchype.me",
  );
  assert.ok(text.includes("Hi there,"));
});

test("the receipt's picture comes from the main site, not the Hub domain", () => {
  const { html } = hypeReceipt(HYPE, "https://pitchype.me");
  assert.ok(html.includes(`src="${SITE_URL}/email/header.jpg"`));
  assert.ok(!html.includes('src="https://pitchype.me/'));
});

test("a fan has no account, so there are no account settings to point to", () => {
  const { text, html } = hypeReceipt(HYPE, "https://pitchype.me");
  assert.ok(!text.includes("account settings"));
  assert.ok(!html.includes("account settings"));
});

test("no email address appears in the body apart from ours", () => {
  const { text } = hypeReceipt(HYPE, "https://pitchype.me");
  const addresses = text.match(/[^\s@]+@[^\s@]+\.[^\s@]+/g) ?? [];
  assert.ok(
    addresses.every(
      (address) => address.startsWith("hello@") || address.includes("pitchype"),
    ),
    addresses.join(", "),
  );
});
