import assert from "node:assert/strict";
import { test } from "node:test";

import {
  RATING_COMMENT_MAX,
  RATING_REPORT_REASONS,
  isRatingReportReason,
  parseRating,
  ratedMonthText,
  ratingSummaryText,
} from "./ratings.ts";

test("a summary shows the average to one decimal and the number of raters", () => {
  assert.equal(
    ratingSummaryText({ raters: 12, average: 4.6 }),
    "★ 4.6 · 12 ratings",
  );
  assert.equal(
    ratingSummaryText({ raters: 3, average: 5 }),
    "★ 5.0 · 3 ratings",
  );
  assert.equal(
    ratingSummaryText({ raters: 1250, average: 4.25 }),
    "★ 4.3 · 1,250 ratings",
  );
});

test("without an average there are no stars, however many raters", () => {
  assert.equal(
    ratingSummaryText({ raters: 1, average: null }),
    "Not enough ratings yet",
  );
  assert.equal(
    ratingSummaryText({ raters: 0, average: null }),
    "Not enough ratings yet",
  );
  assert.equal(
    ratingSummaryText({ raters: 2, average: null }),
    "Not enough ratings yet",
  );
});

test("the month a rating was given reads as Lagos time", () => {
  assert.equal(ratedMonthText("2026-11-01"), "Nov 2026");
  assert.equal(ratedMonthText("2026-11-15T10:00:00Z"), "Nov 2026");
  // 23:30 UTC on 30 November is already 1 December in Lagos.
  assert.equal(ratedMonthText("2026-11-30T23:30:00Z"), "Dec 2026");
  assert.equal(ratedMonthText(new Date("2027-01-10T12:00:00Z")), "Jan 2027");
});

test("comments are capped at 500 characters", () => {
  assert.equal(RATING_COMMENT_MAX, 500);
});

test("report reasons match the database's and have plain labels", () => {
  assert.deepEqual(
    RATING_REPORT_REASONS.map((r) => [r.value, r.label]),
    [
      ["abusive", "Abusive"],
      ["untrue", "Not true"],
      ["contact_details", "Contact details"],
      ["other", "Something else"],
    ],
  );
  assert.equal(isRatingReportReason("untrue"), true);
  assert.equal(isRatingReportReason("spam"), false);
  assert.equal(isRatingReportReason("constructor"), false);
});

test("a rating needs whole stars from 1 to 5", () => {
  assert.deepEqual(parseRating("4", ""), {
    ok: true,
    value: { stars: 4, comment: null },
  });
  for (const stars of ["", "0", "6", "4.5", " 3", "-1", "five"]) {
    const result = parseRating(stars, "Fine");
    assert.equal(result.ok, false, stars);
    assert.equal(
      !result.ok && result.errors.stars,
      "Choose from 1 to 5 stars.",
      stars,
    );
  }
});

test("a comment is trimmed, blank is none, and 500 characters at most", () => {
  assert.deepEqual(parseRating("5", "  Great work \n"), {
    ok: true,
    value: { stars: 5, comment: "Great work" },
  });
  assert.deepEqual(parseRating("1", " \t\n "), {
    ok: true,
    value: { stars: 1, comment: null },
  });
  assert.equal(parseRating("3", ` ${"a".repeat(500)} `).ok, true);
  // An emoji is one character, as the database counts it.
  assert.equal(parseRating("3", "😀".repeat(500)).ok, true);
  assert.deepEqual(parseRating("", "a".repeat(501)), {
    ok: false,
    errors: {
      stars: "Choose from 1 to 5 stars.",
      comment: "Keep the comment to 500 characters or fewer.",
    },
  });
});
