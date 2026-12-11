import assert from "node:assert/strict";
import { test } from "node:test";

import {
  campaignResults,
  resultsToCsv,
  type PaidHire,
} from "./campaign-results.ts";

const hire = (over: Partial<PaidHire> = {}): PaidHire => ({
  engagementId: "e1",
  creatorName: "Ada",
  status: "in_progress",
  agreedPriceKobo: 5_000_000,
  businessFeeKobo: 250_000,
  releasedKobo: null,
  reports: [],
  ...over,
});

const report = (
  capturedOn: string,
  metrics: PaidHire["reports"][number]["metrics"],
  links: string[] = [],
) => ({ capturedOn, createdAt: `${capturedOn}T10:00:00Z`, metrics, links });

test("a later reading replaces an earlier one instead of adding to it", () => {
  const [row] = campaignResults([
    hire({
      reports: [
        report("2026-12-08", [{ platform: "tiktok", views: 5000 }]),
        report("2026-12-01", [{ platform: "tiktok", views: 1200 }]),
      ],
    }),
  ]).rows;
  assert.equal(row.figures.views, 5000);
  assert.equal(row.asOf, "2026-12-08");
});

test("platforms add up, and a figure left out later keeps its last reading", () => {
  const [row] = campaignResults([
    hire({
      reports: [
        report("2026-12-01", [{ platform: "tiktok", views: 1000, likes: 90 }]),
        report("2026-12-08", [
          { platform: "tiktok", views: 3000 },
          { platform: "instagram", views: 500, likes: 10 },
        ]),
      ],
    }),
  ]).rows;
  assert.equal(row.figures.views, 3500);
  assert.equal(row.figures.likes, 100);
  assert.equal(row.figures.shares, undefined);
});

test("two readings captured the same day go by which was sent last", () => {
  const [row] = campaignResults([
    hire({
      reports: [
        {
          ...report("2026-12-08", [{ platform: "x", views: 200 }]),
          createdAt: "2026-12-08T18:00:00Z",
        },
        report("2026-12-08", [{ platform: "x", views: 100 }]),
      ],
    }),
  ]).rows;
  assert.equal(row.figures.views, 200);
});

test("posts are the different links sent, counted once", () => {
  const [row] = campaignResults([
    hire({
      reports: [
        report("2026-12-01", null, ["https://a.test/1"]),
        report("2026-12-08", null, ["https://a.test/1", "https://a.test/2"]),
      ],
    }),
  ]).rows;
  assert.deepEqual(row.links, ["https://a.test/1", "https://a.test/2"]);
  assert.equal(row.asOf, null);
});

test("cost per 1,000 views counts what the business paid, fee included", () => {
  const [row] = campaignResults([
    hire({
      reports: [report("2026-12-08", [{ platform: "tiktok", views: 10_000 }])],
    }),
  ]).rows;
  assert.equal(row.spentKobo, 5_250_000);
  assert.equal(row.costPerThousandKobo, 525_000);
});

test("a split hire costs the released part and the fee", () => {
  const [row] = campaignResults([
    hire({ status: "accepted", releasedKobo: 2_000_000 }),
  ]).rows;
  assert.equal(row.spentKobo, 2_250_000);
});

test("a refunded hire has no cost and stays out of the totals", () => {
  const results = campaignResults([
    hire({
      reports: [report("2026-12-08", [{ platform: "tiktok", views: 1000 }])],
    }),
    hire({
      engagementId: "e2",
      status: "refunded",
      releasedKobo: 0,
      reports: [report("2026-12-08", [{ platform: "tiktok", views: 9000 }])],
    }),
  ]);
  const refunded = results.rows.find((r) => r.engagementId === "e2");
  assert.equal(refunded?.spentKobo, null);
  assert.equal(refunded?.costPerThousandKobo, null);
  assert.equal(results.totals.figures.views, 1000);
  assert.equal(results.totals.costPerThousandKobo, 5_250_000);
});

test("the overall cost per 1,000 views leaves out creators with no views yet", () => {
  const results = campaignResults([
    hire({
      reports: [report("2026-12-08", [{ platform: "tiktok", views: 10_000 }])],
    }),
    hire({ engagementId: "e2" }),
  ]);
  assert.equal(results.totals.costPerThousandKobo, 525_000);
  assert.equal(results.totals.reported, 1);
});

test("most viewed first, creators with no figures last", () => {
  const results = campaignResults([
    hire({ engagementId: "none" }),
    hire({
      engagementId: "low",
      reports: [report("2026-12-08", [{ platform: "x", views: 10 }])],
    }),
    hire({
      engagementId: "high",
      reports: [report("2026-12-08", [{ platform: "x", views: 99 }])],
    }),
  ]);
  assert.deepEqual(
    results.rows.map((r) => r.engagementId),
    ["high", "low", "none"],
  );
});

test("the CSV has a row per creator and never runs a name as a formula", () => {
  const csv = resultsToCsv(
    campaignResults([
      hire({
        creatorName: "=cmd",
        reports: [
          report(
            "2026-12-08",
            [{ platform: "tiktok", views: 10_000, likes: 40 }],
            ["https://a.test/1", "https://a.test/2"],
          ),
        ],
      }),
    ]).rows,
  );
  const [header, row] = csv.trimEnd().split("\r\n");
  assert.equal(
    header,
    "Creator,Status,Views,Reach,Impressions,Likes,Comments,Shares,Saves,Link clicks,Spent (NGN),Cost per 1000 views (NGN),Figures as of,Posts",
  );
  assert.equal(
    row,
    "'=cmd,In progress,10000,,,40,,,,,52500.00,5250.00,2026-12-08,https://a.test/1 https://a.test/2",
  );
});
