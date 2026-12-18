// Audience checks: the words for a platform's view figures and its flag, and
// the parsers for the admin's check and cut-off forms. The flag itself is
// decided in the database (creator_platform_status, migration
// 20261204095900); this file only words it. No framework imports, so it can
// be unit-tested. Design: docs/superpowers/specs/2026-11-27-audience-check-design.md.
//
// Wording never says "fake", "bought" or "fraud": we can show a gap between
// views and followers, not prove why.

import {
  formatDate,
  type Platform,
  type VerificationView,
} from "./creator-profile.ts";

export const AUDIENCE_STATES = [
  "none",
  "not_enough_posts",
  "fits",
  "low_views",
] as const;
export type AudienceState = (typeof AUDIENCE_STATES)[number];

export function isAudienceState(value: unknown): value is AudienceState {
  return (
    typeof value === "string" &&
    (AUDIENCE_STATES as readonly string[]).includes(value)
  );
}

/** One platform's latest check; every figure is null when there is none. */
export type AudienceFigures = {
  state: AudienceState;
  medianViews: number | null;
  postCount: number | null;
  followerCount: number | null;
  checkedAt: string | null;
};

export const AUDIENCE_LOW_TEXT = "Views are low for this audience size";
export const AUDIENCE_NOT_ENOUGH_TEXT =
  "Not enough recent posts to check views";
export const AUDIENCE_NONE_TEXT = "No view figures yet";

/** The one kind of post whose views count on each platform. */
export const AUDIENCE_POST_FORMAT: Record<Platform, string> = {
  tiktok: "videos",
  instagram: "Reels",
  youtube: "long videos (not Shorts)",
  x: "posts",
};

/** The most view counts a check takes (the database's limit too). */
export const MAX_RECENT_VIEWS = 10;
// Views are stored as Postgres integers.
const MAX_VIEW_COUNT = 2_147_483_647;

const count = (value: number, one: string, many: string) =>
  `${value.toLocaleString("en-NG")} ${value === 1 ? one : many}`;

/**
 * Median views as a share of followers: "3%", or one decimal under 1%
 * ("0.4%"). Rounded down (Math.floor of the quotient), so the share never
 * overstates (3.5% reads "3%", never "4%" beside a 4% cut-off). The division
 * is floating point, which is safe here: the products stay far below 2^53,
 * and a quotient that isn't whole is never within rounding of the next whole
 * number. Null for no followers.
 */
export function viewsShareText(
  medianViews: number,
  followerCount: number,
): string | null {
  if (followerCount <= 0) return null;
  if (medianViews * 100 >= followerCount) {
    return `${Math.floor((medianViews * 100) / followerCount)}%`;
  }
  // Under 1%: tenths, rounded down, so never "1.0%".
  const tenths = Math.floor((medianViews * 1000) / followerCount);
  if (tenths === 0) return "0%";
  return `0.${tenths}%`;
}

/**
 * "≈250 views per post · 3% of 7,394 followers"; the reason instead when
 * there were too few posts to go on; null when there is no check.
 */
export function audienceText(a: AudienceFigures): string | null {
  if (a.state === "none") return null;
  if (a.state === "not_enough_posts") return AUDIENCE_NOT_ENOUGH_TEXT;
  if (a.medianViews === null) return null;
  const views = `≈${count(a.medianViews, "view", "views")} per post`;
  if (a.followerCount === null) return views;
  const share = viewsShareText(a.medianViews, a.followerCount);
  if (share === null) return views;
  return `${views} · ${share} of ${count(a.followerCount, "follower", "followers")}`;
}

/** "Checked by Pitchype on 14 Nov 2026" (the day in Lagos). */
export function audienceSourceText(a: AudienceFigures): string | null {
  if (a.state === "none" || a.checkedAt === null) return null;
  return `Checked by Pitchype on ${formatDate(a.checkedAt)}`;
}

/** Why a creator's own platform is flagged, in plain words; null otherwise. */
export function ownAudienceReason(a: AudienceFigures): string | null {
  if (
    a.state !== "low_views" ||
    a.medianViews === null ||
    a.followerCount === null
  ) {
    return null;
  }
  return `Your recent posts got a median of ${count(a.medianViews, "view", "views")}, which is low for ${count(a.followerCount, "follower", "followers")}.`;
}

/**
 * The `audience` key of creator_platforms_json(): JSON null for viewers who
 * don't see details, {"state":"none"}, or the state with its figures.
 * Checked, not trusted: anything malformed is null.
 */
export function parseAudience(value: unknown): AudienceFigures | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const a = value as Record<string, unknown>;
  if (!isAudienceState(a.state)) return null;

  const whole = (field: unknown): number | null | undefined =>
    field === undefined || field === null
      ? null
      : typeof field === "number" && Number.isInteger(field)
        ? field
        : undefined;
  const medianViews = whole(a.median_views);
  const postCount = whole(a.post_count);
  const followerCount = whole(a.follower_count);
  const checkedAt =
    a.checked_at === undefined || a.checked_at === null
      ? null
      : typeof a.checked_at === "string"
        ? a.checked_at
        : undefined;
  if (
    medianViews === undefined ||
    postCount === undefined ||
    followerCount === undefined ||
    checkedAt === undefined
  ) {
    return null;
  }
  return { state: a.state, medianViews, postCount, followerCount, checkedAt };
}

/**
 * The admin's list of recent views. The form asks for one per line; commas,
 * spaces or semicolons between numbers are accepted too. A comma between
 * digits is a thousands separator ("1,200"), so "250,30" is refused rather
 * than guessed, and the error never suggests commas. Blank is no views.
 */
export function parseRecentViews(text: string): number[] | { error: string } {
  const tokens = text
    // A comma with a digit on both sides belongs to a number; any other
    // comma separates.
    .split(/[\s;]+|,(?!\d)|(?<!\d),/)
    .filter((token) => token !== "");
  if (tokens.length > MAX_RECENT_VIEWS) {
    return {
      error: `Enter up to ${MAX_RECENT_VIEWS} view counts (you have ${tokens.length}).`,
    };
  }
  const views: number[] = [];
  for (const token of tokens) {
    if (!/^(\d+|\d{1,3}(,\d{3})+)$/.test(token)) {
      return {
        error: `“${token}” isn’t a view count. Use whole numbers, like 1,200, one per line.`,
      };
    }
    const value = Number(token.replaceAll(",", ""));
    if (value > MAX_VIEW_COUNT) {
      return { error: `“${token}” is more views than we can record.` };
    }
    views.push(value);
  }
  return views;
}

/**
 * What a saved check recorded, so a mistyped number shows: "Saved 5 posts:
 * 250,300 · 280 · 260 · 240 · 230".
 */
export function savedViewsText(views: readonly number[]): string {
  const posts = count(views.length, "post", "posts");
  return `Saved ${posts}: ${views.map((v) => v.toLocaleString("en-NG")).join(" · ")}`;
}

/**
 * A cut-off typed as a percent of followers ("3", "0.5", "3%"), in basis
 * points: 0.01% to 100%, up to 2 decimal places. Blank is null (no cut-off,
 * so nothing on the platform is flagged).
 */
export function percentToBps(text: string): number | null | { error: string } {
  const value = text.trim().replace(/\s*%$/, "");
  if (value === "") return null;
  const match = value.match(/^(\d{1,3})(?:\.(\d{1,2}))?$/);
  const bps = match
    ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"))
    : null;
  if (bps === null || bps < 1 || bps > 10_000) {
    return {
      error:
        "Enter a percentage from 0.01 to 100, with up to 2 decimal places.",
    };
  }
  return bps;
}

/** A cut-off in basis points as the percent an admin types: 350 is "3.5". */
export function bpsToPercentText(bps: number): string {
  const whole = Math.floor(bps / 100);
  const hundredths = bps % 100;
  if (hundredths === 0) return String(whole);
  return `${whole}.${String(hundredths).padStart(2, "0").replace(/0$/, "")}`;
}

/**
 * The follower count an admin saw ("12400" or "12,400"), as a whole number
 * the database can store.
 */
export function parseFollowerCount(text: string): number | { error: string } {
  const raw = text.replace(/[,\s]/g, "");
  const value = Number(raw);
  if (
    !/^\d+$/.test(raw) ||
    !Number.isSafeInteger(value) ||
    value > 2_000_000_000
  ) {
    return { error: "Enter the follower count you saw, e.g. 12400." };
  }
  return value;
}

/** What a creator's own platform offers for a recheck. */
export type RecheckView =
  // Nothing has been checked yet, so there is nothing to recheck.
  | { kind: "unavailable" }
  | { kind: "open" }
  | { kind: "too_soon"; availableAt: string }
  | { kind: "available" };

/**
 * Mirrors request_audience_recheck()'s rules so the button matches what the
 * database would say: no check, one open request, one request per 7 days.
 * `recheckAvailableAt` is the last request plus 7 days, and may have passed.
 */
export function recheckView(
  a: {
    state: AudienceState;
    recheckOpen: boolean;
    recheckAvailableAt: string | null;
  },
  now: Date,
): RecheckView {
  if (a.state === "none") return { kind: "unavailable" };
  if (a.recheckOpen) return { kind: "open" };
  if (
    a.recheckAvailableAt !== null &&
    new Date(a.recheckAvailableAt).getTime() > now.getTime()
  ) {
    return { kind: "too_soon", availableAt: a.recheckAvailableAt };
  }
  return { kind: "available" };
}

/**
 * The verified badge with the count and date everyone else sees: the newer of
 * the latest check and the verification, as own_audience() gives them from
 * creator_platform_status. The creator's requests alone know only the
 * verification's count. Unchanged when there is no badge or no figures.
 */
export function effectiveVerification(
  view: VerificationView,
  own: {
    verifiedFollowerCount: number | null;
    verifiedAt: string | null;
  } | null,
): VerificationView {
  if (
    !view.verified ||
    !own ||
    own.verifiedFollowerCount === null ||
    own.verifiedAt === null
  ) {
    return view;
  }
  return {
    ...view,
    verified: {
      ...view.verified,
      followerCount: own.verifiedFollowerCount,
      verifiedAt: own.verifiedAt,
    },
  };
}
