import assert from "node:assert/strict";
import { test } from "node:test";

import {
  attachmentSummary,
  formatFileSize,
  addDays,
  checkDestinationUrl,
  clickPriceFor,
  type ClickPrice,
  takingApplications,
  closedCampaignText,
  clickWindowEnded,
  deliverableText,
  fittingRatesNear,
  maxClicks,
  lagosToday,
  maxSpend,
  creatorReceivesKobo,
  parseAttachmentLinks,
  parseCampaignForm,
  parseLiveEditForm,
  perClickGuidance,
  problemText,
  campaignGroup,
  placesLeftText,
  placesStatus,
} from "./campaign.ts";

const NICHES = [
  "food-and-drinks",
  "fashion",
  "lifestyle",
  "travel",
  "gaming",
  "sports",
];
const TODAY = "2026-11-09";

function form(entries: [string, string][]) {
  const data = new FormData();
  for (const [name, value] of entries) data.append(name, value);
  return data;
}

const COMPLETE: [string, string][] = [
  ["title", "  Zobo   launch reels "],
  ["brief", "Show our new hibiscus zobo to your followers."],
  ["guidelines", "Tag @brightside, use #ZoboSeason"],
  ["content_style", "storytelling"],
  ["niches", "food-and-drinks"],
  ["niches", "lifestyle"],
  ["where", "states"],
  ["states", "Lagos"],
  ["states", "FCT"],
  ["deliverablePlatform", "instagram"],
  ["deliverableKind", "reel"],
  ["deliverableQuantity", "2"],
  ["deliverablePlatform", "tiktok"],
  ["deliverableKind", "video"],
  ["deliverableQuantity", "1"],
  ["deliverablePlatform", ""],
  ["deliverableKind", ""],
  ["deliverableQuantity", ""],
  ["minFollowers.instagram", "10k_50k"],
  ["minFollowers.tiktok", ""],
  ["verifiedOnly", "on"],
  ["viewsFitOnly", "on"],
  ["price", "₦50,000"],
  ["places", "3"],
  ["applicationsCloseOn", "2026-11-20"],
  ["postFrom", "2026-11-21"],
  ["deliverBy", "2026-11-30"],
];

const without = (name: string) => COMPLETE.filter(([n]) => n !== name);
const replace = (name: string, value: string): [string, string][] => [
  ...without(name),
  [name, value],
];

test("a complete campaign form", () => {
  assert.deepEqual(parseCampaignForm(form(COMPLETE), NICHES, TODAY), {
    ok: true,
    value: {
      title: "Zobo launch reels",
      brief: "Show our new hibiscus zobo to your followers.",
      guidelines: "Tag @brightside, use #ZoboSeason",
      contentStyle: "storytelling",
      niches: ["food-and-drinks", "lifestyle"],
      states: ["Lagos", "FCT"],
      verifiedOnly: true,
      viewsFitOnly: true,
      priceKobo: 5_000_000,
      places: 3,
      applicationsCloseOn: "2026-11-20",
      postFrom: "2026-11-21",
      deliverBy: "2026-11-30",
      platforms: [
        { platform: "instagram", minFollowers: "10k_50k" },
        { platform: "tiktok", minFollowers: null },
      ],
      deliverables: [
        { platform: "instagram", kind: "reel", quantity: 2 },
        { platform: "tiktok", kind: "video", quantity: 1 },
      ],
      paymentModel: "fixed",
      cpcKobo: null,
      destinationUrl: null,
      utmTags: true,
      blockedChannels: [],
      endsOn: null,
      checkpointsEnabled: false,
      checkpointIntervalDays: null,
      checkpointEvidence: [],
      finalRequirements: [],
    },
  });
});

// Pay per click ------------------------------------------------------------------------

const PER_CLICK: [string, string][] = [
  ...COMPLETE.filter(([n]) => n !== "price"),
  ["payment_model", "per_click"],
  ["cpc", "50"],
  ["price", "25,000"],
  ["destination_url", "https://www.konga.com/xmas?ref=a"],
  ["blocked_channels", "whatsapp"],
  ["blocked_channels", "telegram"],
];
const perClickWith = (name: string, value: string | null) => {
  const rest = PER_CLICK.filter(([n]) => n !== name);
  return value === null ? rest : [...rest, [name, value] as [string, string]];
};

test("a per-click campaign form", () => {
  const parsed = parseCampaignForm(
    form([...PER_CLICK, ["utm_tags", "on"]]),
    NICHES,
    TODAY,
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.paymentModel, "per_click");
  assert.equal(parsed.value.cpcKobo, 5_000);
  assert.equal(parsed.value.priceKobo, 2_500_000);
  assert.equal(parsed.value.destinationUrl, "https://www.konga.com/xmas?ref=a");
  assert.deepEqual(parsed.value.blockedChannels, ["whatsapp", "telegram"]);
  assert.equal(parsed.value.utmTags, true);

  const noTags = parseCampaignForm(form(PER_CLICK), NICHES, TODAY);
  assert.equal(noTags.ok && noTags.value.utmTags, false);
});

test("per click: at least ₦50 a click, whole naira", () => {
  for (const cpc of ["49", "50.5", "", "abc"]) {
    const parsed = parseCampaignForm(
      form(perClickWith("cpc", cpc)),
      NICHES,
      TODAY,
    );
    assert.equal(parsed.ok, false, cpc);
    assert.ok(!parsed.ok && parsed.errors.cpc, cpc);
  }
});

const CLICK_PRICES = [
  { niche: null, minKobo: 5_000, suggestedKobo: 10_000 },
  { niche: "lifestyle", minKobo: 10_000, suggestedKobo: 20_000 },
];

test("per click: at least the highest minimum of the chosen niches", () => {
  const low = parseCampaignForm(
    form(perClickWith("cpc", "99")),
    NICHES,
    TODAY,
    CLICK_PRICES,
  );
  assert.ok(!low.ok);
  assert.equal(
    !low.ok && low.errors.cpc,
    "The lowest price per click for your niche is ₦100.",
  );

  const enough = parseCampaignForm(
    form(perClickWith("cpc", "100")),
    NICHES,
    TODAY,
    CLICK_PRICES,
  );
  assert.equal(enough.ok, true);
});

test("per click: needs a niche, which sets the price", () => {
  const parsed = parseCampaignForm(
    form(perClickWith("niches", null)),
    NICHES,
    TODAY,
    CLICK_PRICES,
  );
  assert.equal(
    !parsed.ok && parsed.errors.niches,
    "Choose at least one niche. It sets your price per click.",
  );
});

test("per click: the budget per creator is a whole number of clicks", () => {
  const parsed = parseCampaignForm(
    form(perClickWith("price", "25,020")),
    NICHES,
    TODAY,
  );
  assert.ok(
    !parsed.ok && parsed.errors.price?.includes("whole number of clicks"),
  );
});

test("per click: blocked channels come from the list", () => {
  const parsed = parseCampaignForm(
    form([...PER_CLICK, ["blocked_channels", "signal"]]),
    NICHES,
    TODAY,
  );
  assert.ok(!parsed.ok && parsed.errors.blockedChannels);
});

test("per click: a bad destination is refused", () => {
  const parsed = parseCampaignForm(
    form(perClickWith("destination_url", "http://konga.com")),
    NICHES,
    TODAY,
  );
  assert.ok(!parsed.ok && parsed.errors.destinationUrl);
});

test("content style: optional in the form, but only from the list", () => {
  const withoutStyle = parseCampaignForm(
    form(COMPLETE.filter(([name]) => name !== "content_style")),
    NICHES,
    TODAY,
  );
  assert.equal(withoutStyle.ok, true);
  if (withoutStyle.ok) assert.equal(withoutStyle.value.contentStyle, null);

  const invented = parseCampaignForm(
    form([
      ...COMPLETE.filter(([name]) => name !== "content_style"),
      ["content_style", "vlogs"],
    ]),
    NICHES,
    TODAY,
  );
  assert.equal(invented.ok, false);
  if (!invented.ok) assert.ok(invented.errors.contentStyle);
});

test("fixed price ignores posted per-click fields", () => {
  const parsed = parseCampaignForm(
    form([
      ...COMPLETE,
      ["payment_model", "fixed"],
      ["cpc", "50"],
      ["destination_url", "https://www.konga.com/"],
      ["blocked_channels", "whatsapp"],
    ]),
    NICHES,
    TODAY,
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.paymentModel, "fixed");
  assert.equal(parsed.value.cpcKobo, null);
  // A fixed-price campaign may link to its destination; the per-click
  // fields are still ignored.
  assert.equal(parsed.value.destinationUrl, "https://www.konga.com/");
  assert.deepEqual(parsed.value.blockedChannels, []);
});

test("destination links: https, a real host, no shorteners", () => {
  assert.deepEqual(checkDestinationUrl("https://www.konga.com/xmas?ref=a"), {
    url: "https://www.konga.com/xmas?ref=a",
  });
  for (const bad of [
    "http://konga.com",
    "https://127.0.0.1/x",
    "https://[::1]/x",
    "https://localhost/x",
    "https://konga.com:8443/",
    "https://u:p@konga.com/",
    "javascript:alert(1)",
    "https://bit.ly/abc",
    "https://tinyurl.com/x",
    "https://t.co/x",
    "https://konga.com/" + "a".repeat(2_000),
    "",
  ]) {
    const result = checkDestinationUrl(bad);
    assert.ok("error" in result && result.error.length > 0, bad);
  }
});

test("destination links are stored normalised", () => {
  assert.deepEqual(checkDestinationUrl("https://jumia.com.ng/₦-deals"), {
    url: "https://jumia.com.ng/%E2%82%A6-deals",
  });
  for (const spelling of [
    "HTTPS://konga.com/x",
    "https:konga.com/x",
    "https:\\konga.com/x",
  ]) {
    const result = checkDestinationUrl(spelling);
    assert.ok(
      "url" in result && result.url.startsWith("https://konga.com/"),
      spelling,
    );
  }
});

test("clicks per creator from the budget", () => {
  assert.equal(maxClicks(2_500_000, 5_000), 500);
});

test("rates that fit a budget in whole clicks, nearest a rate that doesn't", () => {
  // ₦10,000: the whole-naira divisors from ₦50 are 50, 80, 100, 125, 200, 250 ...
  assert.deepEqual(fittingRatesNear(1_000_000, 7_000), {
    below: 5_000,
    above: 8_000,
  });
  // A rate that fits is its own nearest on both sides.
  assert.deepEqual(fittingRatesNear(1_000_000, 10_000), {
    below: 10_000,
    above: 10_000,
  });
  // Above every divisor: only a lower rate exists. Below the minimum: only higher.
  assert.deepEqual(fittingRatesNear(1_000_000, 2_000_000), {
    below: 1_000_000,
    above: null,
  });
  assert.deepEqual(fittingRatesNear(1_000_000, 1_000), {
    below: null,
    above: 5_000,
  });
});

test("per-click guidance: the minimum rate on the minimum budget", () => {
  // ₦5,000 at ₦50: 100 clicks, and the ₦500 minimum fee leaves ₦4,500.
  const guidance = perClickGuidance(500_000, 5_000);
  assert.equal(guidance.clicks, 100);
  assert.equal(guidance.takeHomeKobo, 450_000);
  assert.equal(guidance.creatorFeeKobo, 50_000);
  assert.equal(guidance.atMinimum, true);
});

test("per-click guidance: a higher rate needs fewer clicks and is not flagged", () => {
  // ₦25,000 at ₦100: 250 clicks; the 5% fee is ₦1,250.
  const guidance = perClickGuidance(2_500_000, 10_000);
  assert.equal(guidance.clicks, 250);
  assert.equal(guidance.takeHomeKobo, 2_375_000);
  assert.equal(guidance.creatorFeeKobo, 125_000);
  assert.equal(guidance.atMinimum, false);
});

test("per-click guidance: take-home and fee always add up to the budget", () => {
  for (const budget of [500_000, 1_234_500, 2_500_000, 99_999_900]) {
    const guidance = perClickGuidance(budget, 5_000);
    assert.equal(guidance.takeHomeKobo + guidance.creatorFeeKobo, budget);
  }
});

test("anywhere in Nigeria ignores ticked states", () => {
  const parsed = parseCampaignForm(
    form(replace("where", "anywhere")),
    NICHES,
    TODAY,
  );
  assert.equal(parsed.ok && parsed.value.states.length, 0);
});

test("deliverables: types must exist on the platform", () => {
  const xStory = parseCampaignForm(
    form([
      ...COMPLETE.filter(([n]) => !n.startsWith("deliverable")),
      ["deliverablePlatform", "x"],
      ["deliverableKind", "story"],
      ["deliverableQuantity", "1"],
    ]),
    NICHES,
    TODAY,
  );
  assert.equal(xStory.ok, false);
  assert.ok(!xStory.ok && xStory.errors.deliverables);

  const none = parseCampaignForm(
    form(COMPLETE.filter(([n]) => !n.startsWith("deliverable"))),
    NICHES,
    TODAY,
  );
  assert.equal(
    !none.ok && none.errors.deliverables,
    "Add at least one thing for creators to post.",
  );
});

test("price: whole naira, at least ₦5,000", () => {
  for (const [price, ok] of [
    ["5000", true],
    ["4,999", false],
    ["50000.50", false],
    ["", false],
  ] as const) {
    assert.equal(
      parseCampaignForm(form(replace("price", price)), NICHES, TODAY).ok,
      ok,
      price,
    );
  }
});

test("dates: not in the past, deliver-by after the deadline, post-from inside", () => {
  const past = parseCampaignForm(
    form(replace("applicationsCloseOn", "2026-11-08")),
    NICHES,
    TODAY,
  );
  assert.ok(!past.ok && past.errors.applicationsCloseOn);

  const early = parseCampaignForm(
    form(replace("deliverBy", "2026-11-19")),
    NICHES,
    TODAY,
  );
  assert.ok(!early.ok && early.errors.deliverBy);

  const late = parseCampaignForm(
    form(replace("postFrom", "2026-12-01")),
    NICHES,
    TODAY,
  );
  assert.ok(!late.ok && late.errors.postFrom);

  const noPostFrom = parseCampaignForm(
    form(replace("postFrom", "")),
    NICHES,
    TODAY,
  );
  assert.equal(noPostFrom.ok && noPostFrom.value.postFrom, null);
});

test("contact details are refused in briefs", () => {
  const parsed = parseCampaignForm(
    form(replace("brief", "Interested? WhatsApp 0803 123 4567 to join.")),
    NICHES,
    TODAY,
  );
  assert.match(
    !parsed.ok ? (parsed.errors.brief ?? "") : "",
    /Remove the phone number/,
  );
});

test("niches: up to five, from the list", () => {
  const six = parseCampaignForm(
    form([
      ...without("niches"),
      ...NICHES.map((n): [string, string] => ["niches", n]),
    ]),
    NICHES,
    TODAY,
  );
  assert.ok(!six.ok && six.errors.niches);
});

test("live edits: deadlines only move later", () => {
  const current = {
    applicationsCloseOn: "2026-11-20",
    deliverBy: "2026-11-30",
  };
  const base: [string, string][] = [
    ["title", "Zobo launch reels"],
    ["brief", "Show our new hibiscus zobo to your followers."],
    ["places", "4"],
  ];
  const later = parseLiveEditForm(
    form([
      ...base,
      ["applicationsCloseOn", "2026-11-25"],
      ["deliverBy", "2026-12-05"],
    ]),
    current,
  );
  assert.equal(later.ok, true);

  const earlier = parseLiveEditForm(
    form([
      ...base,
      ["applicationsCloseOn", "2026-11-19"],
      ["deliverBy", "2026-11-30"],
    ]),
    current,
  );
  assert.ok(!earlier.ok && earlier.errors.applicationsCloseOn);
});

test("money: maximum spend and what a creator receives", () => {
  // ₦50,000 x 3 places, each with a ₦2,500 fee.
  assert.deepEqual(maxSpend(5_000_000, 3), {
    feePerCreatorKobo: 250_000,
    perCreatorKobo: 5_250_000,
    totalKobo: 15_750_000,
  });
  // At the ₦5,000 minimum the ₦500 minimum fee applies.
  assert.equal(maxSpend(500_000, 1).feePerCreatorKobo, 50_000);
  assert.equal(creatorReceivesKobo(5_000_000), 4_750_000);
});

test("deliverables and problems read as plain sentences", () => {
  assert.equal(
    deliverableText({ platform: "instagram", kind: "reel", quantity: 2 }),
    "2 Instagram reels",
  );
  assert.equal(
    deliverableText({ platform: "youtube", kind: "short", quantity: 1 }),
    "1 YouTube Short",
  );
  const campaign = {
    nicheNames: ["Food and drinks", "Lifestyle"],
    states: ["Lagos", "FCT"] as const,
  };
  assert.equal(
    problemText(
      { code: "followers", platform: "instagram", minFollowers: "10k_50k" },
      { ...campaign, states: [...campaign.states] },
    ),
    "Needs 10K or more Instagram followers.",
  );
  assert.equal(
    problemText(
      { code: "niche" },
      { ...campaign, states: [...campaign.states] },
    ),
    "For food and drinks or lifestyle creators.",
  );
  assert.equal(
    problemText(
      { code: "state" },
      { ...campaign, states: [...campaign.states] },
    ),
    "For creators in Lagos or FCT (Abuja).",
  );
  assert.equal(
    problemText(
      { code: "low_views", platform: "tiktok" },
      { ...campaign, states: [...campaign.states] },
    ),
    "Your recent TikTok views are low for your audience size.",
  );
});

test("the views-fit switch is off unless ticked", () => {
  const parsed = parseCampaignForm(
    form(without("viewsFitOnly")),
    NICHES,
    TODAY,
  );
  assert.ok(parsed.ok);
  assert.equal(parsed.value.viewsFitOnly, false);
});

test("dates in Lagos", () => {
  // 23:30 UTC on the 9th is already the 10th in Lagos (UTC+1).
  assert.equal(lagosToday(new Date("2026-11-09T23:30:00Z")), "2026-11-10");
  assert.equal(addDays("2026-12-30", 3), "2027-01-02");
});

test("every campaign status sits in one tab of the business's list", () => {
  assert.equal(campaignGroup("draft"), "drafts");
  assert.equal(campaignGroup("pending_review"), "drafts");
  assert.equal(campaignGroup("open"), "live");
  assert.equal(campaignGroup("paused"), "live");
  assert.equal(campaignGroup("in_progress"), "live");
  assert.equal(campaignGroup("closed"), "ended");
  assert.equal(campaignGroup("completed"), "ended");
  assert.equal(campaignGroup("cancelled"), "ended");
});

test("a campaign says how many places are filled and how many it still needs", () => {
  assert.deepEqual(placesStatus(3, 1), {
    left: 2,
    filled: "1 of 3 filled",
    needed: "2 still needed",
  });
  assert.deepEqual(placesStatus(3, 0), {
    left: 3,
    filled: "0 of 3 filled",
    needed: "3 still needed",
  });
  assert.equal(placesStatus(3, 3).needed, "All places filled");
  // More held than places (places can't be cut below held, but never go negative).
  assert.equal(placesStatus(2, 3).left, 0);
});

test("creators read how many places are left", () => {
  assert.equal(placesLeftText(3, 1), "2 of 3 places left");
  assert.equal(placesLeftText(3, 2), "1 of 3 places left");
  assert.equal(placesLeftText(3, 3), "All places filled");
  // Nothing taken, or the database didn't say: how many creators are wanted.
  assert.equal(placesLeftText(3, 0), "3 creators");
  assert.equal(placesLeftText(1, null), "1 creator");
});

test("a per-click campaign's clicks stop at midnight Lagos after the end date", () => {
  assert.equal(
    clickWindowEnded("2026-12-24", new Date("2026-12-24T22:59:59Z")),
    false,
  );
  assert.equal(
    clickWindowEnded("2026-12-24", new Date("2026-12-24T23:00:00Z")),
    true,
  );
});

// Timeline, checkpoints and final requirements ---------------------------------------------

const TIMELINE: [string, string][] = [
  ...replace("postFrom", "2026-11-21"),
  ["endsOn", "2026-12-10"],
];
const timelineWith = (extra: [string, string][]) =>
  form([...TIMELINE, ...extra]);

test("a campaign with an end date and nothing else keeps checkpoints off", () => {
  const parsed = parseCampaignForm(form(TIMELINE), NICHES, TODAY);
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.equal(parsed.value.endsOn, "2026-12-10");
  assert.equal(parsed.value.checkpointsEnabled, false);
  assert.equal(parsed.value.checkpointIntervalDays, null);
  assert.deepEqual(parsed.value.checkpointEvidence, []);
});

test("the end date can't be before final delivery", () => {
  const parsed = parseCampaignForm(
    form([...replace("postFrom", "2026-11-21"), ["endsOn", "2026-11-29"]]),
    NICHES,
    TODAY,
  );
  assert.ok(!parsed.ok && parsed.errors.endsOn);
});

test("weekly checkpoints with the evidence they need", () => {
  const parsed = parseCampaignForm(
    timelineWith([
      ["checkpointsEnabled", "on"],
      ["checkpointFrequency", "7"],
      ["checkpointEvidence", "progress_update"],
      ["checkpointEvidence", "analytics"],
      ["checkpointEvidence", "selfie"],
      ["finalRequirements", "final_report"],
    ]),
    NICHES,
    TODAY,
  );
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.equal(parsed.value.checkpointsEnabled, true);
  assert.equal(parsed.value.checkpointIntervalDays, 7);
  assert.deepEqual(parsed.value.checkpointEvidence, [
    "progress_update",
    "analytics",
  ]);
  assert.deepEqual(parsed.value.finalRequirements, ["final_report"]);
});

test("a custom checkpoint interval is 2 to 30 days", () => {
  const custom = (days: string) =>
    parseCampaignForm(
      timelineWith([
        ["checkpointsEnabled", "on"],
        ["checkpointFrequency", "custom"],
        ["checkpointCustomDays", days],
        ["checkpointEvidence", "progress_update"],
      ]),
      NICHES,
      TODAY,
    );
  const four = custom("4");
  assert.ok(four.ok && four.value.checkpointIntervalDays === 4);
  for (const bad of ["1", "31", "2.5", "", "abc"]) {
    const parsed = custom(bad);
    assert.ok(!parsed.ok && parsed.errors.checkpointInterval, bad);
  }
});

test("checkpoints need evidence, a start date and room before final delivery", () => {
  const on: [string, string][] = [
    ["checkpointsEnabled", "on"],
    ["checkpointFrequency", "7"],
    ["checkpointEvidence", "progress_update"],
  ];
  const noEvidence = parseCampaignForm(
    timelineWith(on.filter(([n]) => n !== "checkpointEvidence")),
    NICHES,
    TODAY,
  );
  assert.ok(!noEvidence.ok && noEvidence.errors.checkpointEvidence);

  const noStart = parseCampaignForm(
    form([...replace("postFrom", ""), ["endsOn", "2026-12-10"], ...on]),
    NICHES,
    TODAY,
  );
  assert.ok(!noStart.ok && noStart.errors.postFrom);

  // Start 21 Nov, final delivery 30 Nov: the first weekly checkpoint (28 Nov) fits;
  // a 14-day one (5 Dec) does not.
  const noRoom = parseCampaignForm(
    timelineWith([
      ["checkpointsEnabled", "on"],
      ["checkpointFrequency", "14"],
      ["checkpointEvidence", "progress_update"],
    ]),
    NICHES,
    TODAY,
  );
  assert.ok(!noRoom.ok && noRoom.errors.checkpointInterval);
});

test("checkpoint settings are dropped when the switch is off", () => {
  const parsed = parseCampaignForm(
    timelineWith([
      ["checkpointFrequency", "7"],
      ["checkpointEvidence", "progress_update"],
    ]),
    NICHES,
    TODAY,
  );
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.equal(parsed.value.checkpointsEnabled, false);
  assert.equal(parsed.value.checkpointIntervalDays, null);
  assert.deepEqual(parsed.value.checkpointEvidence, []);
});

test("a pay-per-click campaign has no final requirements", () => {
  const parsed = parseCampaignForm(
    form([...PER_CLICK, ["finalRequirements", "final_report"]]),
    NICHES,
    TODAY,
  );
  assert.ok(!parsed.ok && parsed.errors.finalRequirements);
  const without = parseCampaignForm(form(PER_CLICK), NICHES, TODAY);
  assert.ok(without.ok && without.value.finalRequirements.length === 0);
});

test("a live edit can move the end date later but not earlier", () => {
  const current = {
    applicationsCloseOn: "2026-11-20",
    deliverBy: "2026-11-30",
    endsOn: "2026-12-10" as string | null,
  };
  const edit = (entries: [string, string][]) =>
    parseLiveEditForm(
      form([
        ["title", "Zobo launch reels"],
        ["brief", "Show our new hibiscus zobo to your followers."],
        ["places", "3"],
        ["applicationsCloseOn", "2026-11-20"],
        ["deliverBy", "2026-11-30"],
        ...entries,
      ]),
      current,
    );
  const later = edit([["endsOn", "2026-12-20"]]);
  assert.ok(later.ok && later.value.endsOn === "2026-12-20");
  const earlier = edit([["endsOn", "2026-12-05"]]);
  assert.ok(!earlier.ok && earlier.errors.endsOn);
  const untouched = edit([]);
  assert.ok(untouched.ok && untouched.value.endsOn === undefined);
  const pushed = parseLiveEditForm(
    form([
      ["title", "Zobo launch reels"],
      ["brief", "Show our new hibiscus zobo to your followers."],
      ["places", "3"],
      ["applicationsCloseOn", "2026-11-20"],
      ["deliverBy", "2026-12-15"],
    ]),
    current,
  );
  assert.ok(!pushed.ok && pushed.errors.endsOn);
});

function linkForm(rows: [string, string][]): FormData {
  const form = new FormData();
  for (const [url, label] of rows) {
    form.append("attachmentUrl", url);
    form.append("attachmentLabel", label);
  }
  return form;
}

test("attachment links: accepts allowed hosts and keeps the label", () => {
  const result = parseAttachmentLinks(
    linkForm([
      ["https://drive.google.com/file/d/abc/view", " Promo video "],
      ["https://www.youtube.com/watch?v=x", ""],
      ["https://m.facebook.com/page/posts/1", "Our page"],
    ]),
  );
  assert.deepEqual(result, {
    ok: true,
    links: [
      { url: "https://drive.google.com/file/d/abc/view", label: "Promo video" },
      { url: "https://www.youtube.com/watch?v=x", label: null },
      { url: "https://m.facebook.com/page/posts/1", label: "Our page" },
    ],
  });
});

test("attachment links: refuses insecure, off-list and look-alike hosts", () => {
  const cases: [string, string][] = [
    ["http://drive.google.com/x", "Use a secure link, starting with https://"],
    [
      "https://wa.me/2348012345678",
      "Use a link from Google Drive, Dropbox, YouTube or a similar site.",
    ],
    [
      "https://t.me/x",
      "Use a link from Google Drive, Dropbox, YouTube or a similar site.",
    ],
    [
      "https://evil-drive.google.com.attacker.io/x",
      "Use a link from Google Drive, Dropbox, YouTube or a similar site.",
    ],
    [
      "https://drive.google.com.evil.io/",
      "Use a link from Google Drive, Dropbox, YouTube or a similar site.",
    ],
    [
      "https://notdropbox.com/x",
      "Use a link from Google Drive, Dropbox, YouTube or a similar site.",
    ],
    ["not a link", "Enter a full link, starting with https://"],
  ];
  for (const [url, error] of cases) {
    assert.deepEqual(
      parseAttachmentLinks(linkForm([[url, ""]])),
      { ok: false, error },
      url,
    );
  }
});

test("attachment links: refuses long links, long or contact-detail labels", () => {
  const long = `https://drive.google.com/${"a".repeat(480)}`;
  assert.ok(!parseAttachmentLinks(linkForm([[long, ""]])).ok);
  const longLabel = parseAttachmentLinks(
    linkForm([["https://drive.google.com/x", "a".repeat(61)]]),
  );
  assert.ok(!longLabel.ok);
  const phone = parseAttachmentLinks(
    linkForm([["https://drive.google.com/x", "Call me on 08012345678"]]),
  );
  assert.ok(!phone.ok && /Remove the/.test(phone.error));
});

test("attachment links: ignores empty rows and allows at most 5", () => {
  const ok = parseAttachmentLinks(
    linkForm([
      ["", "orphan label"],
      ["  ", ""],
      ["https://vimeo.com/1", ""],
    ]),
  );
  assert.ok(ok.ok && ok.links.length === 1);
  const rows: [string, string][] = [1, 2, 3, 4, 5, 6].map((n) => [
    `https://vimeo.com/${n}`,
    "",
  ]);
  assert.deepEqual(parseAttachmentLinks(linkForm(rows)), {
    ok: false,
    error: "Add up to 5 links.",
  });
  assert.ok(parseAttachmentLinks(linkForm(rows.slice(0, 5))).ok);
});

test("attachment summary: counts in words, empty when nothing is attached", () => {
  assert.equal(attachmentSummary({ pdf: 0, images: 0, links: 0 }), "");
  assert.equal(
    attachmentSummary({ pdf: 1, images: 2, links: 1 }),
    "1 PDF, 2 images, 1 link",
  );
  assert.equal(
    attachmentSummary({ pdf: 0, images: 1, links: 3 }),
    "1 image, 3 links",
  );
});

test("file size: KB under a megabyte, one decimal MB above", () => {
  assert.equal(formatFileSize(200), "1 KB");
  assert.equal(formatFileSize(655_360), "640 KB");
  assert.equal(formatFileSize(1_887_437), "1.8 MB");
  assert.equal(formatFileSize(5_242_880), "5.0 MB");
});

test("attachment summary names a banner and a video, and stays the same without them", () => {
  assert.equal(
    attachmentSummary({ pdf: 1, images: 2, links: 1, banners: 1, videos: 1 }),
    "1 banner, 1 video, 1 PDF, 2 images, 1 link",
  );
  assert.equal(
    attachmentSummary({ pdf: 0, images: 0, links: 0, banners: 0, videos: 1 }),
    "1 video",
  );
});

// Click prices by niche ----------------------------------------------------------------

const NICHE_PRICES: ClickPrice[] = [
  { niche: null, minKobo: 5_000, suggestedKobo: 10_000 },
  { niche: "finance-and-business", minKobo: 10_000, suggestedKobo: 20_000 },
  { niche: "tech-and-gadgets", minKobo: 8_000, suggestedKobo: 25_000 },
];

test("no niche, or a niche without its own price, uses the general one", () => {
  assert.deepEqual(clickPriceFor(NICHE_PRICES, []), {
    minKobo: 5_000,
    suggestedKobo: 10_000,
    minNiche: null,
  });
  assert.deepEqual(clickPriceFor(NICHE_PRICES, ["fashion"]), {
    minKobo: 5_000,
    suggestedKobo: 10_000,
    minNiche: "fashion",
  });
});

test("several niches: the highest minimum and the highest suggestion", () => {
  assert.deepEqual(
    clickPriceFor(NICHE_PRICES, [
      "fashion",
      "tech-and-gadgets",
      "finance-and-business",
    ]),
    {
      minKobo: 10_000,
      suggestedKobo: 25_000,
      minNiche: "finance-and-business",
    },
  );
});

test("a niche's own price replaces the general one, even when lower", () => {
  const cheap: ClickPrice[] = [
    { niche: null, minKobo: 20_000, suggestedKobo: 30_000 },
    { niche: "fashion", minKobo: 5_000, suggestedKobo: 6_000 },
  ];
  assert.deepEqual(clickPriceFor(cheap, ["fashion"]), {
    minKobo: 5_000,
    suggestedKobo: 6_000,
    minNiche: "fashion",
  });
});

test("with no prices at all, the floor of ₦50", () => {
  assert.deepEqual(clickPriceFor([], ["fashion"]), {
    minKobo: 5_000,
    suggestedKobo: 5_000,
    minNiche: "fashion",
  });
});

// Closed to applications ---------------------------------------------------------------

test("a campaign takes applications only while open, up to its closing day", () => {
  assert.equal(takingApplications("open", "2026-12-26", "2026-12-26"), true);
  assert.equal(takingApplications("open", "2026-12-25", "2026-12-26"), false);
  for (const status of ["paused", "closed", "completed", "cancelled"]) {
    assert.equal(
      takingApplications(status, "2027-01-30", "2026-12-26"),
      false,
      status,
    );
  }
});

test("why it isn't taking applications, in words", () => {
  assert.equal(
    closedCampaignText("paused"),
    "The business has paused it for now.",
  );
  assert.equal(closedCampaignText("completed"), "This campaign has finished.");
  // Closed by the business, or past its closing day while still "open".
  for (const status of ["closed", "open"]) {
    assert.equal(
      closedCampaignText(status),
      "Applications have closed.",
      status,
    );
  }
});
