// Words and formats for hire ratings (design:
// docs/superpowers/specs/2026-11-28-hire-ratings-design.md). The rules (who
// may rate, when ratings reveal, the 3-rater minimum) live in the database;
// this file only says what the numbers read as.
// No framework imports, so it can be unit-tested.

/** A rated person's raters and average; no average under 3 raters. */
export type RatingSummary = { raters: number; average: number | null };

/** "★ 4.6 · 12 ratings", or "Not enough ratings yet" without an average. */
export function ratingSummaryText(summary: RatingSummary): string {
  if (summary.average === null) return "Not enough ratings yet";
  const count = summary.raters.toLocaleString("en-NG");
  const noun = summary.raters === 1 ? "rating" : "ratings";
  return `★ ${summary.average.toFixed(1)} · ${count} ${noun}`;
}

/** The same summary for screen readers, where "★" and "·" read badly. */
export function ratingSummaryLabel(summary: RatingSummary): string {
  if (summary.average === null) return "Not enough ratings yet";
  const count = summary.raters.toLocaleString("en-NG");
  const noun = summary.raters === 1 ? "rating" : "ratings";
  return `Rated ${summary.average.toFixed(1)} out of 5 from ${count} ${noun}`;
}

/**
 * A summary from database JSON (campaign_card()'s business_rating), or null
 * when it's missing or malformed. An average only counts with 3 raters or
 * more, whole raters and stars between 1 and 5.
 */
export function parseRatingSummary(value: unknown): RatingSummary | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const { raters, average } = value as Record<string, unknown>;
  if (typeof raters !== "number" || !Number.isInteger(raters) || raters < 0) {
    return null;
  }
  if (average === null || average === undefined) {
    return { raters, average: null };
  }
  if (
    typeof average !== "number" ||
    !Number.isFinite(average) ||
    average < 1 ||
    average > 5
  ) {
    return null;
  }
  return { raters, average: raters >= 3 ? average : null };
}

/** How many ratings a list shows before "Show all". */
export const RATINGS_SHOWN_FIRST = 5;

const monthYear = new Intl.DateTimeFormat("en-NG", {
  month: "short",
  year: "numeric",
  timeZone: "Africa/Lagos",
});

/** "Nov 2026": the month a rating was given, in Lagos time. */
export function ratedMonthText(date: string | Date): string {
  return monthYear.format(typeof date === "string" ? new Date(date) : date);
}

/** The longest comment or reply, after trimming (the database checks it too). */
export const RATING_COMMENT_MAX = 500;

export type RatingInput = { stars: number; comment: string | null };

/**
 * A rating form's stars (a whole number from 1 to 5) and optional comment
 * (blank is none; up to 500 characters after trimming, counted as the
 * database counts them, so an emoji is one). rate_hire() checks both again.
 */
export function parseRating(
  starsRaw: string,
  commentRaw: string,
):
  | { ok: true; value: RatingInput }
  | { ok: false; errors: { stars?: string; comment?: string } } {
  const errors: { stars?: string; comment?: string } = {};
  const stars = /^[1-5]$/.test(starsRaw) ? Number(starsRaw) : null;
  if (stars === null) errors.stars = "Choose from 1 to 5 stars.";
  const comment = commentRaw.trim();
  if ([...comment].length > RATING_COMMENT_MAX) {
    errors.comment = `Keep the comment to ${RATING_COMMENT_MAX} characters or fewer.`;
  }
  if (stars === null || errors.comment) return { ok: false, errors };
  return {
    ok: true,
    value: { stars, comment: comment === "" ? null : comment },
  };
}

/** The rating_report_reason enum, with the words people pick from. */
export const RATING_REPORT_REASONS = [
  { value: "abusive", label: "Abusive" },
  { value: "untrue", label: "Not true" },
  { value: "contact_details", label: "Contact details" },
  { value: "other", label: "Something else" },
] as const;
export type RatingReportReason =
  (typeof RATING_REPORT_REASONS)[number]["value"];

export function isRatingReportReason(
  value: string,
): value is RatingReportReason {
  return RATING_REPORT_REASONS.some((reason) => reason.value === value);
}

/** What a rating panel keeps showing after a save or removal. */
export type RatingFormNotice = { status: "success" | "error"; message: string };

/**
 * A rating form's answer as the panel around it shows it: the success
 * message or a refusal (rating closed under the person, say). The panel
 * keeps it because the page refreshes after every save and the form that
 * answered may be gone by then. Field errors stay beside their fields, so
 * they give no notice.
 */
export function ratingFormNotice(state: {
  status: "idle" | "error" | "success";
  message?: string;
}): RatingFormNotice | undefined {
  if (state.status === "idle" || !state.message) return undefined;
  return { status: state.status, message: state.message };
}
