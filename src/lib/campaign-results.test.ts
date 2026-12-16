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
  connected: [],
  trackedClicks: null,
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
    "Creator,Status,Views,Reach,Impressions,Likes,Comments,Shares,Saves,Link clicks,Tracked clicks,Tracked clicks source,Spent (NGN),Cost per 1000 views (NGN),Figures as of,Source,Posts",
  );
  assert.equal(
    row,
    "'=cmd,In progress,10000,,,40,,,,,,,52500.00,5250.00,2026-12-08,self-reported,https://a.test/1 https://a.test/2",
  );
});

test("tracked clicks show the counted visits and where they came from", () => {
  const [, row] = resultsToCsv(
    campaignResults([
      hire({
        trackedClicks: { counted: 15, sources: { direct: 3, instagram: 12, tiktok: 0 } },
      }),
    ]).rows,
  )
    .trimEnd()
    .split("\r\n");
  assert.equal(row.split(",")[10], "15");
  assert.equal(row.split(",")[11], "instagram 12; direct 3");
});

test("a hire without a tracked link leaves the tracked columns empty", () => {
  const [, row] = resultsToCsv(campaignResults([hire()]).rows)
    .trimEnd()
    .split("\r\n");
  assert.equal(row.split(",")[10], "");
  assert.equal(row.split(",")[11], "");
});

const video = (id: string) => `https://www.tiktok.com/@ada/video/${id}`;

const reading = (
  postId: string,
  views: number,
  over: Partial<PaidHire["connected"][number]> = {},
): PaidHire["connected"][number] => ({
  postId,
  url: video(postId),
  views,
  likes: 20,
  comments: 3,
  shares: 2,
  readAt: "2026-12-10T09:00:00Z",
  ...over,
});

test("when every TikTok link was read, connected figures replace the TikTok self-report", () => {
  const [row] = campaignResults([
    hire({
      reports: [
        report(
          "2026-12-08",
          [
            { platform: "TikTok", views: 999_999, likes: 999, reach: 70 },
            { platform: "instagram", views: 500, likes: 10 },
          ],
          [video("1"), video("2"), "https://instagram.com/p/abc"],
        ),
      ],
      connected: [reading("1", 1000), reading("2", 400)],
    }),
  ]).rows;
  assert.deepEqual(row.figures, {
    views: 1900,
    reach: 70,
    likes: 50,
    comments: 6,
    shares: 4,
  });
  assert.equal(row.source, "mixed");
  assert.equal(row.connectedPosts.length, 2);
  assert.equal(row.costPerThousandKobo, Math.round(5_250_000_000 / 1900));
  assert.equal(row.asOf, "2026-12-10");
});

test("one unread TikTok link keeps the hire self-reported, and still lists what was read", () => {
  for (const unread of [video("2"), "https://vt.tiktok.com/ZSabc/"]) {
    const [row] = campaignResults([
      hire({
        reports: [
          report(
            "2026-12-08",
            [{ platform: "tiktok", views: 700 }],
            [video("1")],
          ),
          // A link on any report counts, a checkpoint's as much as the final's.
          report("2026-12-09", null, [unread]),
        ],
        connected: [reading("1", 1000)],
      }),
    ]).rows;
    assert.deepEqual(row.figures, { views: 700 });
    assert.equal(row.source, "self-reported");
    assert.equal(row.connectedPosts.length, 1);
    assert.equal(row.asOf, "2026-12-08");
  }
});

test("with no TikTok self-report the connected figures are added", () => {
  const results = campaignResults([
    hire({
      reports: [report("2026-12-08", null, [video("1")])],
      // 23:30 UTC is the next day in Lagos.
      connected: [reading("1", 1000, { readAt: "2026-12-10T23:30:00Z" })],
    }),
  ]);
  const [row] = results.rows;
  assert.deepEqual(row.figures, {
    views: 1000,
    likes: 20,
    comments: 3,
    shares: 2,
  });
  assert.equal(row.source, "connected");
  assert.equal(row.asOf, "2026-12-11");
  assert.equal(results.totals.reported, 1);
  assert.equal(results.totals.figures.views, 1000);
});

test("two addresses of one video count once, by its latest reading", () => {
  const other = "https://m.tiktok.com/@ada/video/1?lang=en";
  const [row] = campaignResults([
    hire({
      reports: [report("2026-12-08", null, [video("1"), other])],
      connected: [
        reading("1", 100, { readAt: "2026-12-09T09:00:00Z" }),
        reading("1", 300, { url: other }),
      ],
    }),
  ]).rows;
  assert.equal(row.figures.views, 300);
  assert.equal(row.connectedPosts.length, 1);
  assert.equal(row.source, "connected");
});

test("a reading of a post the hire never submitted is ignored", () => {
  const [row] = campaignResults([
    hire({
      reports: [
        report(
          "2026-12-08",
          [{ platform: "tiktok", views: 700 }],
          [video("1")],
        ),
      ],
      connected: [reading("9", 5000)],
    }),
  ]).rows;
  assert.deepEqual(row.figures, { views: 700 });
  assert.equal(row.source, "self-reported");
  assert.deepEqual(row.connectedPosts, []);
});

// hire_post_figures() leaves out a post whose latest read didn't find it, so
// the hire arrives here as it would had that post never been read.
test("a post no longer found drops out, and the self-reported figures count again", () => {
  const reports = [
    report(
      "2026-12-08",
      [{ platform: "tiktok", views: 700 }],
      [video("1"), video("2")],
    ),
  ];
  const before = campaignResults([
    hire({ reports, connected: [reading("1", 1000), reading("2", 400)] }),
  ]);
  assert.equal(before.rows[0].source, "connected");
  assert.equal(before.totals.figures.views, 1400);

  const after = campaignResults([
    hire({ reports, connected: [reading("1", 1000)] }),
  ]);
  assert.deepEqual(after.rows[0].figures, { views: 700 });
  assert.equal(after.rows[0].source, "self-reported");
  assert.equal(after.totals.figures.views, 700);
  assert.deepEqual(
    after.rows[0].connectedPosts.map((post) => post.postId),
    ["1"],
  );
});

test("with nothing self-reported, a post no longer found leaves no figures", () => {
  const results = campaignResults([
    hire({
      reports: [report("2026-12-08", null, [video("1")])],
      connected: [],
    }),
  ]);
  const [row] = results.rows;
  assert.deepEqual(row.figures, {});
  assert.deepEqual(row.connectedPosts, []);
  assert.equal(row.asOf, null);
  assert.equal(row.costPerThousandKobo, null);
  assert.equal(results.totals.reported, 0);
  const [header, line] = resultsToCsv(results.rows).trimEnd().split("\r\n");
  assert.equal(line.split(",")[header.split(",").indexOf("Source")], "");
});

test("a hire with no TikTok link is never replaced", () => {
  const [row] = campaignResults([
    hire({
      reports: [
        report(
          "2026-12-08",
          [{ platform: "tiktok", views: 700 }],
          ["https://nottiktok.com/@ada/video/1"],
        ),
      ],
      connected: [reading("1", 5000)],
    }),
  ]).rows;
  assert.deepEqual(row.figures, { views: 700 });
  assert.equal(row.source, "self-reported");
});

test("a refunded hire's connected figures stay out of the totals", () => {
  const results = campaignResults([
    hire({
      status: "refunded",
      releasedKobo: 0,
      reports: [report("2026-12-08", null, [video("1")])],
      connected: [reading("1", 9000)],
    }),
  ]);
  assert.equal(results.rows[0].figures.views, 9000);
  assert.deepEqual(results.totals.figures, {});
  assert.equal(results.totals.reported, 0);
});

test("the CSV says where each creator's figures came from", () => {
  const csv = resultsToCsv(
    campaignResults([
      hire({
        reports: [report("2026-12-08", null, [video("1")])],
        connected: [reading("1", 1000)],
      }),
      hire({ engagementId: "e2" }),
    ]).rows,
  );
  const [header, connected, nothing] = csv.trimEnd().split("\r\n");
  const source = header.split(",").indexOf("Source");
  assert.equal(connected.split(",")[source], "connected");
  // No figures, so nothing to name a source for.
  assert.equal(nothing.split(",")[source], "");
});
