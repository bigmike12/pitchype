// How the creators on a fixed-price campaign are doing, from what they sent in
// (checkpoint evidence and final submissions), and the same as CSV. Figures are
// the creator's own readings of a platform's analytics on a day, so a later
// reading replaces an earlier one; they are never added together. No
// framework imports, so node tests cover it.

import { METRIC_KEYS, type MetricKey, type Metrics } from "./checkpoints.ts";
import { koboToNairaString, textCell } from "./ledger-csv.ts";

export type PaidHire = {
  engagementId: string;
  creatorName: string;
  status: string;
  agreedPriceKobo: number;
  businessFeeKobo: number | null;
  /** Null until the hire has settled. */
  releasedKobo: number | null;
  reports: {
    metrics: Metrics | null;
    capturedOn: string | null;
    createdAt: string;
    links: string[];
  }[];
};

export type Figures = Partial<Record<MetricKey, number>>;

export type ResultRow = {
  engagementId: string;
  creatorName: string;
  status: string;
  figures: Figures;
  /** The latest day any figure was captured; null with no figures. */
  asOf: string | null;
  links: string[];
  /** What the business paid for this creator; null once refunded. */
  spentKobo: number | null;
  costPerThousandKobo: number | null;
};

export type CampaignResultsData = {
  rows: ResultRow[];
  /** Refunded hires are left out of every total. */
  totals: {
    figures: Figures;
    costPerThousandKobo: number | null;
    /** How many hires have at least one figure. */
    reported: number;
    hires: number;
  };
};

const STATUS_WORDS: Record<string, string> = {
  funded: "Not started",
  in_progress: "In progress",
  submitted: "To review",
  denied: "Sent back",
  disputed: "In dispute",
  accepted: "Accepted",
  auto_released: "Released automatically",
  refunded: "Refunded",
};

export const resultStatusWords = (status: string) =>
  STATUS_WORDS[status] ?? status;

const costPerThousand = (spentKobo: number, views: number | undefined) =>
  views ? Math.round((spentKobo * 1000) / views) : null;

function add(into: Figures, figures: Figures) {
  for (const key of METRIC_KEYS) {
    const value = figures[key];
    if (value !== undefined) into[key] = (into[key] ?? 0) + value;
  }
}

/** The latest reading of each figure on each platform, added across platforms. */
function latestFigures(reports: PaidHire["reports"]) {
  // Oldest first, so each later reading overwrites the one before.
  const ordered = [...reports].sort(
    (a, b) =>
      (a.capturedOn ?? "").localeCompare(b.capturedOn ?? "") ||
      a.createdAt.localeCompare(b.createdAt),
  );
  const platforms = new Map<string, Figures>();
  let asOf: string | null = null;
  for (const report of ordered) {
    if (!report.metrics) continue;
    asOf = report.capturedOn ?? asOf;
    for (const { platform, ...figures } of report.metrics) {
      platforms.set(platform, { ...platforms.get(platform), ...figures });
    }
  }
  const total: Figures = {};
  for (const figures of platforms.values()) add(total, figures);
  return { figures: total, asOf };
}

const hasFigures = (row: ResultRow) => Object.keys(row.figures).length > 0;

export function campaignResults(hires: PaidHire[]): CampaignResultsData {
  const rows = hires.map((hire): ResultRow => {
    const { figures, asOf } = latestFigures(hire.reports);
    const spentKobo =
      hire.status === "refunded"
        ? null
        : (hire.releasedKobo ?? hire.agreedPriceKobo) +
          (hire.businessFeeKobo ?? 0);
    const oldestFirst = [...hire.reports].sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt),
    );
    return {
      engagementId: hire.engagementId,
      creatorName: hire.creatorName,
      status: hire.status,
      figures,
      asOf,
      links: [...new Set(oldestFirst.flatMap((r) => r.links))],
      spentKobo,
      costPerThousandKobo:
        spentKobo === null ? null : costPerThousand(spentKobo, figures.views),
    };
  });
  // Most viewed first; no views reported sorts last.
  rows.sort((a, b) => (b.figures.views ?? -1) - (a.figures.views ?? -1));

  const kept = rows.filter((r) => r.spentKobo !== null);
  const figures: Figures = {};
  for (const row of kept) add(figures, row.figures);
  const viewed = kept.filter((r) => r.figures.views);
  return {
    rows,
    totals: {
      figures,
      costPerThousandKobo: costPerThousand(
        viewed.reduce((sum, r) => sum + (r.spentKobo ?? 0), 0),
        viewed.reduce((sum, r) => sum + (r.figures.views ?? 0), 0),
      ),
      reported: kept.filter(hasFigures).length,
      hires: kept.length,
    },
  };
}

const HEADER = [
  "Creator",
  "Status",
  "Views",
  "Reach",
  "Impressions",
  "Likes",
  "Comments",
  "Shares",
  "Saves",
  "Link clicks",
  "Spent (NGN)",
  "Cost per 1000 views (NGN)",
  "Figures as of",
  "Posts",
].join(",");

const money = (kobo: number | null) =>
  kobo === null ? "" : koboToNairaString(kobo);

export function resultsToCsv(rows: ResultRow[]): string {
  const lines = rows.map((r) =>
    [
      textCell(r.creatorName),
      textCell(resultStatusWords(r.status)),
      // In METRIC_KEYS order, which is the header's order.
      ...METRIC_KEYS.map((key) => String(r.figures[key] ?? "")),
      money(r.spentKobo),
      money(r.costPerThousandKobo),
      textCell(r.asOf),
      textCell(r.links.join(" ")),
    ].join(","),
  );
  return `${[HEADER, ...lines].join("\r\n")}\r\n`;
}
