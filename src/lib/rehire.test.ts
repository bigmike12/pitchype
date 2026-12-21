import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { MIN_PRICE_NAIRA } from "./campaign.ts";
import { KOBO_PER_NAIRA } from "./money.ts";
import { isRefusal, refusalText } from "./refusals.ts";
import { parseRateRequest } from "./rate-card.ts";
import {
  carriedTermsWords,
  checkRehireOffer,
  parseRehireOfferForm,
  REHIRE_LIMITS,
  rehireFeePreview,
  rehireOfferWords,
  rehirePrefillNotes,
  rehireRefusalText,
  tidyRehirePrefill,
  unplacedErrors,
  usageTermsTicked,
  type RehireOfferInput,
} from "./rehire.ts";
import type { UgcTerms } from "./ugc.ts";

const TODAY = "2026-12-20";

const ugcTerms: UgcTerms = {
  product: "Our new sandwich range",
  objective: "Make people hungry",
  content_format: "video",
  usage_platforms: ["instagram"],
  max_video_seconds: 30,
  deliverables_per_creator: 2,
  talking_points: ["Fresh bread"],
  dos: [],
  donts: [],
  script_mode: "creator_writes",
  script: null,
  languages: ["english"],
  equipment_note: null,
  samples_required: true,
  rights_organic_social: true,
  rights_paid_ads: false,
  rights_website: false,
  rights_product_pages: false,
  rights_email: false,
  rights_repost_by_others: false,
  rights_portfolio: true,
  rights_months: 6,
  rights_territory: "nigeria",
  post_on: [],
};

const influencer = (
  fields: Partial<RehireOfferInput> = {},
): RehireOfferInput => ({
  campaignType: "influencer",
  title: "More sandwich reels",
  brief: "Show the new sandwich range again in a short, fun video.",
  priceNaira: "40,000",
  deliverBy: "2026-12-28",
  note: "",
  deliverables: [{ platform: "instagram", kind: "reel", quantity: "2" }],
  terms: null,
  draftsRequired: false,
  ...fields,
});

const ugc = (fields: Partial<RehireOfferInput> = {}): RehireOfferInput =>
  influencer({
    campaignType: "ugc",
    deliverables: [],
    terms: { ...ugcTerms },
    ...fields,
  });

function refused(input: RehireOfferInput) {
  const result = checkRehireOffer(input, TODAY);
  assert.equal(result.ok, false);
  return result.ok ? { field: "", message: "" } : result;
}

test("a normal influencer offer is accepted and the price turned into kobo", () => {
  const result = checkRehireOffer(
    influencer({ note: "  Same crew as last time  " }),
    TODAY,
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.offer.priceKobo, 4_000_000);
  assert.equal(result.offer.note, "Same crew as last time");
  assert.deepEqual(result.offer.deliverables, [
    { platform: "instagram", kind: "reel", quantity: 2 },
  ]);
  assert.equal(result.offer.terms, null);
  assert.equal(result.offer.deliverBy, "2026-12-28");
});

test("a blank note is stored as nothing, never an error", () => {
  const result = checkRehireOffer(influencer({ note: "   " }), TODAY);
  assert.equal(result.ok && result.offer.note, null);
});

test("the price must be a whole number of naira, at least 5,000", () => {
  assert.equal(refused(influencer({ priceNaira: "4,999" })).field, "price");
  assert.match(refused(influencer({ priceNaira: "4999" })).message, /₦5,000/);
  assert.equal(refused(influencer({ priceNaira: "5,000.50" })).field, "price");
  assert.equal(refused(influencer({ priceNaira: "" })).field, "price");
  const exact = checkRehireOffer(influencer({ priceNaira: "5000" }), TODAY);
  assert.equal(exact.ok && exact.offer.priceKobo, REHIRE_LIMITS.minPriceKobo);
});

test("the deliver-by day must be at least 8 days after today", () => {
  assert.equal(
    refused(influencer({ deliverBy: "2026-12-27" })).field,
    "deliverBy",
  );
  assert.equal(
    checkRehireOffer(influencer({ deliverBy: "2026-12-28" }), TODAY).ok,
    true,
  );
  assert.equal(refused(influencer({ deliverBy: "" })).field, "deliverBy");
  assert.equal(
    refused(influencer({ deliverBy: "next week" })).field,
    "deliverBy",
  );
  assert.equal(
    refused(influencer({ deliverBy: "2026-02-31" })).field,
    "deliverBy",
  );
});

test("the brief is 20 to 2,000 characters", () => {
  assert.equal(refused(influencer({ brief: "a".repeat(19) })).field, "brief");
  assert.equal(
    checkRehireOffer(influencer({ brief: "a".repeat(20) }), TODAY).ok,
    true,
  );
  assert.equal(
    checkRehireOffer(influencer({ brief: "a".repeat(2000) }), TODAY).ok,
    true,
  );
  assert.equal(refused(influencer({ brief: "a".repeat(2001) })).field, "brief");
});

test("the note is at most 500 characters", () => {
  assert.equal(
    checkRehireOffer(influencer({ note: "n".repeat(500) }), TODAY).ok,
    true,
  );
  assert.equal(refused(influencer({ note: "n".repeat(501) })).field, "note");
});

test("contact details are refused in the title, brief and note with the rate card's words", () => {
  const rateCard = parseRateRequest(
    (() => {
      const form = new FormData();
      form.set("line", "11111111-1111-1111-1111-111111111111");
      form.set("quantity", "1");
      form.set("brief", "Call me on 0803 123 4567 about the new range please");
      return form;
    })(),
  );
  assert.equal(rateCard.ok, false);
  const rateCardWords = rateCard.ok ? "" : (rateCard.errors.brief ?? "");

  const phone = refused(
    influencer({
      brief: "Call me on 0803 123 4567 about the new range please",
    }),
  );
  assert.equal(phone.field, "brief");
  assert.equal(phone.message, rateCardWords);

  assert.equal(
    refused(
      influencer({ brief: "Email us at hello@brand.com about the range" }),
    ).field,
    "brief",
  );
  assert.equal(
    refused(
      influencer({
        brief: "Chat with us on https://wa.me/2348031234567 please",
      }),
    ).field,
    "brief",
  );
  assert.equal(
    refused(influencer({ note: "Ring 0803 123 4567" })).field,
    "note",
  );
  assert.equal(
    refused(influencer({ note: "wa.me/2348031234567" })).field,
    "note",
  );
  assert.equal(
    refused(influencer({ title: "Text 0803 123 4567 now" })).field,
    "title",
  );
});

test("an influencer offer needs 1 to 6 deliverables from the allowed kinds", () => {
  assert.equal(refused(influencer({ deliverables: [] })).field, "deliverables");
  assert.equal(
    refused(
      influencer({
        deliverables: [{ platform: "tiktok", kind: "reel", quantity: "1" }],
      }),
    ).field,
    "deliverables",
  );
  assert.equal(
    refused(
      influencer({
        deliverables: [{ platform: "myspace", kind: "post", quantity: "1" }],
      }),
    ).field,
    "deliverables",
  );
  assert.equal(
    refused(
      influencer({
        deliverables: [{ platform: "instagram", kind: "reel", quantity: "0" }],
      }),
    ).field,
    "deliverables",
  );
  assert.equal(
    refused(
      influencer({
        deliverables: [
          { platform: "instagram", kind: "reel", quantity: "1.5" },
        ],
      }),
    ).field,
    "deliverables",
  );
  const six = Array.from({ length: 6 }, () => ({
    platform: "x",
    kind: "post",
    quantity: "1",
  }));
  assert.equal(
    checkRehireOffer(influencer({ deliverables: six }), TODAY).ok,
    true,
  );
  assert.equal(
    refused(
      influencer({
        deliverables: [...six, { platform: "x", kind: "post", quantity: "1" }],
      }),
    ).field,
    "deliverables",
  );
});

test("an influencer offer with terms set is refused, and so is a UGC offer with deliverables", () => {
  assert.equal(refused(influencer({ terms: { ...ugcTerms } })).field, "terms");
  assert.equal(
    refused(
      ugc({
        deliverables: [{ platform: "instagram", kind: "reel", quantity: "1" }],
      }),
    ).field,
    "deliverables",
  );
  assert.equal(refused(ugc({ terms: null })).field, "terms");
});

test("a UGC offer is accepted and carries the parsed terms", () => {
  const result = checkRehireOffer(ugc(), TODAY);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.offer.terms, ugcTerms);
  assert.deepEqual(result.offer.deliverables, []);
  assert.equal(result.offer.priceKobo, 4_000_000);
});

test("a UGC offer is held to the UGC parser's rules, with its words", () => {
  const none = refused(
    ugc({
      terms: { ...ugcTerms, rights_organic_social: false },
    }),
  );
  assert.equal(none.field, "rights");
  assert.equal(none.message, "Tick at least one way you will use the content.");

  const tooMany = refused(
    ugc({
      terms: {
        ...ugcTerms,
        languages: ["english", "yoruba", "igbo", "hausa", "pidgin", "french"],
      },
    }),
  );
  assert.equal(tooMany.field, "languages");

  assert.equal(
    refused(ugc({ terms: { ...ugcTerms, rights_territory: "mars" as never } }))
      .field,
    "rights_territory",
  );
  assert.equal(
    refused(ugc({ terms: { ...ugcTerms, rights_months: 5 } })).field,
    "rights_months",
  );
  assert.equal(
    refused(
      ugc({ terms: { ...ugcTerms, talking_points: ["Call 0803 123 4567"] } }),
    ).field,
    "talking_points",
  );
});

test("a UGC offer with no end date and an empty note round-trips", () => {
  const result = checkRehireOffer(
    ugc({
      terms: {
        ...ugcTerms,
        rights_months: null,
        samples_required: false,
        rights_portfolio: false,
      },
    }),
    TODAY,
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.offer.terms?.rights_months, null);
  assert.equal(result.offer.terms?.samples_required, false);
  assert.equal(result.offer.terms?.rights_portfolio, false);
});

test("the approval-before-posting switch goes with the offer, off unless ticked", () => {
  const off = checkRehireOffer(influencer(), TODAY);
  assert.equal(off.ok && off.offer.draftsRequired, false);
  const on = checkRehireOffer(influencer({ draftsRequired: true }), TODAY);
  assert.equal(on.ok && on.offer.draftsRequired, true);
  const ugcOn = checkRehireOffer(ugc({ draftsRequired: true }), TODAY);
  assert.equal(ugcOn.ok && ugcOn.offer.draftsRequired, true);

  const form = new FormData();
  form.set("campaignType", "influencer");
  form.set("title", "More sandwich reels");
  form.set("brief", "Show the new sandwich range again in a short, fun video.");
  form.set("price", "40,000");
  form.set("deliverBy", "2026-12-28");
  form.set("deliverablePlatform", "instagram");
  form.set("deliverableKind", "reel");
  form.set("deliverableQuantity", "2");
  assert.equal(parseRehireOfferForm(form)?.draftsRequired, false);
  form.set("draftsRequired", "on");
  assert.equal(parseRehireOfferForm(form)?.draftsRequired, true);
  form.set("draftsRequired", "yes");
  assert.equal(parseRehireOfferForm(form)?.draftsRequired, false);
});

test("a content offer keeps the platforms the source campaign asked creators to post on", () => {
  const result = checkRehireOffer(
    ugc({ terms: { ...ugcTerms, post_on: ["instagram", "tiktok"] } }),
    TODAY,
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.offer.terms?.post_on, ["instagram", "tiktok"]);

  // The form carries them as the UGC form's own repeated `postOn` field.
  const form = new FormData();
  form.set("campaignType", "ugc");
  form.set("title", "More sandwich content");
  form.set("brief", "Show the new sandwich range again in a short, fun video.");
  form.set("price", "40,000");
  form.set("deliverBy", "2026-12-28");
  for (const [key, value] of [
    ["product", "Our new sandwich range"],
    ["objective", "Make people hungry"],
    ["content_format", "video"],
    ["deliverables_per_creator", "2"],
    ["script_mode", "creator_writes"],
    ["rights_organic_social", "on"],
    ["rights_months", "6"],
    ["rights_territory", "nigeria"],
    ["postOn", "youtube"],
    ["postOn", "x"],
  ]) {
    form.append(key, value);
  }
  const parsed = parseRehireOfferForm(form);
  assert.ok(parsed);
  const checked = checkRehireOffer(parsed, TODAY);
  assert.equal(checked.ok, true);
  if (checked.ok)
    assert.deepEqual(checked.offer.terms?.post_on, ["youtube", "x"]);
});

test("raising a content offer to 10 pieces while creators also post says why, on the pieces field", () => {
  const tooMany = refused(
    ugc({
      terms: {
        ...ugcTerms,
        deliverables_per_creator: 10,
        post_on: ["instagram"],
      },
    }),
  );
  assert.equal(tooMany.field, "deliverables_per_creator");
  assert.match(tooMany.message, /also post/);
  assert.match(tooMany.message, /at most 9 pieces/);
  // Nine pieces fit, and ten are fine when nobody posts.
  const nine = checkRehireOffer(
    ugc({
      terms: {
        ...ugcTerms,
        deliverables_per_creator: 9,
        post_on: ["instagram"],
      },
    }),
    TODAY,
  );
  assert.equal(nine.ok, true);
  const noPosting = checkRehireOffer(
    ugc({ terms: { ...ugcTerms, deliverables_per_creator: 10 } }),
    TODAY,
  );
  assert.equal(noPosting.ok, true);
});

test("the fee preview adds 5% on top, with a ₦500 minimum", () => {
  assert.deepEqual(rehireFeePreview(4_000_000), {
    priceKobo: 4_000_000,
    businessFeeKobo: 200_000,
    businessPaysKobo: 4_200_000,
  });
  assert.deepEqual(rehireFeePreview(500_000), {
    priceKobo: 500_000,
    businessFeeKobo: 50_000,
    businessPaysKobo: 550_000,
  });
});

test("the limits are the plan's", () => {
  assert.deepEqual(REHIRE_LIMITS, {
    minPriceKobo: 500000,
    briefMin: 20,
    briefMax: 2000,
    noteMax: 500,
    reasonMin: 2,
    reasonMax: 200,
    offerDays: 5,
    minDaysAhead: 8,
  });
});

test("the state words say where an offer stands", () => {
  const now = new Date("2026-12-20T12:00:00Z");
  const at = (iso: string) => new Date(iso);
  assert.equal(
    rehireOfferWords("pending", at("2026-12-25T12:00:00Z"), now),
    "Waiting for an answer · Expires in 5 days",
  );
  assert.equal(
    rehireOfferWords("pending", at("2026-12-20T18:00:00Z"), now),
    "Waiting for an answer · Expires in 6 hours",
  );
  assert.equal(
    rehireOfferWords("pending", at("2026-12-20T12:30:00Z"), now),
    "Waiting for an answer · Expires in 1 hour",
  );
  assert.equal(
    rehireOfferWords("pending", at("2026-12-20T11:00:00Z"), now),
    "Ran out of time",
  );
  assert.equal(
    rehireOfferWords("accepted", at("2026-12-25T12:00:00Z"), now),
    "Accepted",
  );
  assert.equal(
    rehireOfferWords("declined", at("2026-12-25T12:00:00Z"), now),
    "Declined",
  );
  assert.equal(
    rehireOfferWords("lapsed", at("2026-12-19T12:00:00Z"), now),
    "Ran out of time",
  );
  assert.equal(
    rehireOfferWords("withdrawn", at("2026-12-25T12:00:00Z"), now),
    "Withdrawn",
  );
});

test("the refusals the offer functions raise have words that name a next step", () => {
  for (const code of [
    "offer_closed",
    "offer_limit_reached",
    "offer_dates_passed",
    "offer_not_allowed",
    "hire_not_rehireable",
    "open_offer_exists",
    "no_such_offer",
  ] as const) {
    assert.ok(refusalText(code).length > 20, code);
  }
});

test("the smallest price is the campaign minimum in kobo", () => {
  assert.equal(REHIRE_LIMITS.minPriceKobo, MIN_PRICE_NAIRA * KOBO_PER_NAIRA);
});

test("a content offer with every usage right ticked and every option set keeps each term as typed", () => {
  const terms: UgcTerms = {
    product: "Our new sandwich range",
    objective: "Make people hungry",
    content_format: "mixed",
    usage_platforms: ["instagram", "tiktok"],
    max_video_seconds: 45,
    deliverables_per_creator: 3,
    talking_points: ["Fresh bread", "Ready in a minute"],
    dos: ["Show the packaging"],
    donts: ["No other brands"],
    script_mode: "provided",
    script: "Open with the first bite.",
    languages: ["english", "pidgin"],
    equipment_note: "A phone with a clear camera is enough",
    samples_required: false,
    rights_organic_social: true,
    rights_paid_ads: true,
    rights_website: true,
    rights_product_pages: true,
    rights_email: true,
    rights_repost_by_others: true,
    rights_portfolio: false,
    rights_months: 24,
    rights_territory: "worldwide",
    post_on: [],
  };
  const result = checkRehireOffer(ugc({ terms: { ...terms } }), TODAY);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.offer.terms, terms);
});

// What the form sends, laid out as the campaign forms name their fields.
function offerForm(entries: [string, string][]): FormData {
  const form = new FormData();
  for (const [name, value] of entries) form.append(name, value);
  return form;
}

const sharedFields: [string, string][] = [
  ["title", "  More sandwich reels "],
  ["brief", "Show the new sandwich range again."],
  ["price", "40,000"],
  ["deliverBy", "2026-12-28"],
  ["note", "Same crew"],
];

test("an influencer offer form becomes an input, one deliverable per row", () => {
  const input = parseRehireOfferForm(
    offerForm([
      ["campaignType", "influencer"],
      ...sharedFields,
      ["deliverablePlatform", "instagram"],
      ["deliverableKind", "reel"],
      ["deliverableQuantity", "2"],
      ["deliverablePlatform", "tiktok"],
      ["deliverableKind", "video"],
      ["deliverableQuantity", "1"],
    ]),
  );
  assert.deepEqual(input, {
    campaignType: "influencer",
    title: "  More sandwich reels ",
    brief: "Show the new sandwich range again.",
    priceNaira: "40,000",
    deliverBy: "2026-12-28",
    note: "Same crew",
    deliverables: [
      { platform: "instagram", kind: "reel", quantity: "2" },
      { platform: "tiktok", kind: "video", quantity: "1" },
    ],
    terms: null,
    draftsRequired: false,
  });
});

test("a content offer form reads the UGC form's own field names and checks out", () => {
  const input = parseRehireOfferForm(
    offerForm([
      ["campaignType", "ugc"],
      ...sharedFields,
      ["product", "Our new sandwich range"],
      ["objective", "Make people hungry"],
      ["content_format", "video"],
      ["usage_platforms", "instagram"],
      ["usage_platforms", "tiktok"],
      ["max_video_seconds", "30"],
      ["deliverables_per_creator", "2"],
      ["talking_points", "Fresh bread"],
      ["talking_points", "Ready in a minute"],
      ["script_mode", "creator_writes"],
      ["languages", "english"],
      ["samples_required", "no"],
      ["rights_organic_social", "on"],
      ["rights_paid_ads", "on"],
      ["rights_months", "6"],
      ["rights_territory", "nigeria"],
      ["rights_portfolio", "yes"],
    ]),
  );
  assert.ok(input);
  assert.equal(input.campaignType, "ugc");
  assert.deepEqual(input.deliverables, []);
  const checked = checkRehireOffer(input, TODAY);
  assert.equal(checked.ok, true);
  if (!checked.ok) return;
  assert.equal(checked.offer.terms?.rights_paid_ads, true);
  assert.equal(checked.offer.terms?.rights_website, false);
  assert.equal(checked.offer.terms?.samples_required, false);
  assert.equal(checked.offer.terms?.rights_portfolio, true);
  assert.deepEqual(checked.offer.terms?.usage_platforms, [
    "instagram",
    "tiktok",
  ]);
  assert.deepEqual(checked.offer.terms?.talking_points, [
    "Fresh bread",
    "Ready in a minute",
  ]);
  assert.equal(checked.offer.terms?.rights_months, 6);
});

test("a content offer form with no end date and no tick on a right is refused with the form's own field", () => {
  const input = parseRehireOfferForm(
    offerForm([
      ["campaignType", "ugc"],
      ...sharedFields,
      ["product", "Our new sandwich range"],
      ["objective", "Make people hungry"],
      ["content_format", "video"],
      ["deliverables_per_creator", "2"],
      ["script_mode", "creator_writes"],
      ["rights_months", "none"],
      ["rights_territory", "nigeria"],
    ]),
  );
  assert.ok(input);
  const checked = checkRehireOffer(input, TODAY);
  assert.equal(checked.ok, false);
  if (checked.ok) return;
  assert.equal(checked.field, "rights");
});

test("a form with an unknown or missing offer type is not an offer", () => {
  assert.equal(parseRehireOfferForm(offerForm(sharedFields)), null);
  assert.equal(
    parseRehireOfferForm(offerForm([["campaignType", "per_click"]])),
    null,
  );
});

test("an influencer form that sends usage terms carries them to be refused", () => {
  const input = parseRehireOfferForm(
    offerForm([
      ["campaignType", "influencer"],
      ...sharedFields,
      ["deliverablePlatform", "instagram"],
      ["deliverableKind", "reel"],
      ["deliverableQuantity", "2"],
    ]),
  );
  assert.equal(input?.terms, null);
});

test("every refusal the offer functions can raise has words", () => {
  // The codes raised with errcode P0001 in the two offer migrations, read from
  // the migrations themselves so a new one can't slip in without words. The
  // standing check raises its code from a lookup, so those two are listed.
  const files = [
    "20261221100100_rehire_offer_functions.sql",
    "20261221100200_accept_rehire_offer.sql",
  ];
  const codes = new Set(["activity_paused", "account_suspended"]);
  for (const file of files) {
    const sql = readFileSync(
      new URL(`../../supabase/migrations/${file}`, import.meta.url),
      "utf8",
    );
    for (const match of sql.matchAll(
      /raise exception '([a-z_]+)'\s+using errcode = 'P0001'/g,
    )) {
      codes.add(match[1]);
    }
  }
  assert.ok(codes.size >= 15, `found only ${codes.size} codes`);
  for (const code of codes) {
    assert.ok(isRefusal(code), `${code} has no words`);
    assert.ok(rehireRefusalText(code as never).length > 20, code);
  }
});

test("the offer's own words say title, brief and note where the rate card's say brief", () => {
  assert.match(rehireRefusalText("brief_invalid"), /title/);
  assert.match(rehireRefusalText("brief_invalid"), /note/);
  assert.doesNotMatch(refusalText("brief_invalid"), /title/);
  assert.equal(rehireRefusalText("offer_closed"), refusalText("offer_closed"));
  assert.match(rehireRefusalText("offer_terms_invalid"), /terms|work/);
});

test("an unticked usage agreement on an offer says accept, not apply", () => {
  assert.match(rehireRefusalText("usage_terms_not_accepted"), /usage terms/);
  assert.doesNotMatch(rehireRefusalText("usage_terms_not_accepted"), /apply/);
});

// The "Work with them again" screens ----------------------------------------------------

const oldInfluencerHire = {
  title: "  Sandwich reels  ",
  brief: "  Show the new sandwich range in a short, fun video.  ",
  deliverables: [
    { platform: "instagram" as const, kind: "reel" as const, quantity: 2 },
  ],
  terms: null,
};

test("a prefill is tidied: stray spaces go from the text, empty list items are dropped", () => {
  const tidied = tidyRehirePrefill({
    ...oldInfluencerHire,
    terms: {
      ...ugcTerms,
      product: "  Sandwiches ",
      objective: " Make people hungry\n",
      talking_points: [" Fresh bread ", "", "   "],
      dos: ["  Smile "],
      script: "  Hello  ",
      equipment_note: "   ",
    },
  });
  assert.equal(tidied.title, "Sandwich reels");
  assert.equal(
    tidied.brief,
    "Show the new sandwich range in a short, fun video.",
  );
  assert.equal(tidied.terms?.product, "Sandwiches");
  assert.equal(tidied.terms?.objective, "Make people hungry");
  assert.deepEqual(tidied.terms?.talking_points, ["Fresh bread"]);
  assert.deepEqual(tidied.terms?.dos, ["Smile"]);
  assert.equal(tidied.terms?.script, "Hello");
  assert.equal(tidied.terms?.equipment_note, null);
});

test("a prefill is never cut: a long brief or too many lines are kept and flagged", () => {
  const longBrief = "x".repeat(2400);
  const tidied = tidyRehirePrefill({
    ...oldInfluencerHire,
    brief: longBrief,
    deliverables: Array.from({ length: 9 }, () => ({
      platform: "instagram" as const,
      kind: "reel" as const,
      quantity: 1,
    })),
  });
  assert.equal(tidied.brief.length, 2400);
  assert.equal(tidied.deliverables.length, 9);
  const notes = rehirePrefillNotes(tidied);
  assert.equal(
    notes.brief,
    "Your old brief is longer than an offer allows (2,000 characters). Shorten it to send.",
  );
  assert.equal(
    notes.deliverables,
    "Your old job lists 9 lines and an offer allows 6. Remove some to send.",
  );
});

test("a normal-sized old campaign has no notes, and neither does one right at the limits", () => {
  assert.deepEqual(rehirePrefillNotes(tidyRehirePrefill(oldInfluencerHire)), {
    brief: null,
    deliverables: null,
  });
  const atLimits = rehirePrefillNotes({
    ...oldInfluencerHire,
    brief: "y".repeat(2000),
    deliverables: Array.from(
      { length: 6 },
      () => oldInfluencerHire.deliverables[0],
    ),
  });
  assert.deepEqual(atLimits, { brief: null, deliverables: null });
});

test("a UGC prefill has no deliverable-lines note", () => {
  const notes = rehirePrefillNotes({
    brief: "z".repeat(3000),
    deliverables: [],
  });
  assert.equal(notes.deliverables, null);
  assert.ok(notes.brief);
});

test("an error with no input of its own is listed above the send button, once", () => {
  const spots = unplacedErrors(
    {
      title: "Give it a title of at least 5 characters.",
      script: "Remove the phone number from the script.",
      talking_points: "Use 10 points or fewer.",
      deliverables: "Use 6 lines or fewer.",
    },
    ["title", "brief", "deliverables"],
  );
  assert.deepEqual(spots, [
    "Remove the phone number from the script.",
    "Use 10 points or fewer.",
  ]);
  assert.deepEqual(unplacedErrors(undefined, ["title"]), []);
  assert.deepEqual(unplacedErrors({}, ["title"]), []);
});

test("sending a normal-sized old campaign's prefill unchanged, with a new date, is accepted", () => {
  // What the form posts when nothing is touched: the prefill's own values.
  const influencerForm = new FormData();
  const tidied = tidyRehirePrefill(oldInfluencerHire);
  influencerForm.set("campaignType", "influencer");
  influencerForm.set("title", tidied.title);
  influencerForm.set("brief", tidied.brief);
  influencerForm.set("price", "40,000");
  influencerForm.set("deliverBy", "2026-12-28");
  influencerForm.set("note", "");
  for (const d of tidied.deliverables) {
    influencerForm.append("deliverablePlatform", d.platform);
    influencerForm.append("deliverableKind", d.kind);
    influencerForm.append("deliverableQuantity", String(d.quantity));
  }
  const parsed = parseRehireOfferForm(influencerForm);
  assert.ok(parsed);
  const checked = checkRehireOffer(parsed, TODAY);
  assert.equal(checked.ok, true);

  // A content hire: stray spaces in its text are tidied away before posting.
  const messy = tidyRehirePrefill({
    title: " Zobo videos ",
    brief: "  Unbox the zobo bottles and show how easy they are to open.  ",
    deliverables: [],
    terms: { ...ugcTerms, product: " Zobo Fresh ", script: null },
  });
  const ugcForm = new FormData();
  ugcForm.set("campaignType", "ugc");
  ugcForm.set("title", messy.title);
  ugcForm.set("brief", messy.brief);
  ugcForm.set("price", "50,000");
  ugcForm.set("deliverBy", "2026-12-28");
  ugcForm.set("note", "");
  const terms = messy.terms!;
  for (const [key, value] of Object.entries(terms)) {
    if (Array.isArray(value)) {
      for (const item of value) ugcForm.append(key, item);
    } else if (key.startsWith("rights_") && typeof value === "boolean") {
      if (key === "rights_portfolio") ugcForm.set(key, value ? "yes" : "no");
      else if (value) ugcForm.set(key, "on");
    } else if (key === "samples_required") {
      ugcForm.set(key, value ? "yes" : "no");
    } else if (key === "rights_months") {
      ugcForm.set(key, value === null ? "none" : String(value));
    } else {
      ugcForm.set(key, value === null ? "" : String(value));
    }
  }
  const ugcParsed = parseRehireOfferForm(ugcForm);
  assert.ok(ugcParsed);
  const ugcChecked = checkRehireOffer(ugcParsed, TODAY);
  assert.equal(ugcChecked.ok, true);
  if (ugcChecked.ok) {
    assert.equal(ugcChecked.offer.terms?.product, "Zobo Fresh");
    assert.equal(ugcChecked.offer.terms?.rights_months, 6);
  }
});

test("the recap lists every content-brief field the form carries over", () => {
  const full: UgcTerms = {
    ...ugcTerms,
    content_format: "mixed",
    max_video_seconds: 45,
    usage_platforms: ["instagram", "tiktok"],
    talking_points: ["Fresh bread"],
    dos: ["Show the filling"],
    donts: ["Say cheap"],
    script_mode: "provided",
    script: "Open with the bread.",
    languages: ["english", "pidgin"],
    equipment_note: "A phone is fine.",
    samples_required: true,
  };
  assert.deepEqual(carriedTermsWords(full), [
    "video and images, up to 45 seconds",
    "for Instagram and TikTok",
    "your script",
    "in English and Pidgin",
    "talking points, dos and don’ts",
    "an equipment note",
    "a sample before filming",
  ]);
  // The pieces count is an input of its own on the form, so the recap never
  // repeats it (it would go stale as soon as it was edited).
  assert.ok(!carriedTermsWords(full).join(" ").includes(" 2 "));
  assert.deepEqual(
    carriedTermsWords({
      ...ugcTerms,
      content_format: "image",
      max_video_seconds: null,
      usage_platforms: [],
      talking_points: [],
      script_mode: "creator_writes",
      script: null,
      languages: [],
      equipment_note: null,
      samples_required: false,
    }),
    ["images", "the creator writes the script"],
  );
});

test("a pending offer reads once as waiting for an answer", () => {
  const words = rehireOfferWords(
    "pending",
    new Date("2026-12-25T12:00:00Z"),
    new Date("2026-12-20T12:00:00Z"),
  );
  assert.equal(words.startsWith("Waiting for an answer"), true);
  assert.equal(words.includes("Pending"), false);
});

test("the usage terms count as agreed only when the box was ticked", () => {
  const form = (entries: Record<string, string> = {}) =>
    new Map(Object.entries(entries)) as unknown as FormData;
  assert.equal(usageTermsTicked(form()), false);
  assert.equal(usageTermsTicked(form({ accept_usage_terms: "" })), false);
  assert.equal(usageTermsTicked(form({ accept_usage_terms: "true" })), false);
  assert.equal(usageTermsTicked(form({ accept_usage_terms: "on" })), true);
});
