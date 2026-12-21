import assert from "node:assert/strict";
import { test } from "node:test";

import type { FieldErrors, Parsed } from "./form-data.ts";
import {
  deliverByFor,
  expiresInWords,
  businessHireLinks,
  hirePaymentState,
  lineSummary,
  parseRateLine,
  parseRateRequest,
  requestExpiresAt,
  requestTotals,
} from "./rate-card.ts";

function lineForm(fields: Record<string, string>): FormData {
  const form = new FormData();
  const base = {
    platform: "instagram",
    kind: "reel",
    price: "40,000",
    turnaround: "7",
    note: "",
  };
  for (const [name, value] of Object.entries({ ...base, ...fields })) {
    form.set(name, value);
  }
  return form;
}

function requestForm(fields: Record<string, string>): FormData {
  const form = new FormData();
  const base = {
    line: "11111111-1111-1111-1111-111111111111",
    quantity: "1",
    brief: "Show our new sandwich range in a short, fun video.",
  };
  for (const [name, value] of Object.entries({ ...base, ...fields })) {
    form.set(name, value);
  }
  return form;
}

const OWNED = ["instagram", "tiktok"] as const;

/** The field errors of a result that must have been refused. */
function errorsOf<Value, Field extends string>(
  result: Parsed<Value, Field>,
): FieldErrors<Field> {
  assert.equal(result.ok, false);
  return result.ok ? {} : result.errors;
}

const line = (fields: Record<string, string>) =>
  parseRateLine(lineForm(fields), OWNED);
const request = (fields: Record<string, string>) =>
  parseRateRequest(requestForm(fields));

test("a normal line is accepted and converted to kobo", () => {
  assert.deepEqual(line({}), {
    ok: true,
    value: {
      platform: "instagram",
      kind: "reel",
      priceKobo: 4_000_000,
      turnaroundDays: 7,
      note: null,
    },
  });
});

test("the price runs from ₦5,000 to ₦1,000,000 in whole naira", () => {
  assert.ok(errorsOf(line({ price: "4,999" })).price);
  assert.ok(errorsOf(line({ price: "1,000,001" })).price);
  assert.ok(errorsOf(line({ price: "5000.50" })).price);
  assert.ok(errorsOf(line({ price: "" })).price);
  const low = line({ price: "5,000" });
  assert.ok(low.ok && low.value.priceKobo === 500_000);
  const high = line({ price: "1,000,000" });
  assert.ok(high.ok && high.value.priceKobo === 100_000_000);
});

test("a kind the platform doesn't have is refused", () => {
  assert.ok(errorsOf(line({ platform: "tiktok", kind: "reel" })).kind);
});

test("a platform the creator doesn't have is refused", () => {
  assert.ok(errorsOf(line({ platform: "youtube", kind: "video" })).platform);
  assert.ok(errorsOf(line({ platform: "myspace" })).platform);
});

test("turnaround is 1 to 30 days and defaults to 7", () => {
  assert.ok(errorsOf(line({ turnaround: "0" })).turnaround);
  assert.ok(errorsOf(line({ turnaround: "31" })).turnaround);
  assert.ok(errorsOf(line({ turnaround: "2.5" })).turnaround);
  const blank = line({ turnaround: "" });
  assert.ok(blank.ok && blank.value.turnaroundDays === 7);
  const thirty = line({ turnaround: "30" });
  assert.ok(thirty.ok && thirty.value.turnaroundDays === 30);
});

test("a note is tidied, at most 120 characters, and carries no contact details", () => {
  const tidied = line({ note: "  Includes one reshoot  " });
  assert.ok(tidied.ok && tidied.value.note === "Includes one reshoot");
  assert.ok(errorsOf(line({ note: "a".repeat(121) })).note);
  assert.ok(errorsOf(line({ note: "chat me on 0803 123 4567" })).note);
  assert.ok(line({ note: "a".repeat(120) }).ok);
});

test("a refused line hands back what was typed", () => {
  const result = line({ price: "12", note: "hello" });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.values.price, "12");
    assert.equal(result.values.note, "hello");
  }
});

test("a request takes 1 to 5 of a line", () => {
  assert.ok(errorsOf(request({ quantity: "0" })).quantity);
  assert.ok(errorsOf(request({ quantity: "6" })).quantity);
  assert.ok(errorsOf(request({ quantity: "1.5" })).quantity);
  const five = request({ quantity: "5" });
  assert.ok(five.ok && five.value.quantity === 5);
});

test("a request needs a line", () => {
  assert.ok(errorsOf(request({ line: "" })).line);
  assert.ok(errorsOf(request({ line: "not-an-id" })).line);
});

test("a brief is 20 to 2,000 characters with no contact details", () => {
  assert.ok(errorsOf(request({ brief: "a".repeat(19) })).brief);
  assert.ok(errorsOf(request({ brief: "a".repeat(2001) })).brief);
  assert.ok(
    errorsOf(request({ brief: "Please write to me at ada@example.com today" }))
      .brief,
  );
  assert.ok(request({ brief: "a".repeat(20) }).ok);
  assert.ok(request({ brief: "a".repeat(2000) }).ok);
});

test("a good request comes back with the line, quantity and brief", () => {
  assert.deepEqual(request({ quantity: "2" }), {
    ok: true,
    value: {
      lineId: "11111111-1111-1111-1111-111111111111",
      quantity: 2,
      brief: "Show our new sandwich range in a short, fun video.",
      draftsRequired: false,
    },
  });
});

test("a request asks for approval before posting only when the box is ticked", () => {
  const on = request({ draftsRequired: "on" });
  assert.ok(on.ok && on.value.draftsRequired === true);
  const other = request({ draftsRequired: "true" });
  assert.ok(other.ok && other.value.draftsRequired === false);
  const off = request({});
  assert.ok(off.ok && off.value.draftsRequired === false);
});

test("the total is the price times the quantity plus the business fee on top", () => {
  assert.deepEqual(requestTotals(4_000_000, 2), {
    subtotalKobo: 8_000_000,
    businessFeeKobo: 400_000,
    totalKobo: 8_400_000,
  });
});

test("a small order pays the ₦500 minimum fee", () => {
  assert.deepEqual(requestTotals(500_000, 1), {
    subtotalKobo: 500_000,
    businessFeeKobo: 50_000,
    totalKobo: 550_000,
  });
});

test("the deliver-by day is the pay window plus the turnaround, from the day of acceptance", () => {
  assert.equal(deliverByFor("2026-12-03", 7), "2026-12-12");
  assert.equal(deliverByFor("2026-12-30", 3), "2027-01-04");
});

test("a request lasts five days from when it was sent", () => {
  assert.equal(
    requestExpiresAt(new Date("2026-12-03T10:00:00Z")).toISOString(),
    "2026-12-08T10:00:00.000Z",
  );
});

test("a line reads as the platform and the kind, pluralised by quantity", () => {
  assert.equal(
    lineSummary({ platform: "instagram", kind: "reel" }),
    "Instagram reel",
  );
  assert.equal(
    lineSummary({ platform: "instagram", kind: "reel", quantity: 2 }),
    "2 Instagram reels",
  );
  assert.equal(
    lineSummary({ platform: "youtube", kind: "short", quantity: 1 }),
    "1 YouTube Short",
  );
});

// What the request pages say ---------------------------------------------------------

const at = (iso: string) => new Date(iso);

test("expiresInWords counts whole days, then hours, then says it has expired", () => {
  const now = at("2026-12-10T12:00:00Z");
  assert.equal(
    expiresInWords(at("2026-12-15T12:00:00Z"), now),
    "Expires in 5 days",
  );
  assert.equal(
    expiresInWords(at("2026-12-14T14:00:00Z"), now),
    "Expires in 5 days",
  );
  assert.equal(
    expiresInWords(at("2026-12-11T18:00:00Z"), now),
    "Expires in 2 days",
  );
  assert.equal(
    expiresInWords(at("2026-12-11T12:00:00Z"), now),
    "Expires in 24 hours",
  );
  assert.equal(
    expiresInWords(at("2026-12-10T13:00:00Z"), now),
    "Expires in 1 hour",
  );
  assert.equal(
    expiresInWords(at("2026-12-10T12:00:01Z"), now),
    "Expires in 1 hour",
  );
  assert.equal(expiresInWords(at("2026-12-10T12:00:00Z"), now), "Expired");
  assert.equal(expiresInWords(at("2026-12-09T12:00:00Z"), now), "Expired");
});

test("hirePaymentState says whether the brand can still pay", () => {
  const now = at("2026-12-10T12:00:00Z");
  const open = { status: "awaiting_payment", payBy: "2026-12-11T12:00:00Z" };
  assert.deepEqual(hirePaymentState(open, now), {
    kind: "pay",
    payBy: "2026-12-11T12:00:00Z",
  });
  // Still stored as awaiting payment, but the 48 hours have run out.
  assert.deepEqual(
    hirePaymentState({ ...open, payBy: "2026-12-10T11:59:59Z" }, now),
    { kind: "ended" },
  );
  assert.deepEqual(hirePaymentState({ ...open, status: "cancelled" }, now), {
    kind: "cancelled",
  });
  for (const status of ["funded", "in_progress", "submitted", "accepted"]) {
    assert.deepEqual(hirePaymentState({ ...open, status }, now), {
      kind: "paid",
    });
  }
  assert.deepEqual(hirePaymentState(null, now), { kind: "unknown" });
});

test("a rate-card order's links lead to the requests, not to a campaign it hides", () => {
  const campaign = { id: "k1", title: "Zobo week" };
  const normal = businessHireLinks(campaign, false);
  assert.deepEqual(normal.crumbs, [
    { href: "/business/board", label: "Hiring board" },
    { href: "/business/campaigns/k1", label: "Zobo week" },
    { href: "/business/campaigns/k1/applications", label: "Applications" },
  ]);
  assert.equal(normal.back.href, "/business/campaigns/k1/applications");
  assert.equal(normal.back.label, "Back to applications");

  const order = businessHireLinks(campaign, true);
  assert.deepEqual(order.crumbs, [
    { href: "/business/board", label: "Hiring board" },
    { href: "/business/requests", label: "Requests" },
  ]);
  assert.deepEqual(order.back, {
    href: "/business/requests",
    label: "Back to requests",
  });
});

test("a refused request comes back with the tick it was sent with", () => {
  const refused = request({ draftsRequired: "on", brief: "too short" });
  assert.equal(refused.ok, false);
  assert.equal(!refused.ok && refused.values.draftsRequired, "on");
  const unticked = request({ brief: "too short" });
  assert.equal(!unticked.ok && unticked.values.draftsRequired, undefined);
});
