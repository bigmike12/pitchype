import assert from "node:assert/strict";
import test from "node:test";

import {
  deliveredWords,
  deliveryDaysWords,
  hireStatusWords,
  parseUgcSummary,
  revisionRateWords,
} from "./ugc-results.ts";

const GOOD = {
  hired: 4,
  paid: 3,
  deliverables_expected: 6,
  submitted: 2,
  approved: 2,
  submissions: 3,
  denials: 1,
  revision_rate: 0.333,
  avg_delivery_days: 1.5,
  spent_kobo: 10000000,
  cost_per_deliverable_kobo: 2500000,
};

test("parseUgcSummary reads a complete answer", () => {
  assert.deepEqual(parseUgcSummary(GOOD), {
    hired: 4,
    paid: 3,
    deliverablesExpected: 6,
    submitted: 2,
    approved: 2,
    submissions: 3,
    denials: 1,
    revisionRate: 0.333,
    avgDeliveryDays: 1.5,
    spentKobo: 10000000,
    costPerDeliverableKobo: 2500000,
  });
});

test("parseUgcSummary keeps the three nullable figures as null", () => {
  const read = parseUgcSummary({
    ...GOOD,
    revision_rate: null,
    avg_delivery_days: null,
    cost_per_deliverable_kobo: null,
  });
  assert.equal(read?.revisionRate, null);
  assert.equal(read?.avgDeliveryDays, null);
  assert.equal(read?.costPerDeliverableKobo, null);
});

test("parseUgcSummary refuses anything missing or the wrong kind of number", () => {
  const bad: unknown[] = [
    null,
    "x",
    [],
    {},
    { ...GOOD, hired: undefined },
    { ...GOOD, hired: "4" },
    { ...GOOD, paid: -1 },
    { ...GOOD, paid: 1.5 },
    { ...GOOD, spent_kobo: 100.5 },
    { ...GOOD, spent_kobo: null },
    { ...GOOD, revision_rate: 1.2 },
    { ...GOOD, revision_rate: -0.1 },
    { ...GOOD, revision_rate: undefined },
    { ...GOOD, avg_delivery_days: -2 },
    { ...GOOD, cost_per_deliverable_kobo: 2500000.5 },
    { ...GOOD, cost_per_deliverable_kobo: "2500000" },
  ];
  for (const value of bad) {
    assert.equal(parseUgcSummary(value), null, JSON.stringify(value));
  }
});

test("revision rate, delivery time and delivered words", () => {
  assert.equal(revisionRateWords(null), "–");
  assert.equal(revisionRateWords(0), "0%");
  assert.equal(revisionRateWords(0.333), "33%");
  assert.equal(revisionRateWords(1), "100%");
  assert.equal(deliveryDaysWords(null), "–");
  assert.equal(deliveryDaysWords(1), "1 day");
  assert.equal(deliveryDaysWords(1.5), "1.5 days");
  assert.equal(deliveryDaysWords(0), "0 days");
  assert.equal(deliveredWords(0, 2), "None yet");
  assert.equal(deliveredWords(1, 2), "2 of 2");
});

test("hireStatusWords names each status a UGC hire can show", () => {
  assert.equal(hireStatusWords("awaiting_payment"), "Waiting for payment");
  assert.equal(hireStatusWords("accepted"), "Accepted");
  assert.equal(hireStatusWords("auto_released"), "Released automatically");
  assert.equal(hireStatusWords("something_new"), "something_new");
});
