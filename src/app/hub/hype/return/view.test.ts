import assert from "node:assert/strict";
import { test } from "node:test";

import { hypeReturnView } from "./view.ts";

const REF = "pit_hy_0123456789abcdef0123456789abcdef";

test("a held or already-recorded Hype thanks the fan by the creator's name", () => {
  for (const result of ["held", "duplicate"] as const) {
    const view = hypeReturnView(result, "Ada Test", REF);
    assert.equal(view.title, "Thanks! Your Hype is on its way to Ada Test.");
    assert.equal(view.tone, "success");
  }
});

test("a payment Paystack is still confirming says an email will follow", () => {
  const view = hypeReturnView("pending", "Ada Test", REF);
  assert.equal(
    view.title,
    "We’re still confirming your payment. You’ll get an email when it’s done.",
  );
});

test("a failed payment says nothing was charged", () => {
  const view = hypeReturnView("failed", "Ada Test", REF);
  assert.match(view.title, /didn’t go through/);
  assert.match(view.body, /Nothing was charged/);
});

test("a payment that needs a closer look quotes the reference and doesn't promise a receipt", () => {
  const view = hypeReturnView("needs_review", "Ada Test", REF);
  assert.ok(view.body.includes(REF));
  assert.ok(!/receipt|email when/.test(view.title + view.body));
});

test("when Paystack can't be reached the fan is told it will still go through", () => {
  const view = hypeReturnView("unreachable", "Ada Test", REF);
  assert.match(view.body, /you’ll get an email/);
});
