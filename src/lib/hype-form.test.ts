import assert from "node:assert/strict";
import { test } from "node:test";

import { parseHypeForm } from "./hype-form.ts";

const BASE = {
  amount: "1000",
  otherAmount: "",
  name: "Bola",
  anonymous: "",
  message: "Loved the jollof video",
  email: " Bola@Example.com ",
};

test("a preset amount, a name, a message and an email are accepted", () => {
  const parsed = parseHypeForm(BASE);
  assert.deepEqual(parsed, {
    ok: true,
    value: {
      amountKobo: 100_000,
      supporterName: "Bola",
      anonymous: false,
      message: "Loved the jollof video",
      email: "bola@example.com",
    },
  });
});

test("'Other' takes the typed amount, in whole naira", () => {
  const parsed = parseHypeForm({
    ...BASE,
    amount: "other",
    otherAmount: "2,500",
  });
  assert.ok(parsed.ok);
  assert.equal(parsed.value.amountKobo, 250_000);
});

test("amounts under ₦500, over ₦500,000 or with kobo are refused", () => {
  for (const otherAmount of ["499", "500001", "1000.50", "", "abc", "-500"]) {
    const parsed = parseHypeForm({ ...BASE, amount: "other", otherAmount });
    assert.ok(!parsed.ok, otherAmount);
    assert.match(parsed.errors.amount ?? "", /₦500 and ₦500,000/, otherAmount);
  }
});

test("the edges ₦500 and ₦500,000 are allowed", () => {
  for (const [otherAmount, kobo] of [
    ["500", 50_000],
    ["500000", 50_000_000],
  ] as const) {
    const parsed = parseHypeForm({ ...BASE, amount: "other", otherAmount });
    assert.ok(parsed.ok, otherAmount);
    assert.equal(parsed.value.amountKobo, kobo);
  }
});

test("a name is needed unless the fan Hypes anonymously, and then it's dropped", () => {
  const missing = parseHypeForm({ ...BASE, name: "  " });
  assert.ok(!missing.ok);
  assert.ok(missing.errors.name);

  const anonymous = parseHypeForm({ ...BASE, name: "Bola", anonymous: "on" });
  assert.ok(anonymous.ok);
  assert.equal(anonymous.value.supporterName, null);
  assert.equal(anonymous.value.anonymous, true);
});

test("a name over 60 characters is refused", () => {
  const parsed = parseHypeForm({ ...BASE, name: "a".repeat(61) });
  assert.ok(!parsed.ok);
  assert.ok(parsed.errors.name);
});

test("a message over 280 characters is refused; an empty one is null", () => {
  const long = parseHypeForm({ ...BASE, message: "a".repeat(281) });
  assert.ok(!long.ok);
  assert.ok(long.errors.message);

  const empty = parseHypeForm({ ...BASE, message: "   " });
  assert.ok(empty.ok);
  assert.equal(empty.value.message, null);
});

test("contact details in the name or the message are refused", () => {
  const CONTACT = "Messages can’t include phone numbers, emails or links.";
  const inMessage = parseHypeForm({
    ...BASE,
    message: "call me 0803 123 4567",
  });
  assert.ok(!inMessage.ok);
  assert.equal(inMessage.errors.message, CONTACT);

  const inName = parseHypeForm({ ...BASE, name: "wa.me/2348031234567" });
  assert.ok(!inName.ok);
  assert.equal(inName.errors.name, CONTACT);
});

test("an email without an @ and a dot is refused", () => {
  for (const email of ["", "bola", "bola@example", "@example.com"]) {
    const parsed = parseHypeForm({ ...BASE, email });
    assert.ok(!parsed.ok, email);
    assert.ok(parsed.errors.email, email);
  }
});

test("a refused form gives back what was typed, so the fan doesn't retype it", () => {
  const parsed = parseHypeForm({ ...BASE, otherAmount: "", amount: "other" });
  assert.ok(!parsed.ok);
  assert.equal(parsed.values.message, BASE.message);
  assert.equal(parsed.values.email, BASE.email);
});
