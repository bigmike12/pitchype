import assert from "node:assert/strict";
import { test } from "node:test";

import {
  RATING_COMMENT_MAX,
  RATING_REPORT_REASONS,
  isRatingReportReason,
  parseRating,
  parseRatingReply,
  parseRatingReport,
  parseRatingSummary,
  ratedMonthText,
  ratingFormNotice,
  ratingSummaryLabel,
  ratingSummaryText,
  replyEditableUntil,
} from "./ratings.ts";

test("a reply can be changed for 7 days from the first one", () => {
  assert.equal(
    replyEditableUntil("2026-11-28T10:00:00.000Z").toISOString(),
    "2026-12-05T10:00:00.000Z",
  );
});

test("a reply is trimmed, never blank, and 500 characters at most", () => {
  assert.deepEqual(parseRatingReply("  Thank you \n"), {
    ok: true,
    value: "Thank you",
  });
  assert.deepEqual(parseRatingReply(" \t "), {
    ok: false,
    error: "Write a reply first.",
  });
  assert.equal(parseRatingReply("a".repeat(500)).ok, true);
  assert.equal(parseRatingReply("a".repeat(501)).ok, false);
  // Counted as the database counts: an emoji is one character.
  assert.equal(parseRatingReply("😀".repeat(500)).ok, true);
});

test("a report needs a known reason; the note is optional", () => {
  assert.deepEqual(parseRatingReport("untrue", "  Never happened "), {
    ok: true,
    value: { reason: "untrue", note: "Never happened" },
  });
  assert.deepEqual(parseRatingReport("abusive", "   "), {
    ok: true,
    value: { reason: "abusive", note: null },
  });
  assert.deepEqual(parseRatingReport("", ""), {
    ok: false,
    errors: { reason: "Choose a reason." },
  });
  assert.deepEqual(parseRatingReport("other", "a".repeat(501)), {
    ok: false,
    errors: { note: "Keep the note to 500 characters or fewer." },
  });
});

test("a summary reads plainly to screen readers", () => {
  assert.equal(
    ratingSummaryLabel({ raters: 12, average: 4.6 }),
    "Rated 4.6 out of 5 from 12 ratings",
  );
  assert.equal(
    ratingSummaryLabel({ raters: 2, average: null }),
    "Not enough ratings yet",
  );
});

test("a summary from database JSON is read defensively", () => {
  assert.deepEqual(parseRatingSummary({ raters: 7, average: 4.4 }), {
    raters: 7,
    average: 4.4,
  });
  assert.deepEqual(parseRatingSummary({ raters: 2, average: null }), {
    raters: 2,
    average: null,
  });
  assert.deepEqual(parseRatingSummary({ raters: 0 }), {
    raters: 0,
    average: null,
  });
  // Under 3 raters an average never shows, whatever the JSON says.
  assert.deepEqual(parseRatingSummary({ raters: 2, average: 5 }), {
    raters: 2,
    average: null,
  });
  for (const bad of [
    null,
    undefined,
    "4.4",
    [],
    {},
    { raters: "7", average: 4.4 },
    { raters: -1, average: null },
    { raters: 2.5, average: null },
    { raters: 7, average: "4.4" },
    { raters: 7, average: 0 },
    { raters: 7, average: 5.1 },
    { raters: 7, average: Number.NaN },
  ]) {
    assert.equal(parseRatingSummary(bad), null, JSON.stringify(bad));
  }
});

test("a rating form's answer becomes a notice only with a message", () => {
  assert.deepEqual(
    ratingFormNotice({ status: "success", message: "Your rating is saved." }),
    { status: "success", message: "Your rating is saved." },
  );
  // A refusal (rating closed) outlives the form the refresh takes away.
  assert.deepEqual(
    ratingFormNotice({ status: "error", message: "Rating has closed." }),
    { status: "error", message: "Rating has closed." },
  );
  // Field errors stay with their fields.
  assert.equal(ratingFormNotice({ status: "error" }), undefined);
  assert.equal(ratingFormNotice({ status: "idle" }), undefined);
});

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
