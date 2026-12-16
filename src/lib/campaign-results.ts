// How the creators on a fixed-price campaign are doing, from what they sent in
// (checkpoint evidence and final submissions), and the same as CSV. Figures are
// the creator's own readings of a platform's analytics on a day, so a later
// reading replaces an earlier one; they are never added together. Where every
// TikTok link on a hire was read from the creator's connected account, those
// readings stand in for the TikTok views, likes, comments and shares they
// reported: self-reported figures are per platform, not per post, so part of
// them can't be replaced. No framework imports, so node tests cover it.

import {
  METRIC_KEYS,
  lagosDate,
  type MetricKey,
  type Metrics,
} from "./checkpoints.ts";
import { koboToNairaString, textCell } from "./ledger-csv.ts";
import { submittedReadings, type PostReading } from "./post-readings.ts";
import { isTikTokLink, tiktokVideoId } from "./social-links.ts";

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
  /** Latest readings from the creator's connected account. */
  connected: PostReading[];
  /** Visits counted by our tracked link; null when the hire has no link. */
  trackedClicks: { counted: number; sources: Record<string, number> } | null;
};

export type Figures = Partial<Record<MetricKey, number>>;

export type ResultRow = {
  engagementId: string;
  creatorName: string;
  status: string;
  figures: Figures;
  /** The latest day any figure was captured or read; null with no figures. */
  asOf: string | null;
  links: string[];
  /** Where `figures` came from; "mixed" is connected and self-reported. */
  source: "connected" | "self-reported" | "mixed";
  /** Posts sent in that were read, whether or not `figures` uses them. */
  connectedPosts: PostReading[];
  /** Counted visits on the tracked link, or null when there is no link. */
  trackedClicks: number | null;
  /** Where those visits came from, most first: "instagram 12; direct 3". */
  trackedClicksSource: string;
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

/** The latest self-reported reading of each figure on each platform. */
function latestReported(reports: PaidHire["reports"]) {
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
  return { platforms, asOf };
}

// What a connected read gives; every other figure stays self-reported.
const CONNECTED_KEYS = ["views", "likes", "comments", "shares"] as const;

/** True when there is a TikTok link and every one of them was read. */
function allTikTokRead(links: string[], posts: PostReading[]): boolean {
  const read = new Set<string | null>(posts.map((p) => p.postId));
  const tiktok = links.filter(isTikTokLink);
  // A link with no video ID gives null, which is never in `read`.
  return tiktok.length > 0 && tiktok.every((l) => read.has(tiktokVideoId(l)));
}

/** A hire's figures, added across platforms, and where they came from. */
function hireFigures(
  reports: PaidHire["reports"],
  links: string[],
  posts: PostReading[],
): Pick<ResultRow, "figures" | "asOf" | "source"> {
  const { platforms, asOf } = latestReported(reports);
  const connected = allTikTokRead(links, posts);
  if (connected) {
    for (const [platform, reported] of platforms) {
      if (platform.toLowerCase() !== "tiktok") continue;
      for (const key of CONNECTED_KEYS) delete reported[key];
    }
  }
  const figures: Figures = {};
  for (const reported of platforms.values()) add(figures, reported);
  if (!connected) return { figures, asOf, source: "self-reported" };

  const ownLeft = Object.keys(figures).length > 0;
  for (const { views, likes, comments, shares } of posts) {
    add(figures, { views, likes, comments, shares });
  }
  const readOn = lagosDate(
    new Date(Math.max(...posts.map((p) => Date.parse(p.readAt)))),
  );
  return {
    figures,
    asOf: ownLeft && asOf && asOf > readOn ? asOf : readOn,
    source: ownLeft ? "mixed" : "connected",
  };
}

const hasFigures = (row: ResultRow) => Object.keys(row.figures).length > 0;

export function campaignResults(hires: PaidHire[]): CampaignResultsData {
  const rows = hires.map((hire): ResultRow => {
    const oldestFirst = [...hire.reports].sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt),
    );
    const links = [...new Set(oldestFirst.flatMap((r) => r.links))];
    const connectedPosts = submittedReadings(links, hire.connected);
    const { figures, asOf, source } = hireFigures(
      hire.reports,
      links,
      connectedPosts,
    );
    const spentKobo =
      hire.status === "refunded"
        ? null
        : (hire.releasedKobo ?? hire.agreedPriceKobo) +
          (hire.businessFeeKobo ?? 0);
    return {
      engagementId: hire.engagementId,
      creatorName: hire.creatorName,
      status: hire.status,
      figures,
      asOf,
      links,
      source,
      connectedPosts,
      trackedClicks: hire.trackedClicks?.counted ?? null,
      trackedClicksSource: sourceWords(hire.trackedClicks?.sources ?? {}),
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

/** "instagram 12; direct 3", biggest first; "" when nothing was counted. */
function sourceWords(sources: Record<string, number>): string {
  return Object.entries(sources)
    .filter(([, n]) => n > 0)
    .sort(([, a], [, b]) => b - a)
    .map(([source, n]) => `${source} ${n}`)
    .join("; ");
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
  "Tracked clicks",
  "Tracked clicks source",
  "Spent (NGN)",
  "Cost per 1000 views (NGN)",
  "Figures as of",
  "Source",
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
      r.trackedClicks === null ? "" : String(r.trackedClicks),
      textCell(r.trackedClicksSource),
      money(r.spentKobo),
      money(r.costPerThousandKobo),
      textCell(r.asOf),
      hasFigures(r) ? r.source : "",
      textCell(r.links.join(" ")),
    ].join(","),
  );
  return `${[HEADER, ...lines].join("\r\n")}\r\n`;
}
