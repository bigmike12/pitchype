import assert from "node:assert/strict";
import { test } from "node:test";

import {
  AUDIENCE_LOW_TEXT,
  AUDIENCE_NOT_ENOUGH_TEXT,
  AUDIENCE_POST_FORMAT,
  audienceSourceText,
  audienceText,
  bpsToPercentText,
  effectiveVerification,
  ownAudienceReason,
  parseAudience,
  parseFollowerCount,
  parseRecentViews,
  percentToBps,
  recheckView,
  savedViewsText,
  viewsShareText,
  type AudienceFigures,
} from "./audience.ts";

const fits: AudienceFigures = {
  state: "fits",
  medianViews: 250,
  postCount: 10,
  followerCount: 7394,
  checkedAt: "2026-11-14T10:00:00Z",
};

test("views as a share of followers: rounded down, one decimal under 1%", () => {
  assert.equal(viewsShareText(250, 7394), "3%");
  assert.equal(viewsShareText(30, 7394), "0.4%");
  assert.equal(viewsShareText(74, 7394), "1%");
  assert.equal(viewsShareText(0, 7394), "0%");
  assert.equal(viewsShareText(9000, 7394), "121%");
  // 3.50% must not show as 4%: the share never overstates.
  assert.equal(viewsShareText(259, 7394), "3%");
  assert.equal(viewsShareText(73, 7394), "0.9%");
  assert.equal(viewsShareText(250, 0), null);
});

test("the figures line", () => {
  assert.equal(
    audienceText(fits),
    "≈250 views per post · 3% of 7,394 followers",
  );
  assert.equal(
    audienceText({ ...fits, followerCount: 0 }),
    "≈250 views per post",
  );
  assert.equal(
    audienceText({ ...fits, state: "low_views", medianViews: 30 }),
    "≈30 views per post · 0.4% of 7,394 followers",
  );
  assert.equal(
    audienceText({ ...fits, medianViews: 1, followerCount: 1 }),
    "≈1 view per post · 100% of 1 follower",
  );
  assert.equal(
    audienceText({
      state: "none",
      medianViews: null,
      postCount: null,
      followerCount: null,
      checkedAt: null,
    }),
    null,
  );
  // Too few posts: no figures from them, just the reason.
  assert.equal(
    audienceText({ ...fits, state: "not_enough_posts", postCount: 3 }),
    AUDIENCE_NOT_ENOUGH_TEXT,
  );
});

test("the source line names Pitchype and the Lagos day", () => {
  assert.equal(audienceSourceText(fits), "Checked by Pitchype on 14 Nov 2026");
  assert.equal(
    audienceSourceText({ ...fits, checkedAt: "2026-11-14T23:30:00Z" }),
    "Checked by Pitchype on 15 Nov 2026",
  );
  assert.equal(
    audienceSourceText({ ...fits, state: "none", checkedAt: null }),
    null,
  );
});

test("the creator's own reason, only when the views are low", () => {
  assert.equal(
    ownAudienceReason({ ...fits, state: "low_views" }),
    "Your recent posts got a median of 250 views, which is low for 7,394 followers.",
  );
  assert.equal(ownAudienceReason(fits), null);
  assert.equal(ownAudienceReason({ ...fits, state: "not_enough_posts" }), null);
});

test("the flag line never says fake, bought or fraud", () => {
  assert.equal(AUDIENCE_LOW_TEXT, "Views are low for this audience size");
  for (const words of [
    AUDIENCE_LOW_TEXT,
    ownAudienceReason({ ...fits, state: "low_views" }) ?? "",
  ]) {
    assert.doesNotMatch(words, /fake|bought|fraud/i);
  }
});

test("the counted format per platform", () => {
  assert.deepEqual(AUDIENCE_POST_FORMAT, {
    tiktok: "videos",
    instagram: "Reels",
    youtube: "long videos (not Shorts)",
    x: "posts",
  });
});

test("recent views: lines, commas, spaces and semicolons", () => {
  assert.deepEqual(parseRecentViews("250\n1,200\n300"), [250, 1200, 300]);
  assert.deepEqual(parseRecentViews("250, 300, 1,200"), [250, 300, 1200]);
  assert.deepEqual(parseRecentViews("250 300;400"), [250, 300, 400]);
  assert.deepEqual(parseRecentViews("  250,\r\n 300 ,400  "), [250, 300, 400]);
  assert.deepEqual(parseRecentViews(""), []);
  assert.deepEqual(parseRecentViews("   \n "), []);
  assert.deepEqual(parseRecentViews("0"), [0]);
  assert.deepEqual(parseRecentViews("1,234,567"), [1234567]);
});

test("recent views: what isn't a list of view counts", () => {
  // A comma between digits is a thousands separator, so "250,30" is a typo.
  for (const bad of [
    "250,30",
    "1,2000",
    "-5",
    "abc",
    "2.5",
    "250 abc",
    "9999999999",
    "1 2 3 4 5 6 7 8 9 10 11",
  ]) {
    const result = parseRecentViews(bad);
    assert.ok(!Array.isArray(result) && result.error.length > 0, bad);
  }
  // The error asks for one number per line, never for commas: "250,300,400"
  // reads as one number.
  const typo = parseRecentViews("250\nabc");
  assert.ok(!Array.isArray(typo));
  assert.match(typo.error, /one per line\.$/);
  assert.doesNotMatch(typo.error, /comma/);
  assert.deepEqual(parseRecentViews("250,300,400"), [250300400]);
  assert.deepEqual(
    parseRecentViews("1 2 3 4 5 6 7 8 9 10"),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  );
});

test("a cut-off typed as a percent, in basis points", () => {
  assert.equal(percentToBps("3"), 300);
  assert.equal(percentToBps("0.5"), 50);
  assert.equal(percentToBps("0.01"), 1);
  assert.equal(percentToBps("12.25"), 1225);
  assert.equal(percentToBps(" 3% "), 300);
  assert.equal(percentToBps("100"), 10000);
  assert.equal(percentToBps(""), null);
  assert.equal(percentToBps("  "), null);
  for (const bad of ["101", "0", "0.00", "1.234", "-1", "abc", ".5", "3."]) {
    const result = percentToBps(bad);
    assert.ok(
      typeof result === "object" && result !== null && "error" in result,
      bad,
    );
  }
});

test("a cut-off in basis points, shown as the percent the admin typed", () => {
  assert.equal(bpsToPercentText(300), "3");
  assert.equal(bpsToPercentText(350), "3.5");
  assert.equal(bpsToPercentText(1225), "12.25");
  assert.equal(bpsToPercentText(5), "0.05");
  assert.equal(bpsToPercentText(1), "0.01");
  assert.equal(bpsToPercentText(10000), "100");
  // What the form shows reads back as the same cut-off.
  for (const bps of [1, 5, 50, 99, 100, 350, 1225, 9999, 10000]) {
    assert.equal(percentToBps(bpsToPercentText(bps)), bps);
  }
});

test("the follower count an admin saw", () => {
  assert.equal(parseFollowerCount("12400"), 12400);
  assert.equal(parseFollowerCount(" 12,400 "), 12400);
  assert.equal(parseFollowerCount("0"), 0);
  assert.equal(parseFollowerCount("2000000000"), 2_000_000_000);
  for (const bad of ["", "abc", "-5", "1.5", "12K", "2000000001"]) {
    const result = parseFollowerCount(bad);
    assert.ok(typeof result === "object" && "error" in result, bad);
  }
});

test("the audience JSON from the directory, checked not trusted", () => {
  assert.equal(parseAudience(null), null);
  assert.equal(parseAudience(undefined), null);
  assert.deepEqual(parseAudience({ state: "none" }), {
    state: "none",
    medianViews: null,
    postCount: null,
    followerCount: null,
    checkedAt: null,
  });
  assert.deepEqual(
    parseAudience({
      state: "low_views",
      median_views: 250,
      post_count: 10,
      follower_count: 7394,
      checked_at: "2026-11-14T10:00:00Z",
    }),
    { ...fits, state: "low_views" },
  );
  assert.equal(parseAudience({ state: "great" }), null);
  assert.equal(parseAudience({ state: "fits", median_views: "250" }), null);
  assert.equal(parseAudience({ state: "fits", median_views: 2.5 }), null);
  assert.equal(parseAudience([]), null);
  assert.equal(parseAudience("fits"), null);
});

test("recheck: nothing to recheck without a check, one open, one a week", () => {
  const now = new Date("2026-11-28T12:00:00Z");
  const never = { recheckOpen: false, recheckAvailableAt: null };
  assert.deepEqual(recheckView({ ...never, state: "none" }, now), {
    kind: "unavailable",
  });
  assert.deepEqual(recheckView({ ...never, state: "low_views" }, now), {
    kind: "available",
  });
  assert.deepEqual(recheckView({ ...never, state: "not_enough_posts" }, now), {
    kind: "available",
  });
  // An open request wins over the week's wait.
  assert.deepEqual(
    recheckView(
      {
        state: "low_views",
        recheckOpen: true,
        recheckAvailableAt: "2026-12-01T09:00:00Z",
      },
      now,
    ),
    { kind: "open" },
  );
  assert.deepEqual(
    recheckView(
      {
        state: "fits",
        recheckOpen: false,
        recheckAvailableAt: "2026-12-01T09:00:00Z",
      },
      now,
    ),
    { kind: "too_soon", availableAt: "2026-12-01T09:00:00Z" },
  );
  // A week that has passed, or ends right now, is available again.
  for (const at of ["2026-11-20T09:00:00Z", "2026-11-28T12:00:00Z"]) {
    assert.deepEqual(
      recheckView(
        { state: "fits", recheckOpen: false, recheckAvailableAt: at },
        now,
      ),
      { kind: "available" },
    );
  }
});

test("a saved check echoes the numbers as read", () => {
  assert.equal(
    savedViewsText([250300, 280, 260, 240, 230]),
    "Saved 5 posts: 250,300 · 280 · 260 · 240 · 230",
  );
  assert.equal(savedViewsText([1200]), "Saved 1 post: 1,200");
});

test("the creator's badge shows the count everyone else sees", () => {
  const view = {
    verified: {
      followerCount: 7394,
      verifiedAt: "2026-11-03T10:00:00Z",
      source: "connected" as const,
    },
    step: { kind: "none" as const },
  };
  // A check newer than the verification updated the count.
  assert.deepEqual(
    effectiveVerification(view, {
      verifiedFollowerCount: 5200,
      verifiedAt: "2026-11-20T10:00:00Z",
    }).verified,
    {
      followerCount: 5200,
      verifiedAt: "2026-11-20T10:00:00Z",
      source: "connected",
    },
  );
  // No figures, or none verified: the verification's own.
  assert.equal(effectiveVerification(view, null), view);
  assert.equal(
    effectiveVerification(view, {
      verifiedFollowerCount: null,
      verifiedAt: null,
    }),
    view,
  );
  // Never a badge the requests don't give.
  const unverified = { verified: null, step: { kind: "none" as const } };
  assert.equal(
    effectiveVerification(unverified, {
      verifiedFollowerCount: 5200,
      verifiedAt: "2026-11-20T10:00:00Z",
    }).verified,
    null,
  );
});
