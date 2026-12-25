import assert from "node:assert/strict";
import { test } from "node:test";

import { ATTACHMENT_LINK_HOSTS } from "./campaign.ts";
import {
  UGC_DELIVERABLE_HOSTS,
  UGC_LANGUAGES,
  UGC_RIGHTS,
  UGC_RIGHTS_MONTHS,
  POST_PLATFORMS,
  checkDeliverableLinks,
  checkLivePostLinks,
  checkUgcFinalLinks,
  ugcSubmissionPlan,
  deliverableLinkView,
  deliverablePreview,
  licenceWindow,
  parseSampleLinks,
  parseUgcForm,
  perDeliverableKobo,
  postPlatformHosts,
  rightsSummary,
  ugcContentLine,
} from "./ugc.ts";

const TODAY = "2026-12-19";

const COMPLETE: [string, string][] = [
  ["title", "  Unboxing videos  for Zuri bags "],
  ["brief", "We want short, honest videos of creators using the Zuri tote."],
  ["guidelines", ""],
  ["niches", "fashion"],
  ["where", "anywhere"],
  ["price", "₦45,000"],
  ["places", "4"],
  ["applicationsCloseOn", "2026-12-30"],
  ["deliverBy", "2027-01-20"],
  ["content_style", "product_demo"],
  ["product", "Zuri tote bag"],
  ["objective", "Show the bag in daily use"],
  ["content_format", "video"],
  ["usage_platforms", "instagram"],
  ["usage_platforms", "tiktok"],
  ["max_video_seconds", "45"],
  ["deliverables_per_creator", "3"],
  ["talking_points", "Fits a laptop"],
  ["talking_points", "Water resistant"],
  ["dos", "Show it outdoors"],
  ["donts", "Don't compare with other brands"],
  ["script_mode", "optional"],
  ["languages", "english"],
  ["languages", "pidgin"],
  ["equipment_note", "A phone is fine"],
  ["rights_organic_social", "on"],
  ["rights_paid_ads", "on"],
  ["rights_months", "12"],
  ["rights_territory", "nigeria"],
];

const form = (entries: [string, string][]) => {
  const data = new FormData();
  for (const [name, value] of entries) data.append(name, value);
  return data;
};
const without = (...names: string[]) =>
  COMPLETE.filter(([n]) => !names.includes(n));
const replace = (name: string, value: string): [string, string][] => [
  ...without(name),
  [name, value],
];
const errorsOf = (entries: [string, string][]) => {
  const parsed = parseUgcForm(form(entries), TODAY);
  assert.equal(parsed.ok, false);
  return parsed.ok ? {} : parsed.errors;
};

test("a complete UGC form maps onto the database keys", () => {
  assert.deepEqual(parseUgcForm(form(COMPLETE), TODAY), {
    ok: true,
    value: {
      shared: {
        title: "Unboxing videos for Zuri bags",
        brief: "We want short, honest videos of creators using the Zuri tote.",
        guidelines: null,
        niches: ["fashion"],
        states: [],
        price_kobo: 4_500_000,
        places: 4,
        applications_close_on: "2026-12-30",
        deliver_by: "2027-01-20",
        content_style: "product_demo",
      },
      terms: {
        product: "Zuri tote bag",
        objective: "Show the bag in daily use",
        content_format: "video",
        usage_platforms: ["instagram", "tiktok"],
        max_video_seconds: 45,
        deliverables_per_creator: 3,
        talking_points: ["Fits a laptop", "Water resistant"],
        dos: ["Show it outdoors"],
        donts: ["Don't compare with other brands"],
        script_mode: "optional",
        script: null,
        languages: ["english", "pidgin"],
        equipment_note: "A phone is fine",
        samples_required: true,
        rights_organic_social: true,
        rights_paid_ads: true,
        rights_website: false,
        rights_product_pages: false,
        rights_email: false,
        rights_repost_by_others: false,
        rights_portfolio: true,
        rights_months: 12,
        rights_territory: "nigeria",
        post_on: [],
      },
    },
  });
});

test("a price below the minimum gets the existing price message", () => {
  const errors = errorsOf(replace("price", "4,999"));
  assert.equal(errors.price, "The lowest price is ₦5,000.");
});

test("places run from 1 to 500", () => {
  assert.ok(errorsOf(replace("places", "0")).places);
  assert.ok(errorsOf(replace("places", "501")).places);
  assert.ok(errorsOf(replace("places", "")).places);
});

test("states are required when the campaign is limited to states", () => {
  assert.ok(errorsOf(replace("where", "states")).states);
  const parsed = parseUgcForm(
    form([...replace("where", "states"), ["states", "Lagos"]]),
    TODAY,
  );
  assert.ok(parsed.ok && parsed.value.shared.states.length === 1);
});

test("dates follow the influencer form's rules", () => {
  assert.ok(
    errorsOf(replace("applicationsCloseOn", "2026-12-18")).applicationsCloseOn,
  );
  assert.ok(errorsOf(replace("applicationsCloseOn", "")).applicationsCloseOn);
  assert.ok(errorsOf(replace("deliverBy", "2026-12-29")).deliverBy);
  assert.ok(errorsOf(replace("deliverBy", "")).deliverBy);
  assert.ok(parseUgcForm(form(replace("deliverBy", "2026-12-30")), TODAY).ok);
});

test("rights_months accepts 3, 6, 12 and 24, and 'none' means no end date", () => {
  for (const months of UGC_RIGHTS_MONTHS) {
    const parsed = parseUgcForm(
      form(replace("rights_months", String(months))),
      TODAY,
    );
    assert.ok(parsed.ok && parsed.value.terms.rights_months === months);
  }
  const forever = parseUgcForm(form(replace("rights_months", "none")), TODAY);
  assert.ok(forever.ok && forever.value.terms.rights_months === null);
  assert.ok(errorsOf(replace("rights_months", "5")).rights_months);
  assert.ok(errorsOf(without("rights_months")).rights_months);
});

test("territory must be one of the three", () => {
  assert.ok(errorsOf(replace("rights_territory", "mars")).rights_territory);
  assert.ok(errorsOf(without("rights_territory")).rights_territory);
});

test("at least one of the five usage rights must be ticked", () => {
  const none = without("rights_organic_social", "rights_paid_ads");
  assert.ok(errorsOf(none).rights);
  // Reposting and portfolio are extras: they don't count.
  assert.ok(errorsOf([...none, ["rights_repost_by_others", "on"]]).rights);
  const ok = parseUgcForm(form([...none, ["rights_email", "on"]]), TODAY);
  assert.ok(ok.ok && ok.value.terms.rights_email === true);
});

test("portfolio and samples default to yes and turn off with 'no'", () => {
  const off = parseUgcForm(
    form([
      ...COMPLETE,
      ["rights_portfolio", "no"],
      ["samples_required", "no"],
      ["rights_repost_by_others", "on"],
    ]),
    TODAY,
  );
  assert.ok(off.ok);
  assert.equal(off.ok && off.value.terms.rights_portfolio, false);
  assert.equal(off.ok && off.value.terms.samples_required, false);
  assert.equal(off.ok && off.value.terms.rights_repost_by_others, true);
});

test("rightsSummary words the ticked rights, then duration and territory", () => {
  const base = {
    rights_organic_social: true,
    rights_paid_ads: true,
    rights_website: false,
    rights_product_pages: false,
    rights_email: false,
    rights_repost_by_others: false,
    rights_portfolio: true,
    rights_months: 12,
    rights_territory: "nigeria",
  } as const;
  assert.deepEqual(rightsSummary(base), [
    "Organic social posts",
    "Paid ads",
    "For 12 months",
    "Nigeria",
  ]);
  assert.deepEqual(rightsSummary({ ...base, rights_months: null }), [
    "Organic social posts",
    "Paid ads",
    "No end date",
    "Nigeria",
  ]);
  assert.deepEqual(
    rightsSummary({
      ...base,
      rights_paid_ads: false,
      rights_website: true,
      rights_product_pages: true,
      rights_email: true,
      rights_repost_by_others: true,
      rights_months: 3,
      rights_territory: "worldwide",
    }),
    [
      "Organic social posts",
      "Website",
      "Product pages",
      "Email",
      "Reposting by other creators",
      "For 3 months",
      "Worldwide",
    ],
  );
});

test("the five usage rights keep their labels", () => {
  assert.deepEqual(
    UGC_RIGHTS.map((r) => r.label),
    ["Organic social posts", "Paid ads", "Website", "Product pages", "Email"],
  );
});

test("contact details are refused in every free-text field", () => {
  const phone = "call me on 0803 123 4567";
  for (const field of [
    "title",
    "brief",
    "guidelines",
    "product",
    "objective",
    "equipment_note",
  ]) {
    const entries =
      field === "guidelines" || field === "equipment_note"
        ? replace(field, `Please ${phone}`)
        : replace(field, `Great ${field} ${phone}`);
    assert.ok(errorsOf(entries)[field], `${field} should be refused`);
  }
  assert.ok(errorsOf(replace("talking_points", phone)).talking_points);
  assert.ok(errorsOf([...COMPLETE, ["dos", phone]]).dos);
  assert.ok(errorsOf([...COMPLETE, ["donts", "chat on wa.me/234803"]]).donts);
  assert.ok(
    errorsOf([...replace("script_mode", "provided"), ["script", phone]]).script,
  );
});

test("talking points: at most 8, each 1 to 200 characters, trimmed", () => {
  const eight = Array.from(
    { length: 8 },
    (_, i) => ["dos", `Point ${i}`] as [string, string],
  );
  const ok = parseUgcForm(form([...without("dos"), ...eight]), TODAY);
  assert.ok(ok.ok && ok.value.terms.dos.length === 8);
  assert.ok(errorsOf([...without("dos"), ...eight, ["dos", "Ninth"]]).dos);

  const exact = parseUgcForm(
    form([
      ...without("talking_points"),
      ["talking_points", `  ${"a".repeat(200)}  `],
    ]),
    TODAY,
  );
  assert.ok(
    exact.ok && exact.value.terms.talking_points[0] === "a".repeat(200),
  );
  assert.ok(
    errorsOf([
      ...without("talking_points"),
      ["talking_points", "a".repeat(201)],
    ]).talking_points,
  );
});

test("a whitespace-only point is refused, an untouched empty row is skipped", () => {
  assert.ok(errorsOf([...COMPLETE, ["talking_points", "   "]]).talking_points);
  const parsed = parseUgcForm(
    form([...COMPLETE, ["talking_points", ""]]),
    TODAY,
  );
  assert.ok(parsed.ok && parsed.value.terms.talking_points.length === 2);
});

test("lists are optional and default to empty", () => {
  const parsed = parseUgcForm(
    form(
      without(
        "talking_points",
        "dos",
        "donts",
        "languages",
        "usage_platforms",
        "equipment_note",
        "max_video_seconds",
        "niches",
      ),
    ),
    TODAY,
  );
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.value.terms.talking_points, []);
  assert.deepEqual(parsed.value.terms.languages, []);
  assert.deepEqual(parsed.value.terms.usage_platforms, []);
  assert.equal(parsed.value.terms.equipment_note, null);
  assert.equal(parsed.value.terms.max_video_seconds, null);
  assert.deepEqual(parsed.value.shared.niches, []);
});

// Publishing refuses a campaign without one, so saving does too.
test("a kind of content has to be chosen", () => {
  assert.equal(
    errorsOf(without("content_style")).content_style,
    "Choose the kind of content you want.",
  );
});

test("script modes", () => {
  assert.ok(errorsOf(replace("script_mode", "provided")).script);
  assert.ok(
    errorsOf([...replace("script_mode", "provided"), ["script", "   "]]).script,
  );
  assert.ok(
    errorsOf([
      ...replace("script_mode", "provided"),
      ["script", "x".repeat(2001)],
    ]).script,
  );
  const provided = parseUgcForm(
    form([...replace("script_mode", "provided"), ["script", "  Say hello.  "]]),
    TODAY,
  );
  assert.ok(provided.ok && provided.value.terms.script === "Say hello.");
  // A script left over from a mode that has none is dropped.
  const stray = parseUgcForm(
    form([...COMPLETE, ["script", "Left over"]]),
    TODAY,
  );
  assert.ok(stray.ok && stray.value.terms.script === null);
  assert.ok(errorsOf(replace("script_mode", "magic")).script_mode);
  assert.ok(errorsOf(without("script_mode")).script_mode);
});

test("languages: only known ones, no repeats, at most 5", () => {
  const six = UGC_LANGUAGES.slice(0, 6).map(
    (l) => ["languages", l.value] as [string, string],
  );
  assert.ok(errorsOf([...without("languages"), ...six]).languages);
  const five = six.slice(0, 5);
  assert.ok(parseUgcForm(form([...without("languages"), ...five]), TODAY).ok);
  assert.ok(
    errorsOf([...without("languages"), ["languages", "klingon"]]).languages,
  );
  const repeated = parseUgcForm(
    form([
      ...without("languages"),
      ["languages", "igbo"],
      ["languages", "igbo"],
    ]),
    TODAY,
  );
  assert.ok(repeated.ok && repeated.value.terms.languages.length === 1);
});

test("product, objective, format and deliverables per creator", () => {
  assert.ok(errorsOf(replace("product", "x")).product);
  assert.ok(errorsOf(replace("product", "p".repeat(201))).product);
  assert.ok(errorsOf(replace("objective", "")).objective);
  assert.ok(errorsOf(replace("objective", "o".repeat(301))).objective);
  assert.ok(errorsOf(replace("content_format", "podcast")).content_format);
  assert.ok(
    errorsOf(replace("deliverables_per_creator", "0")).deliverables_per_creator,
  );
  assert.ok(
    errorsOf(replace("deliverables_per_creator", "11"))
      .deliverables_per_creator,
  );
  assert.ok(
    errorsOf(replace("deliverables_per_creator", "2.5"))
      .deliverables_per_creator,
  );
  assert.ok(errorsOf(replace("max_video_seconds", "4")).max_video_seconds);
  assert.ok(errorsOf(replace("max_video_seconds", "601")).max_video_seconds);
  assert.ok(
    errorsOf(replace("equipment_note", "e".repeat(301))).equipment_note,
  );
});

test("a length for images or carousels is dropped", () => {
  const parsed = parseUgcForm(form(replace("content_format", "image")), TODAY);
  assert.ok(parsed.ok && parsed.value.terms.max_video_seconds === null);
});

test("usage platforms: only known ones, at most 6", () => {
  assert.ok(
    errorsOf([...COMPLETE, ["usage_platforms", "myspace"]]).usage_platforms,
  );
});

test("checkDeliverableLinks accepts allowed hosts and subdomains", () => {
  assert.deepEqual(
    checkDeliverableLinks(
      ["https://youtu.be/x", "https://drive.google.com/file/d/1"],
      2,
    ),
    {
      ok: true,
      links: ["https://youtu.be/x", "https://drive.google.com/file/d/1"],
    },
  );
  const sub = checkDeliverableLinks(
    [
      "  https://www.youtube.com/watch?v=1 ",
      "https://abc.sharepoint.com/s/1",
      "",
    ],
    2,
  );
  assert.ok(sub.ok);
  for (const host of UGC_DELIVERABLE_HOSTS) {
    assert.ok(checkDeliverableLinks([`https://${host}/a`], 1).ok, host);
  }
});

test("checkDeliverableLinks needs exactly the expected count", () => {
  const few = checkDeliverableLinks(["https://youtu.be/x"], 2);
  assert.equal(few.ok, false);
  assert.match(!few.ok ? few.message : "", /2/);
  const many = checkDeliverableLinks(
    ["https://youtu.be/x", "https://youtu.be/y"],
    1,
  );
  assert.equal(many.ok, false);
  assert.equal(checkDeliverableLinks(["", "  "], 1).ok, false);
});

test("checkDeliverableLinks refuses other hosts, http and look-alikes", () => {
  for (const bad of [
    "https://instagram.com/reel/1",
    "https://evil.example/",
    "https://evil.example/drive.google.com",
    "https://drive.google.com.evil.example/a",
    "https://notyoutube.com/a",
    "https://drive.google.com@evil.example/a",
    "http://youtu.be/x",
    "youtu.be/x",
    "not a link",
  ]) {
    assert.equal(checkDeliverableLinks([bad], 1).ok, false, bad);
  }
});

test("checkDeliverableLinks names the piece with the bad link", () => {
  const second = checkDeliverableLinks(
    ["https://youtu.be/abc", "https://www.instagram.com/reel/1"],
    2,
  );
  assert.equal(second.ok, false);
  if (!second.ok) assert.match(second.message, /^Piece 2: Use links from/);
  // A blank box above it still counts as a piece, as the form numbers them.
  const gap = checkDeliverableLinks(
    ["", "https://youtu.be/abc", "https://vt.tiktok.com/x"],
    2,
  );
  if (!gap.ok) assert.match(gap.message, /^Piece 3: /);
  // One piece needs no number.
  const only = checkDeliverableLinks(["https://vt.tiktok.com/x"], 1);
  if (!only.ok) assert.match(only.message, /^Use links from/);
});

test("checkDeliverableLinks refuses the same link twice", () => {
  const twice = checkDeliverableLinks(
    ["https://youtu.be/x", "https://youtu.be/x"],
    2,
  );
  assert.equal(twice.ok, false);
});

test("checkDeliverableLinks refuses credentials, a trailing-dot host and an explicit port", () => {
  for (const bad of [
    "https://user:pw@youtu.be/x",
    "https://user@youtu.be/x",
    "https://:pw@drive.google.com/a",
    "https://youtu.be./x",
    "https://youtu.be:8443/x",
    "https://drive.google.com:444/a",
  ]) {
    assert.equal(checkDeliverableLinks([bad], 1).ok, false, bad);
  }
  // 443 is https's own port, which the URL parser drops.
  assert.equal(checkDeliverableLinks(["https://youtu.be:443/x"], 1).ok, true);
});

test("perDeliverableKobo floors to a whole naira", () => {
  assert.equal(perDeliverableKobo(4_500_000, 3), 1_500_000);
  assert.equal(perDeliverableKobo(1_000_000, 3), 333_300);
  assert.equal(perDeliverableKobo(1_000_000, 1), 1_000_000);
});

test("licenceWindow words each state", () => {
  assert.match(licenceWindow("none", null, null), /No licence/);
  assert.match(licenceWindow("pending", null, null), /released in full/);
  assert.match(
    licenceWindow("active", "2027-03-03T10:00:00Z", "2028-03-03T10:00:00Z"),
    /3 Mar 2027.*3 Mar 2028/,
  );
  assert.match(
    licenceWindow("active", "2027-03-03T10:00:00Z", null),
    /no end date/i,
  );
  assert.match(
    licenceWindow("ended", "2027-03-03T10:00:00Z", "2028-03-03T10:00:00Z"),
    /Ended.*3 Mar 2028/,
  );
});

test("ugcContentLine says how many pieces, of what, and how long", () => {
  const line = (
    content_format: "video" | "image" | "carousel" | "mixed",
    deliverables_per_creator: number,
    max_video_seconds: number | null,
  ) =>
    ugcContentLine({
      content_format,
      deliverables_per_creator,
      max_video_seconds,
    });
  assert.equal(line("video", 3, 60), "3 videos, up to 60 seconds");
  assert.equal(line("video", 1, null), "1 video");
  // A length only means something where there is a video.
  assert.equal(line("image", 5, 30), "5 images");
  assert.equal(
    line("mixed", 2, 45),
    "2 pieces (video and images), up to 45 seconds",
  );
});

// Sample links ----------------------------------------------------------------------

const row = (url: string, caption = "") => ({ url, caption });

test("parseSampleLinks allows none when samples are not required", () => {
  assert.deepEqual(parseSampleLinks([], false), { ok: true, links: [] });
  assert.deepEqual(parseSampleLinks([row(""), row("  ", "")], false), {
    ok: true,
    links: [],
  });
});

test("parseSampleLinks needs at least one when samples are required", () => {
  const none = parseSampleLinks([row("")], true);
  assert.equal(none.ok, false);
  assert.match(!none.ok ? none.message : "", /at least one/i);
  assert.ok(
    parseSampleLinks([row("https://www.tiktok.com/@a/video/1")], true).ok,
  );
});

test("parseSampleLinks keeps links in order with a trimmed caption or null", () => {
  const result = parseSampleLinks(
    [
      row(" https://www.instagram.com/reel/abc/ ", "  My best reel "),
      row("https://youtu.be/x"),
    ],
    true,
  );
  assert.deepEqual(result, {
    ok: true,
    links: [
      { url: "https://www.instagram.com/reel/abc/", caption: "My best reel" },
      { url: "https://youtu.be/x", caption: null },
    ],
  });
});

test("parseSampleLinks allows three and refuses four", () => {
  const link = (n: number) => row(`https://youtu.be/${n}`);
  assert.ok(parseSampleLinks([link(1), link(2), link(3)], false).ok);
  const four = parseSampleLinks([link(1), link(2), link(3), link(4)], false);
  assert.equal(four.ok, false);
  assert.match(!four.ok ? four.message : "", /3/);
});

test("parseSampleLinks takes any attachment-list host and subdomains of one", () => {
  for (const host of ATTACHMENT_LINK_HOSTS) {
    assert.ok(parseSampleLinks([row(`https://${host}/a`)], true).ok, host);
  }
  assert.ok(parseSampleLinks([row("https://vm.tiktok.com/abc")], true).ok);
});

test("parseSampleLinks refuses other hosts, http, look-alikes and links that are not links", () => {
  for (const bad of [
    "https://evil.example/",
    "https://evil.example/tiktok.com",
    "https://tiktok.com.evil.example/a",
    "https://nottiktok.com/a",
    "https://wa.me/2348000000000",
    "http://tiktok.com/a",
    "tiktok.com/a",
    "not a link",
  ]) {
    assert.equal(parseSampleLinks([row(bad)], false).ok, false, bad);
  }
});

test("parseSampleLinks refuses credentials, a trailing-dot host and an explicit port", () => {
  for (const bad of [
    "https://user:pw@tiktok.com/a",
    "https://user@tiktok.com/a",
    "https://tiktok.com@evil.example/a",
    "https://tiktok.com./a",
    "https://tiktok.com:8443/a",
    "https://www.tiktok.com:444/a",
  ]) {
    assert.equal(parseSampleLinks([row(bad)], false).ok, false, bad);
  }
  assert.ok(parseSampleLinks([row("https://tiktok.com:443/a")], false).ok);
});

test("parseSampleLinks refuses a link over 500 characters", () => {
  const long = `https://youtu.be/${"a".repeat(484)}`;
  assert.equal(long.length, 501);
  assert.equal(parseSampleLinks([row(long)], false).ok, false);
  const fits = `https://youtu.be/${"a".repeat(483)}`;
  assert.ok(parseSampleLinks([row(fits)], false).ok);
});

test("parseSampleLinks refuses the same link twice", () => {
  const twice = parseSampleLinks(
    [row("https://youtu.be/x"), row("https://youtu.be/x")],
    false,
  );
  assert.equal(twice.ok, false);
});

test("parseSampleLinks checks the caption: length, contact details, and needing a link", () => {
  const over = parseSampleLinks(
    [row("https://youtu.be/x", "a".repeat(101))],
    false,
  );
  assert.equal(over.ok, false);
  assert.ok(
    parseSampleLinks([row("https://youtu.be/x", "a".repeat(100))], false).ok,
  );
  const contact = parseSampleLinks(
    [row("https://youtu.be/x", "call me on 08031234567")],
    false,
  );
  assert.equal(contact.ok, false);
  const message = !contact.ok ? contact.message : "";
  assert.match(message, /Remove the .* from the caption/);
  // Words for a creator, not the business-facing contact message.
  assert.doesNotMatch(message, /Creators talk to you/);
  const orphan = parseSampleLinks([row("", "A caption with no link")], false);
  assert.equal(orphan.ok, false);
});

const link = { kind: "link" } as const;

test("deliverablePreview embeds YouTube watch, short, youtu.be and embed links", () => {
  const want = {
    kind: "embed",
    src: "https://www.youtube.com/embed/dQw4w9WgXcQ",
  };
  for (const url of [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com/watch?v=dQw4w9WgXcQ&t=30s&list=PL1",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ?si=abc",
    "https://www.youtube.com/embed/dQw4w9WgXcQ",
    "https://www.youtube.com/live/dQw4w9WgXcQ",
  ]) {
    assert.deepEqual(deliverablePreview(url), want, url);
  }
});

test("deliverablePreview embeds Vimeo and Drive file links", () => {
  assert.deepEqual(deliverablePreview("https://vimeo.com/123456789"), {
    kind: "embed",
    src: "https://player.vimeo.com/video/123456789",
  });
  assert.deepEqual(
    deliverablePreview("https://player.vimeo.com/video/123456789?h=abc"),
    {
      kind: "embed",
      src: "https://player.vimeo.com/video/123456789",
    },
  );
  assert.deepEqual(
    deliverablePreview(
      "https://drive.google.com/file/d/1AbC_d-EfG/view?usp=sharing",
    ),
    {
      kind: "embed",
      src: "https://drive.google.com/file/d/1AbC_d-EfG/preview",
    },
  );
  assert.deepEqual(
    deliverablePreview("https://drive.google.com/file/d/1AbC_d-EfG/preview"),
    {
      kind: "embed",
      src: "https://drive.google.com/file/d/1AbC_d-EfG/preview",
    },
  );
});

test("deliverablePreview leaves file hosts and unparseable links as links", () => {
  for (const url of [
    "https://www.dropbox.com/s/abc/video.mp4?dl=0",
    "https://wetransfer.com/downloads/abc",
    "https://we.tl/t-abc",
    "https://1drv.ms/v/s!abc",
    "https://onedrive.live.com/?id=abc",
    "https://www.icloud.com/iclouddrive/abc",
    "https://drive.google.com/drive/folders/abc",
    "https://drive.google.com/open?id=abc",
    "https://www.youtube.com/channel/UC1234",
    "https://www.youtube.com/watch",
    "https://vimeo.com/channels/staffpicks",
    "not a link",
    "",
    "http://youtu.be/dQw4w9WgXcQ",
  ]) {
    assert.deepEqual(deliverablePreview(url), link, url);
  }
});

test("deliverablePreview never embeds look-alike hosts or hosts with credentials or ports", () => {
  for (const url of [
    "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
    "https://evil.example/youtube.com/watch?v=dQw4w9WgXcQ",
    "https://notyoutube.com/watch?v=dQw4w9WgXcQ",
    "https://youtu.be.evil.example/dQw4w9WgXcQ",
    "https://vimeo.com.evil.example/123456789",
    "https://drive.google.com.evil.example/file/d/abc/view",
    "https://evil.drive.google.com/file/d/abc/view",
    "https://user:pass@youtu.be/dQw4w9WgXcQ",
    "https://youtu.be:8443/dQw4w9WgXcQ",
    "https://youtu.be./dQw4w9WgXcQ",
  ]) {
    assert.deepEqual(deliverablePreview(url), link, url);
  }
});

test("deliverablePreview refuses ids that are not plain ids", () => {
  for (const url of [
    'https://www.youtube.com/watch?v=abc"onload="x',
    "https://www.youtube.com/watch?v=abc<script>",
    "https://www.youtube.com/watch?v=abc%20def",
    "https://www.youtube.com/watch?v=abc/../x",
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/watch?v=waytoolongforanid1",
    "https://youtu.be/abc%22def12",
    "https://youtu.be/dQw4w9WgXcQ/extra",
    "https://vimeo.com/12ab34",
    "https://vimeo.com/video",
    "https://drive.google.com/file/d/abc%22x/view",
    "https://drive.google.com/file/d/abc def/view",
    "https://drive.google.com/file/d/abc.def/view",
  ]) {
    assert.deepEqual(deliverablePreview(url), link, url);
  }
});

test("deliverablePreview builds the address from the id alone, never from the link", () => {
  const preview = deliverablePreview(
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ&autoplay=1&origin=https://evil.example#frag",
  );
  assert.deepEqual(preview, {
    kind: "embed",
    src: "https://www.youtube.com/embed/dQw4w9WgXcQ",
  });
  assert.deepEqual(deliverablePreview("https://youtu.be/dQw4w9WgXcQ#t=1"), {
    kind: "embed",
    src: "https://www.youtube.com/embed/dQw4w9WgXcQ",
  });
});

test("deliverableLinkView: a flagged link is not embedded and not openable", () => {
  const view = deliverableLinkView(
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "unsafe",
  );
  assert.deepEqual(view, {
    host: "youtube.com",
    embed: null,
    openable: false,
    note: "flagged",
  });
});

test("deliverableLinkView: a clean embeddable link plays and opens, with no note", () => {
  assert.deepEqual(
    deliverableLinkView("https://youtu.be/dQw4w9WgXcQ", "clean"),
    {
      host: "youtu.be",
      embed: "https://www.youtube.com/embed/dQw4w9WgXcQ",
      openable: true,
      note: null,
    },
  );
});

test("deliverableLinkView: an unscanned link opens, plays if it can, and says so", () => {
  assert.deepEqual(
    deliverableLinkView("https://vimeo.com/123456789", "not scanned"),
    {
      host: "vimeo.com",
      embed: "https://player.vimeo.com/video/123456789",
      openable: true,
      note: "not scanned",
    },
  );
  assert.deepEqual(
    deliverableLinkView("https://www.dropbox.com/s/abc/v.mp4", "not scanned"),
    { host: "dropbox.com", embed: null, openable: true, note: "not scanned" },
  );
});

test("deliverableLinkView: a link that isn't https has no host, no embed and no anchor", () => {
  for (const state of ["clean", "unsafe", "not scanned"] as const) {
    for (const href of [
      "http://youtu.be/dQw4w9WgXcQ",
      "javascript:alert(1)",
      "nonsense",
    ]) {
      const view = deliverableLinkView(href, state);
      assert.equal(view.host, null, href);
      assert.equal(view.embed, null, href);
      assert.equal(view.openable, false, href);
    }
  }
});

test("post_on: platforms read from repeated postOn values, in order, once each", () => {
  const parsed = parseUgcForm(
    form([
      ...COMPLETE,
      ["postOn", "instagram"],
      ["postOn", "tiktok"],
      ["postOn", "instagram"],
    ]),
    TODAY,
  );
  assert.equal(
    parsed.ok && parsed.value.terms.post_on.join(),
    "instagram,tiktok",
  );
});

test("post_on: unknown values are ignored and none means delivery only", () => {
  const parsed = parseUgcForm(
    form([
      ...COMPLETE,
      ["postOn", "facebook"],
      ["postOn", ""],
      ["postOn", "x"],
    ]),
    TODAY,
  );
  assert.equal(parsed.ok && parsed.value.terms.post_on.join(), "x");
  const none = parseUgcForm(form(COMPLETE), TODAY);
  assert.deepEqual(none.ok && none.value.terms.post_on, []);
});

test("rightsSummary adds a line naming the platforms the creator also posts on", () => {
  const base = {
    rights_organic_social: true,
    rights_paid_ads: false,
    rights_website: false,
    rights_product_pages: false,
    rights_email: false,
    rights_repost_by_others: false,
    rights_months: 12,
    rights_territory: "nigeria",
  } as const;
  assert.deepEqual(rightsSummary({ ...base, post_on: [] }), [
    "Organic social posts",
    "For 12 months",
    "Nigeria",
  ]);
  assert.deepEqual(rightsSummary(base), [
    "Organic social posts",
    "For 12 months",
    "Nigeria",
  ]);
  assert.equal(
    rightsSummary({ ...base, post_on: ["tiktok"] }).at(-1),
    "Creator also posts on TikTok",
  );
  assert.equal(
    rightsSummary({ ...base, post_on: ["tiktok", "instagram"] }).at(-1),
    "Creator also posts on TikTok or Instagram",
  );
  assert.equal(
    rightsSummary({ ...base, post_on: ["tiktok", "instagram", "x"] }).at(-1),
    "Creator also posts on TikTok, Instagram or X",
  );
});

test("the posting platforms and their hosts", () => {
  assert.deepEqual(
    [...POST_PLATFORMS],
    ["tiktok", "instagram", "youtube", "x"],
  );
  assert.deepEqual(
    [...postPlatformHosts("tiktok")],
    ["tiktok.com", "vm.tiktok.com"],
  );
  assert.deepEqual([...postPlatformHosts("instagram")], ["instagram.com"]);
  assert.deepEqual(
    [...postPlatformHosts("youtube")],
    ["youtube.com", "youtu.be", "m.youtube.com"],
  );
  assert.deepEqual([...postPlatformHosts("x")], ["x.com", "twitter.com"]);
});

test("checkLivePostLinks accepts a link on a chosen platform and its subdomains", () => {
  const tiktok = checkLivePostLinks(
    ["https://www.tiktok.com/@a/video/1"],
    ["tiktok"],
  );
  assert.deepEqual(tiktok, {
    ok: true,
    links: ["https://www.tiktok.com/@a/video/1"],
  });
  for (const [link, platform] of [
    ["https://vm.tiktok.com/ZMabc/", "tiktok"],
    ["https://www.instagram.com/reel/abc/", "instagram"],
    ["https://youtu.be/abc", "youtube"],
    ["https://m.youtube.com/watch?v=abc", "youtube"],
    ["https://twitter.com/a/status/1", "x"],
    ["https://x.com/a/status/1", "x"],
  ] as const) {
    assert.equal(checkLivePostLinks([link], [platform]).ok, true, link);
  }
});

test("checkLivePostLinks: any one chosen platform will do, and blanks are ignored", () => {
  const read = checkLivePostLinks(
    ["", " https://www.instagram.com/reel/abc/ "],
    ["tiktok", "instagram"],
  );
  assert.deepEqual(read, {
    ok: true,
    links: ["https://www.instagram.com/reel/abc/"],
  });
});

test("checkLivePostLinks refuses a platform that was not chosen", () => {
  const read = checkLivePostLinks(
    ["https://www.tiktok.com/@a/video/1"],
    ["instagram"],
  );
  assert.equal(read.ok, false);
  assert.match(!read.ok ? read.message : "", /Instagram/);
});

test("checkLivePostLinks refuses look-alikes, http, credentials, ports and other hosts", () => {
  const bad = [
    "https://tiktok.com.evil.example/x",
    "https://nottiktok.com/@a/video/1",
    "https://evil.example/tiktok.com",
    "http://www.tiktok.com/@a/video/1",
    "https://user:pw@www.tiktok.com/@a/video/1",
    "https://www.tiktok.com:8443/@a/video/1",
    "https://www.tiktok.com./@a/video/1",
    "https://drive.google.com/file/d/abc/view",
    "not a link",
  ];
  for (const link of bad) {
    assert.equal(checkLivePostLinks([link], ["tiktok"]).ok, false, link);
  }
});

test("checkLivePostLinks needs at least one link and no chosen platform means none are accepted", () => {
  assert.equal(checkLivePostLinks([], ["tiktok"]).ok, false);
  assert.equal(checkLivePostLinks(["", "  "], ["tiktok"]).ok, false);
  assert.equal(
    checkLivePostLinks(["https://www.tiktok.com/@a/video/1"], []).ok,
    false,
  );
});

test("checkLivePostLinks refuses the same link twice", () => {
  const read = checkLivePostLinks(
    ["https://www.tiktok.com/@a/video/1", "https://www.tiktok.com/@a/video/1"],
    ["tiktok"],
  );
  assert.equal(read.ok, false);
});

// The final submission's plan ------------------------------------------------------

test("ugcSubmissionPlan: no live posting changes nothing, whatever the drafts hold", () => {
  const terms = { post_on: [], deliverables_per_creator: 3 } as const;
  const same = { fileLinks: "required", liveLinks: "none" };
  for (const drafts of [false, true]) {
    for (const count of [null, 1, 3, 5]) {
      assert.deepEqual(ugcSubmissionPlan(terms, drafts, count), same);
    }
  }
});

test("ugcSubmissionPlan: live posting and drafts off carries both in one submission", () => {
  const terms = {
    post_on: ["tiktok", "x"],
    deliverables_per_creator: 3,
  } as const;
  for (const count of [null, 1, 3]) {
    assert.deepEqual(ugcSubmissionPlan(terms, false, count), {
      fileLinks: "required",
      liveLinks: "required",
    });
  }
});

test("ugcSubmissionPlan: a draft with one link per piece stands as the delivery", () => {
  assert.deepEqual(
    ugcSubmissionPlan(
      { post_on: ["tiktok"], deliverables_per_creator: 3 },
      true,
      3,
    ),
    { fileLinks: "from_draft", liveLinks: "required" },
  );
});

test("ugcSubmissionPlan: a 1-link draft on a 3-piece job does not stand, so the files are sent again", () => {
  assert.deepEqual(
    ugcSubmissionPlan(
      { post_on: ["tiktok"], deliverables_per_creator: 3 },
      true,
      1,
    ),
    { fileLinks: "required", liveLinks: "required" },
  );
});

test("ugcSubmissionPlan: a 5-link draft on a 7-piece job does not stand (a draft holds 5 at most)", () => {
  assert.deepEqual(
    ugcSubmissionPlan(
      { post_on: ["instagram"], deliverables_per_creator: 7 },
      true,
      5,
    ),
    { fileLinks: "required", liveLinks: "required" },
  );
});

test("ugcSubmissionPlan: a draft with more links than pieces does not stand", () => {
  assert.deepEqual(
    ugcSubmissionPlan(
      { post_on: ["tiktok"], deliverables_per_creator: 2 },
      true,
      4,
    ),
    { fileLinks: "required", liveLinks: "required" },
  );
});

test("ugcSubmissionPlan: before any draft is approved the plan is the from_draft one (the form is 'send your draft first' and the database refuses)", () => {
  assert.deepEqual(
    ugcSubmissionPlan(
      { post_on: ["tiktok"], deliverables_per_creator: 3 },
      true,
      null,
    ),
    { fileLinks: "from_draft", liveLinks: "required" },
  );
});

const DRIVE = "https://drive.google.com/file/d/abcdefghij123/view";
const DRIVE2 = "https://www.dropbox.com/s/abc/two.mp4";
const TIKTOK = "https://www.tiktok.com/@a/video/1";
const INSTA = "https://www.instagram.com/reel/abc/";

test("checkUgcFinalLinks: a file link that came from an approved draft is refused as a live post", () => {
  const plan = ugcSubmissionPlan(
    { post_on: ["tiktok"], deliverables_per_creator: 1 },
    true,
    1,
  );
  const read = checkUgcFinalLinks({
    plan,
    fileRaw: [],
    liveRaw: [DRIVE],
    deliverables: 1,
    postOn: ["tiktok"],
  });
  assert.equal(read.ok, false);
  assert.match(!read.ok ? (read.errors.liveLinks ?? "") : "", /TikTok/);
});

test("checkUgcFinalLinks: live links only with zero live links is refused", () => {
  const plan = ugcSubmissionPlan(
    { post_on: ["tiktok"], deliverables_per_creator: 1 },
    true,
    1,
  );
  const read = checkUgcFinalLinks({
    plan,
    fileRaw: [],
    liveRaw: ["", " "],
    deliverables: 1,
    postOn: ["tiktok"],
  });
  assert.equal(read.ok, false);
  assert.ok(!read.ok && read.errors.liveLinks);
});

test("checkUgcFinalLinks: a TikTok link is accepted when tiktok is chosen, and no file link is asked for", () => {
  const plan = ugcSubmissionPlan(
    { post_on: ["tiktok"], deliverables_per_creator: 1 },
    true,
    1,
  );
  const read = checkUgcFinalLinks({
    plan,
    fileRaw: [DRIVE], // typed anyway: the draft's files stand, so it is ignored
    liveRaw: [TIKTOK],
    deliverables: 1,
    postOn: ["tiktok"],
  });
  assert.deepEqual(read, { ok: true, files: [], live: [TIKTOK] });
});

test("checkUgcFinalLinks: a TikTok link is refused on an Instagram-only campaign", () => {
  const plan = ugcSubmissionPlan(
    { post_on: ["instagram"], deliverables_per_creator: 1 },
    true,
    1,
  );
  const read = checkUgcFinalLinks({
    plan,
    fileRaw: [],
    liveRaw: [TIKTOK],
    deliverables: 1,
    postOn: ["instagram"],
  });
  assert.equal(read.ok, false);
});

test("checkUgcFinalLinks: with drafts off both the pieces and a live link are needed", () => {
  const plan = ugcSubmissionPlan(
    { post_on: ["tiktok"], deliverables_per_creator: 2 },
    false,
    null,
  );
  const input = { plan, deliverables: 2, postOn: ["tiktok" as const] };
  const both = checkUgcFinalLinks({
    ...input,
    fileRaw: [DRIVE, DRIVE2],
    liveRaw: [TIKTOK],
  });
  assert.deepEqual(both, {
    ok: true,
    files: [new URL(DRIVE).href, new URL(DRIVE2).href],
    live: [TIKTOK],
  });

  const noLive = checkUgcFinalLinks({
    ...input,
    fileRaw: [DRIVE, DRIVE2],
    liveRaw: [],
  });
  assert.ok(!noLive.ok && noLive.errors.liveLinks && !noLive.errors.links);

  const oneFile = checkUgcFinalLinks({
    ...input,
    fileRaw: [DRIVE],
    liveRaw: [TIKTOK],
  });
  assert.ok(!oneFile.ok && oneFile.errors.links && !oneFile.errors.liveLinks);

  const both_bad = checkUgcFinalLinks({
    ...input,
    fileRaw: [DRIVE],
    liveRaw: [],
  });
  assert.ok(!both_bad.ok && both_bad.errors.links && both_bad.errors.liveLinks);
});

test("checkUgcFinalLinks: with no live posting a typed live link is ignored and the pieces rule is today's", () => {
  const plan = ugcSubmissionPlan(
    { post_on: [], deliverables_per_creator: 1 },
    false,
    null,
  );
  const read = checkUgcFinalLinks({
    plan,
    fileRaw: [DRIVE],
    liveRaw: [TIKTOK],
    deliverables: 1,
    postOn: [],
  });
  assert.deepEqual(read, { ok: true, files: [DRIVE], live: [] });
  assert.equal(
    checkUgcFinalLinks({
      plan,
      fileRaw: [],
      liveRaw: [],
      deliverables: 1,
      postOn: [],
    }).ok,
    false,
  );
});

test("checkUgcFinalLinks: more than 10 links in all is refused, naming the limit", () => {
  const plan = ugcSubmissionPlan(
    { post_on: ["instagram"], deliverables_per_creator: 9 },
    false,
    null,
  );
  const pieces = Array.from(
    { length: 9 },
    (_, i) => `https://www.dropbox.com/s/p${i}/x.mp4`,
  );
  const ok = checkUgcFinalLinks({
    plan,
    fileRaw: pieces,
    liveRaw: [INSTA],
    deliverables: 9,
    postOn: ["instagram"],
  });
  assert.equal(ok.ok, true);
  const tooMany = checkUgcFinalLinks({
    plan,
    fileRaw: pieces,
    liveRaw: [INSTA, "https://www.instagram.com/reel/two/"],
    deliverables: 9,
    postOn: ["instagram"],
  });
  assert.ok(!tooMany.ok && /10/.test(tooMany.errors.liveLinks ?? ""));
  const ten = Array.from(
    { length: 10 },
    (_, i) => `https://www.dropbox.com/s/p${i}/x.mp4`,
  );
  const noRoom = checkUgcFinalLinks({
    plan,
    fileRaw: ten,
    liveRaw: [INSTA],
    deliverables: 10,
    postOn: ["instagram"],
  });
  assert.ok(!noRoom.ok && /10/.test(noRoom.errors.liveLinks ?? ""));
});

test("checkUgcFinalLinks: the same link as a piece and as a live post is refused", () => {
  const plan = ugcSubmissionPlan(
    { post_on: ["youtube"], deliverables_per_creator: 9 },
    false,
    null,
  );
  const yt = "https://www.youtube.com/watch?v=abcdefghijk";
  const read = checkUgcFinalLinks({
    plan,
    fileRaw: [yt],
    liveRaw: [yt],
    deliverables: 1,
    postOn: ["youtube"],
  });
  assert.equal(read.ok, false);
});

// The piece cap when creators also post ----------------------------------------------

test("deliverables: 10 pieces is refused when creators also post, with the reason", () => {
  const read = parseUgcForm(
    form([
      ...COMPLETE.filter(([n]) => n !== "deliverables_per_creator"),
      ["deliverables_per_creator", "10"],
      ["postOn", "tiktok"],
    ]),
    TODAY,
  );
  assert.equal(read.ok, false);
  assert.match(
    !read.ok ? (read.errors.deliverables_per_creator ?? "") : "",
    /at most 9 pieces.*10 links/,
  );
});

test("deliverables: 9 pieces is accepted when creators also post", () => {
  const read = parseUgcForm(
    form([
      ...COMPLETE.filter(([n]) => n !== "deliverables_per_creator"),
      ["deliverables_per_creator", "9"],
      ["postOn", "tiktok"],
    ]),
    TODAY,
  );
  assert.equal(read.ok && read.value.terms.deliverables_per_creator, 9);
});

test("deliverables: 10 pieces is still accepted when creators do not post", () => {
  const read = parseUgcForm(
    form([
      ...COMPLETE.filter(([n]) => n !== "deliverables_per_creator"),
      ["deliverables_per_creator", "10"],
    ]),
    TODAY,
  );
  assert.equal(read.ok && read.value.terms.deliverables_per_creator, 10);
});

test("checkDeliverableLinks: a video that covers every piece leaves no link to add", () => {
  assert.deepEqual(checkDeliverableLinks([], 0), { ok: true, links: [] });
  const extra = checkDeliverableLinks(["https://youtu.be/dQw4w9WgXcQ"], 0);
  assert.equal(extra.ok, false);
  assert.match(
    extra.ok ? "" : extra.message,
    /video.*(covers|counts).*remove/i,
  );
});
