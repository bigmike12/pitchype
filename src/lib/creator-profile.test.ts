import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CONNECTED_VERIFICATION_TEXT,
  directoryQuery,
  followersSourceText,
  followersText,
  hasActiveFilters,
  normalizeHandle,
  parseAboutForm,
  parseDirectoryFilters,
  parseNiches,
  parsePlatformForm,
  parsePostUrl,
  parseRate,
  parseSampleForm,
  publishProblems,
  startingRateText,
  verificationView,
  type PlatformListing,
  type VerificationRequest,
} from "./creator-profile.ts";

const NICHES = ["food-and-drinks", "fashion", "lifestyle", "travel"];

function form(entries: [string, string][]) {
  const data = new FormData();
  for (const [name, value] of entries) data.append(name, value);
  return data;
}

test("handles: @, case and pasted links", () => {
  assert.deepEqual(normalizeHandle("instagram", " @Bayo.Cooks "), {
    ok: true,
    handle: "bayo.cooks",
  });
  assert.deepEqual(
    normalizeHandle("instagram", "https://www.instagram.com/bayo.cooks/?hl=en"),
    { ok: true, handle: "bayo.cooks" },
  );
  assert.deepEqual(normalizeHandle("tiktok", "tiktok.com/@ChidiStyles"), {
    ok: true,
    handle: "chidistyles",
  });
  assert.deepEqual(normalizeHandle("x", "https://twitter.com/Ada_O"), {
    ok: true,
    handle: "ada_o",
  });
  assert.deepEqual(
    normalizeHandle("youtube", "https://youtube.com/@BayoCooks"),
    {
      ok: true,
      handle: "bayocooks",
    },
  );
});

test("handles: each platform's rules", () => {
  assert.equal(normalizeHandle("x", "has.dot").ok, false);
  assert.equal(normalizeHandle("x", "a".repeat(16)).ok, false);
  assert.equal(normalizeHandle("tiktok", "a").ok, false);
  assert.equal(normalizeHandle("instagram", "two words").ok, false);
  assert.equal(normalizeHandle("instagram", "").ok, false);
});

test("handles: a link from the wrong site or a channel link is refused", () => {
  const wrongSite = normalizeHandle("instagram", "https://tiktok.com/@bayo");
  assert.equal(wrongSite.ok, false);
  assert.match(!wrongSite.ok ? wrongSite.error : "", /another site/);

  const channel = normalizeHandle(
    "youtube",
    "https://www.youtube.com/channel/UC1234567890",
  );
  assert.equal(channel.ok, false);
});

test("rates: naira in, kobo out; blank is negotiable", () => {
  assert.deepEqual(parseRate("50,000"), { ok: true, kobo: 5_000_000 });
  assert.deepEqual(parseRate("₦ 75000"), { ok: true, kobo: 7_500_000 });
  assert.deepEqual(parseRate("NGN1000"), { ok: true, kobo: 100_000 });
  assert.deepEqual(parseRate("  "), { ok: true, kobo: null });
  assert.equal(parseRate("999").ok, false);
  assert.equal(parseRate("50000.50").ok, false);
  assert.equal(parseRate("-5000").ok, false);
  assert.equal(parseRate("100000001").ok, false);
  assert.equal(parseRate("fifty").ok, false);
});

test("rates: how they're shown", () => {
  assert.equal(startingRateText(5_000_000), "From ₦50,000");
  assert.equal(startingRateText(null), "Rate negotiable");
});

test("about form: a complete form", () => {
  const parsed = parseAboutForm(
    form([
      ["displayName", "  Bayo   Cooks "],
      ["bio", "  Budget recipes.\nEvery week.  "],
      ["niches", "food-and-drinks"],
      ["niches", "lifestyle"],
      ["state", "Oyo"],
      ["city", "Ibadan"],
      ["startingRate", "50,000"],
    ]),
    NICHES,
  );
  assert.deepEqual(parsed, {
    ok: true,
    value: {
      displayName: "Bayo Cooks",
      bio: "Budget recipes.\nEvery week.",
      niches: ["food-and-drinks", "lifestyle"],
      state: "Oyo",
      city: "Ibadan",
      startingRateKobo: 5_000_000,
    },
  });
});

test("about form: niches are 1 to 3 from the list; repeats count once", () => {
  const base: [string, string][] = [
    ["displayName", "Bayo"],
    ["state", "Oyo"],
    ["city", "Ibadan"],
  ];
  const none = parseAboutForm(form([...base, ["niches", "astrology"]]), NICHES);
  assert.equal(none.ok, false);
  assert.equal(!none.ok && none.errors.niches, "Choose at least one niche.");

  const four = parseAboutForm(
    form([...base, ...NICHES.map((n): [string, string] => ["niches", n])]),
    NICHES,
  );
  assert.equal(!four.ok && four.errors.niches, "Choose up to 3 niches.");

  const repeated = parseAboutForm(
    form([...base, ["niches", "fashion"], ["niches", "fashion"]]),
    NICHES,
  );
  assert.equal(repeated.ok && repeated.value.niches.length, 1);
});

test("about form: blank bio and rate are fine; a long bio is not", () => {
  const ok = parseAboutForm(
    form([
      ["displayName", "Bayo"],
      ["state", "Oyo"],
      ["city", "Ibadan"],
      ["niches", "fashion"],
      ["bio", "   "],
      ["startingRate", ""],
    ]),
    NICHES,
  );
  assert.equal(ok.ok && ok.value.bio, null);
  assert.equal(ok.ok && ok.value.startingRateKobo, null);

  const long = parseAboutForm(
    form([
      ["displayName", "Bayo"],
      ["state", "Oyo"],
      ["city", "Ibadan"],
      ["niches", "fashion"],
      ["bio", "x".repeat(301)],
    ]),
    NICHES,
  );
  assert.equal(long.ok, false);
  assert.match(!long.ok ? (long.errors.bio ?? "") : "", /300 characters/);
});

test("platform form", () => {
  assert.deepEqual(
    parsePlatformForm(
      form([
        ["platform", "instagram"],
        ["handle", "@Bayo.Cooks"],
        ["followerRange", "10k_50k"],
      ]),
    ),
    {
      ok: true,
      value: {
        platform: "instagram",
        handle: "bayo.cooks",
        followerRange: "10k_50k",
      },
    },
  );
  assert.equal(parsePlatformForm(form([["platform", "myspace"]])), null);

  const bad = parsePlatformForm(
    form([
      ["platform", "x"],
      ["handle", "no.dots.on.x"],
      ["followerRange", "a_million"],
    ]),
  );
  assert.equal(bad?.ok, false);
  assert.ok(bad && !bad.ok && bad.errors.handle && bad.errors.followerRange);
});

test("publishing needs a niche and a platform", () => {
  assert.deepEqual(publishProblems({ niches: [], platformCount: 0 }), [
    "Choose at least one niche.",
    "Add at least one platform.",
  ]);
  assert.deepEqual(
    publishProblems({ niches: ["fashion"], platformCount: 1 }),
    [],
  );
});

test("directory filters: known values kept, the rest ignored", () => {
  const filters = parseDirectoryFilters(
    {
      q: "  lagos   food ",
      niche: "fashion",
      platform: "tiktok",
      followers: "10k_50k",
      state: "Lagos",
      maxRate: "50000",
      page: "2",
    },
    NICHES,
    { canFilterByRate: true, canFilterByViews: true },
  );
  assert.deepEqual(filters, {
    search: "lagos food",
    niche: "fashion",
    platform: "tiktok",
    minFollowers: "10k_50k",
    state: "Lagos",
    maxRateNaira: 50_000,
    hideLowViews: undefined,
    sort: "newest",
    page: 2,
  });
  assert.equal(
    directoryQuery(filters),
    "?q=lagos+food&niche=fashion&platform=tiktok&followers=10k_50k&state=Lagos&maxRate=50000&page=2",
  );

  const junk = parseDirectoryFilters(
    { niche: "astrology", platform: "myspace", state: "Atlantis", page: "-3" },
    NICHES,
    { canFilterByRate: true, canFilterByViews: true },
  );
  assert.deepEqual(junk, {
    search: undefined,
    niche: undefined,
    platform: undefined,
    minFollowers: undefined,
    state: undefined,
    maxRateNaira: undefined,
    hideLowViews: undefined,
    sort: "newest",
    page: 1,
  });
  assert.equal(directoryQuery(junk), "");
});

test("directory filters: only businesses can filter by rate", () => {
  const filters = parseDirectoryFilters({ maxRate: "50000" }, NICHES, {
    canFilterByRate: false,
    canFilterByViews: false,
  });
  assert.equal(filters.maxRateNaira, undefined);
  // Only the listed options, so the filter can't be used to probe exact rates.
  const odd = parseDirectoryFilters({ maxRate: "51234" }, NICHES, {
    canFilterByRate: true,
    canFilterByViews: true,
  });
  assert.equal(odd.maxRateNaira, undefined);
});

test("directory filters: only businesses can hide low views", () => {
  const both = { canFilterByRate: true, canFilterByViews: true };
  assert.equal(
    parseDirectoryFilters({ views: "fit" }, [], both).hideLowViews,
    true,
  );
  // The database refuses the filter for anyone else, so it is never sent.
  assert.equal(
    parseDirectoryFilters({ views: "fit" }, [], {
      canFilterByRate: true,
      canFilterByViews: false,
    }).hideLowViews,
    undefined,
  );
  assert.equal(
    parseDirectoryFilters({ views: "yes" }, [], both).hideLowViews,
    undefined,
  );
  assert.equal(
    directoryQuery({ sort: "newest", page: 1, hideLowViews: true }),
    "?views=fit",
  );
  assert.equal(
    hasActiveFilters({ sort: "newest", page: 1, hideLowViews: true }),
    true,
  );
});

test("followers: verified counts beat self-reported ranges", () => {
  const selfReported: PlatformListing = {
    platform: "instagram",
    handle: null,
    followerRange: "10k_50k",
    followersUpdatedAt: "2026-11-03T10:00:00Z",
    verified: false,
    verifiedFollowerCount: null,
    verifiedAt: null,
    audience: null,
  };
  assert.equal(followersText(selfReported), "10K–50K followers");
  assert.equal(
    followersSourceText(selfReported),
    "Self-reported, updated 3 Nov 2026",
  );

  const verified: PlatformListing = {
    ...selfReported,
    verified: true,
    verifiedFollowerCount: 12_400,
    verifiedAt: "2026-11-05T23:30:00Z",
  };
  assert.equal(followersText(verified), "12,400 followers");
  // 23:30 UTC is already the 6th in Lagos.
  assert.equal(followersSourceText(verified), "Verified, as of 6 Nov 2026");
});

test("verification: which step a creator sees", () => {
  const now = new Date("2026-11-09T12:00:00Z");
  const request = (
    overrides: Partial<VerificationRequest>,
  ): VerificationRequest => ({
    id: "r1",
    platform: "instagram",
    handle: "bayocooks",
    code: "pitchype-7K3F9Q",
    status: "pending",
    source: "bio_code",
    rejectionReason: null,
    submittedAt: null,
    expiresAt: "2026-11-10T12:00:00Z",
    createdAt: "2026-11-08T12:00:00Z",
    reviewedAt: null,
    followerCountSeen: null,
    ...overrides,
  });
  const view = (requests: VerificationRequest[]) =>
    verificationView(requests, "instagram", "bayocooks", now);

  assert.deepEqual(view([]), { verified: null, step: { kind: "none" } });
  assert.equal(view([request({})]).step.kind, "awaiting_code");
  assert.equal(
    view([request({ expiresAt: "2026-11-09T11:00:00Z" })]).step.kind,
    "none",
    "an unsubmitted code that ran out",
  );
  assert.equal(
    view([request({ submittedAt: "2026-11-09T09:00:00Z" })]).step.kind,
    "in_review",
  );
  assert.equal(view([request({ status: "rejected" })]).step.kind, "rejected");
  assert.deepEqual(
    view([request({ status: "rejected", rejectionReason: "No such account." })])
      .step,
    { kind: "rejected", reason: "No such account." },
  );

  const badge = request({
    id: "r0",
    status: "verified",
    createdAt: "2026-08-01T12:00:00Z",
    reviewedAt: "2026-08-02T12:00:00Z",
    followerCountSeen: 12_400,
  });
  const reverifying = view([badge, request({})]);
  assert.deepEqual(reverifying.verified, {
    followerCount: 12_400,
    verifiedAt: "2026-08-02T12:00:00Z",
    source: "bio_code",
  });
  assert.equal(
    reverifying.step.kind,
    "awaiting_code",
    "re-verifying keeps the badge",
  );

  assert.equal(
    view([badge]).step.kind,
    "none",
    "verified, nothing in progress",
  );
  assert.equal(view([request({ status: "revoked" })]).step.kind, "revoked");

  const otherHandle = verificationView([badge], "instagram", "newname", now);
  assert.equal(otherHandle.verified, null, "a badge belongs to its handle");

  // Signing in with the platform verifies too, and says so.
  const connected = view([{ ...badge, source: "connected" }]);
  assert.deepEqual(connected.verified, {
    followerCount: 12_400,
    verifiedAt: "2026-08-02T12:00:00Z",
    source: "connected",
  });
  assert.equal(CONNECTED_VERIFICATION_TEXT, "Verified by connecting");
});

test("about form: contact details are refused in bios", () => {
  const parsed = parseAboutForm(
    form([
      ["displayName", "Bayo"],
      ["state", "Oyo"],
      ["city", "Ibadan"],
      ["niches", "fashion"],
      ["bio", "Bookings: wa.me/2348031234567"],
    ]),
    NICHES,
  );
  assert.match(
    !parsed.ok ? (parsed.errors.bio ?? "") : "",
    /Remove the WhatsApp link/,
  );
});

test("niches: known, deduplicated, one to three", () => {
  const slugs = ["food", "fashion", "travel", "tech"];
  const form = (...chosen: string[]) => {
    const data = new FormData();
    for (const slug of chosen) data.append("niches", slug);
    return data;
  };
  assert.deepEqual(parseNiches(form("food", "food", "made-up"), slugs), {
    ok: true,
    niches: ["food"],
  });
  assert.deepEqual(parseNiches(form(), slugs), {
    ok: false,
    error: "Choose at least one niche.",
    chosen: [],
  });
  assert.deepEqual(
    parseNiches(form("food", "fashion", "travel", "tech"), slugs),
    {
      ok: false,
      error: "Choose up to 3 niches.",
      chosen: ["food", "fashion", "travel", "tech"],
    },
  );
});

// Portfolio samples -------------------------------------------------------------------

test("a post link is https on the chosen platform's site", () => {
  assert.deepEqual(
    parsePostUrl("instagram", " https://www.instagram.com/p/AbC123/ "),
    {
      ok: true,
      url: "https://www.instagram.com/p/AbC123/",
      platform: "instagram",
    },
  );
  assert.deepEqual(parsePostUrl("youtube", "https://youtu.be/abc"), {
    ok: true,
    url: "https://youtu.be/abc",
    platform: "youtube",
  });
  assert.deepEqual(parsePostUrl("x", "https://twitter.com/a/status/1"), {
    ok: true,
    url: "https://twitter.com/a/status/1",
    platform: "x",
  });
  assert.deepEqual(parsePostUrl("tiktok", "https://vm.tiktok.com/ZM123/"), {
    ok: true,
    url: "https://vm.tiktok.com/ZM123/",
    platform: "tiktok",
  });
  assert.equal(
    parsePostUrl("instagram", "https://www.tiktok.com/@a/video/1").ok,
    false,
  );
  assert.equal(
    parsePostUrl("instagram", "http://www.instagram.com/p/x/").ok,
    false,
  );
  assert.equal(
    parsePostUrl("instagram", "https://evilinstagram.com/p/x").ok,
    false,
  );
  assert.equal(parsePostUrl("instagram", "instagram.com/p/x").ok, false);
});

test("a post link without a platform picks the platform from the link", () => {
  assert.deepEqual(parsePostUrl(null, "https://www.tiktok.com/@a/video/1"), {
    ok: true,
    url: "https://www.tiktok.com/@a/video/1",
    platform: "tiktok",
  });
  assert.equal(parsePostUrl(null, "https://example.com/post").ok, false);
});

test("a blank post link is fine", () => {
  assert.deepEqual(parsePostUrl("instagram", "  "), {
    ok: true,
    url: null,
    platform: "instagram",
  });
});

test("sample form: caption, platform and link", () => {
  const parsed = parseSampleForm(
    form([
      ["caption", "  Thrift haul  "],
      ["platform", ""],
      ["postUrl", "https://www.instagram.com/p/AbC/"],
    ]),
  );
  assert.deepEqual(parsed, {
    ok: true,
    value: {
      caption: "Thrift haul",
      platform: "instagram",
      postUrl: "https://www.instagram.com/p/AbC/",
    },
  });
  assert.deepEqual(parseSampleForm(form([])), {
    ok: true,
    value: { caption: null, platform: null, postUrl: null },
  });
});

test("sample form refuses long captions and contact details", () => {
  const long = parseSampleForm(form([["caption", "a".repeat(141)]]));
  assert.equal(long.ok, false);
  if (!long.ok) assert.match(long.errors.caption ?? "", /140/);

  const phone = parseSampleForm(form([["caption", "Call 0803 123 4567"]]));
  assert.equal(phone.ok, false);
  if (!phone.ok) assert.match(phone.errors.caption ?? "", /phone number/);

  const badLink = parseSampleForm(
    form([
      ["platform", "youtube"],
      ["postUrl", "https://www.instagram.com/p/x/"],
    ]),
  );
  assert.equal(badLink.ok, false);
  if (!badLink.ok) assert.ok(badLink.errors.postUrl);
});

test("directory sort is read from the URL and kept in links", () => {
  const filters = parseDirectoryFilters({ sort: "followers" }, NICHES, {
    canFilterByRate: false,
    canFilterByViews: false,
  });
  assert.equal(filters.sort, "followers");
  assert.equal(directoryQuery(filters), "?sort=followers");

  const fallback = parseDirectoryFilters({ sort: "cheapest" }, NICHES, {
    canFilterByRate: false,
    canFilterByViews: false,
  });
  assert.equal(fallback.sort, "newest");
  assert.equal(directoryQuery(fallback), "");
});
