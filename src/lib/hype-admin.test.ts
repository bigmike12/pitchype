import assert from "node:assert/strict";
import { test } from "node:test";

import {
  hypeFilterQuery,
  hypePeriod,
  hypesToCsv,
  parseHypeFilter,
  type AdminHypeRow,
} from "./hype-admin.ts";

const NOW = new Date("2026-12-02T23:30:00Z"); // 3 Dec, 00:30 in Lagos

test("the period defaults to this month in Lagos, up to today", () => {
  const f = parseHypeFilter({}, NOW);
  assert.equal(f.from, "2026-12-01");
  assert.equal(f.to, "2026-12-03");
  assert.equal(f.status, null);
  assert.equal(f.creator, null);
  assert.equal(f.reference, null);
  assert.equal(f.page, 1);
});

test("the filters are read and checked", () => {
  const f = parseHypeFilter(
    {
      status: "held",
      creator: "0735C315-83BF-43E4-9CA9-99AB9E5868BD",
      from: "2026-11-01",
      to: "2026-11-30",
      reference: " PIT_HY_0123456789abcdef0123456789ABCDEF ",
      page: "3",
    },
    NOW,
  );
  assert.equal(f.status, "held");
  assert.equal(f.creator, "0735c315-83bf-43e4-9ca9-99ab9e5868bd");
  assert.equal(f.from, "2026-11-01");
  assert.equal(f.to, "2026-11-30");
  assert.equal(f.reference, "pit_hy_0123456789abcdef0123456789abcdef");
  assert.equal(f.page, 3);
});

test("anything invalid falls back to the default", () => {
  const f = parseHypeFilter(
    {
      status: "lost",
      creator: "nope",
      from: "2026-02-30",
      reference: "pit_123",
      page: "0",
    },
    NOW,
  );
  assert.equal(f.status, null);
  assert.equal(f.creator, null);
  assert.equal(f.from, "2026-12-01");
  assert.equal(f.reference, null);
  assert.equal(f.page, 1);
});

test("a period runs from the start of the first Lagos day to the end of the last", () => {
  const f = parseHypeFilter({ from: "2026-11-01", to: "2026-11-30" }, NOW);
  assert.deepEqual(hypePeriod(f), {
    fromAt: "2026-11-01T00:00:00+01:00",
    toAt: "2026-12-01T00:00:00+01:00",
  });
});

test("a period given backwards is swapped", () => {
  const f = parseHypeFilter({ from: "2026-11-30", to: "2026-11-01" }, NOW);
  assert.equal(f.from, "2026-11-01");
  assert.equal(f.to, "2026-11-30");
});

test("the query string carries what's set", () => {
  const f = parseHypeFilter(
    { status: "reversed", from: "2026-11-01", to: "2026-11-30" },
    NOW,
  );
  assert.equal(
    hypeFilterQuery(f, 2),
    "status=reversed&from=2026-11-01&to=2026-11-30&page=2",
  );
});

const row: AdminHypeRow = {
  id: "h1",
  reference: "pit_hy_aa",
  creatorId: "c1",
  creatorName: "=Ada",
  creatorHandle: "ada",
  amountKobo: 100000,
  chargeKobo: 1700,
  feeKobo: 5000,
  netKobo: 95000,
  totalKobo: 101700,
  status: "held",
  paidAt: "2026-12-02T09:00:00+00:00",
  clearsAt: "2026-12-09T09:00:00+00:00",
  createdAt: "2026-12-02T08:59:00+00:00",
  disputed: true,
};

test("the CSV has one line per Hype, amounts in kobo and naira, and no email column", () => {
  const lines = hypesToCsv([row]).trimEnd().split("\r\n");
  assert.equal(
    lines[0],
    "id,reference,creator_id,creator_name,creator_handle,status,disputed,amount_kobo,fan_paid_kobo,fan_paid_naira,charge_kobo,our_fee_kobo,creator_gets_kobo,creator_gets_naira,paid_at,clears_at,created_at",
  );
  assert.equal(
    lines[1],
    "h1,pit_hy_aa,c1,'=Ada,ada,held,yes,100000,101700,1017.00,1700,5000,95000,950.00,2026-12-02T09:00:00.000Z,2026-12-09T09:00:00.000Z,2026-12-02T08:59:00.000Z",
  );
});
