// How the creators on a fixed-price campaign are doing, from what they sent in
// (checkpoint evidence and final submissions), and the same as CSV. Figures are
// the creator's own readings of a platform's analytics on a day, so a later
// reading replaces an earlier one; they are never added together. Where every
// TikTok, YouTube or Instagram link on a hire was read from the creator's connected
// account, those readings stand in for the views, likes, comments and shares
// they reported on that platform, count by count: a count replaces the
// self-reported one only when every video has it. Self-reported figures are
// per platform, not per post, so part of them can't be replaced. No framework
// imports, so node tests cover it.

import {
  METRIC_KEYS,
  lagosDate,
  type MetricKey,
  type Metrics,
} from "./checkpoints.ts";
import { koboToNairaString, textCell } from "./ledger-csv.ts";
import { submittedReadings, type PostReading } from "./post-readings.ts";
import type { SocialPlatform } from "./social-rows.ts";
import {
  instagramShortcode,
  isInstagramLink,
  isTikTokLink,
  isYoutubeLink,
  tiktokVideoId,
  youtubeVideoId,
} from "./social-links.ts";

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
  /** Platforms where some links were read and some not, so none are used. */
  partlyRead: SocialPlatform[];
  /**
   * Counts a connected platform hides on some video, with no self-reported
   * figure to stand in: `figures` leaves them out, so a total is partial.
   */
  hiddenCounts: MetricKey[];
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
    /** Counts whose total leaves out a creator's hidden count: "at least". */
    partial: MetricKey[];
    costPerThousandKobo: number | null;
    /** How many hires have at least one figure. */
    reported: number;
    hires: number;
  };
};

/** The "All creators" total shows only when it adds up more than one row. */
export const showsTotals = ({ rows, totals }: CampaignResultsData) =>
  totals.reported > 0 && rows.length > 1;

/** The "At least" footnote explains the total, so it shows only with it. */
export const showsAtLeastNote = (data: CampaignResultsData) =>
  showsTotals(data) && data.totals.partial.length > 0;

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

const CONNECTED_PLATFORMS: SocialPlatform[] = [
  "tiktok",
  "youtube",
  "instagram",
];

// Counts a platform doesn't have at all, so a null there hides nothing.
const NO_SUCH_COUNT: Record<SocialPlatform, MetricKey[]> = {
  tiktok: [],
  youtube: ["shares"],
  instagram: [],
};

const IS_LINK: Record<SocialPlatform, (link: string) => boolean> = {
  tiktok: isTikTokLink,
  youtube: isYoutubeLink,
  instagram: isInstagramLink,
};

const POST_ID: Record<SocialPlatform, (link: string) => string | null> = {
  tiktok: tiktokVideoId,
  youtube: youtubeVideoId,
  instagram: instagramShortcode,
};

function platformLinks(platform: SocialPlatform, links: string[]): string[] {
  return links.filter(IS_LINK[platform]);
}

const videoId = (platform: SocialPlatform, link: string) =>
  POST_ID[platform](link);

/** True when there is a link on `platform` and every one of them was read. */
export function allRead(
  platform: SocialPlatform,
  links: string[],
  readings: PostReading[],
): boolean {
  const read = new Set<string | null>(
    readings.filter((r) => r.platform === platform).map((r) => r.postId),
  );
  const own = platformLinks(platform, links);
  // A link with no video ID gives null, which is never in `read`.
  return own.length > 0 && own.every((l) => read.has(videoId(platform, l)));
}

/** A hire's figures, added across platforms, and where they came from. */
function hireFigures(
  reports: PaidHire["reports"],
  links: string[],
  posts: PostReading[],
): Pick<ResultRow, "figures" | "asOf" | "source" | "hiddenCounts"> {
  const { platforms, asOf } = latestReported(reports);
  const replacements: Figures = {};
  const hidden = new Set<MetricKey>();
  const readTimes: number[] = [];

  for (const platform of CONNECTED_PLATFORMS) {
    if (!allRead(platform, links, posts)) continue;
    const read = posts.filter((p) => p.platform === platform);
    readTimes.push(...read.map((p) => Date.parse(p.readAt)));
    const reported = [...platforms]
      .filter(([name]) => name.toLowerCase() === platform)
      .map(([, figures]) => figures);
    for (const key of CONNECTED_KEYS) {
      const counts = read.map((p) => p[key]);
      if (counts.every((n): n is number => n !== null)) {
        // The creator's own count for this platform is replaced, not added to.
        for (const own of reported) delete own[key];
        replacements[key] =
          (replacements[key] ?? 0) + counts.reduce((sum, n) => sum + n, 0);
      } else if (
        !NO_SUCH_COUNT[platform].includes(key) &&
        reported.every((own) => own[key] === undefined)
      ) {
        hidden.add(key);
      }
    }
  }

  const figures: Figures = {};
  for (const reported of platforms.values()) add(figures, reported);
  if (readTimes.length === 0) {
    return { figures, asOf, source: "self-reported", hiddenCounts: [] };
  }

  const ownLeft = Object.keys(figures).length > 0;
  add(figures, replacements);
  // A count some platform hides can't be summed across platforms: what's left
  // would read as the whole. It is left out, as for a single platform.
  for (const key of hidden) delete figures[key];
  const readOn = lagosDate(new Date(Math.max(...readTimes)));
  return {
    figures,
    asOf: ownLeft && asOf && asOf > readOn ? asOf : readOn,
    source: ownLeft ? "mixed" : "connected",
    hiddenCounts: METRIC_KEYS.filter((key) => hidden.has(key)),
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
    const { figures, asOf, source, hiddenCounts } = hireFigures(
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
      partlyRead: CONNECTED_PLATFORMS.filter(
        (platform) =>
          connectedPosts.some((p) => p.platform === platform) &&
          !allRead(platform, links, connectedPosts),
      ),
      hiddenCounts,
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
      partial: METRIC_KEYS.filter((key) =>
        kept.some((row) => row.hiddenCounts.includes(key)),
      ),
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
