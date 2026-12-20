import assert from "node:assert/strict";
import { test } from "node:test";

import { refusalText } from "./refusals.ts";
import { parseRateRequest } from "./rate-card.ts";
import {
  checkRehireOffer,
  REHIRE_LIMITS,
  rehireFeePreview,
  rehireOfferWords,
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
