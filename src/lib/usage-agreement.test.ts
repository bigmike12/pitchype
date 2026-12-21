import assert from "node:assert/strict";
import { test } from "node:test";

import { readUsageAgreement } from "./usage-agreement.ts";

const TERMS = {
  product: "Zobo Fresh 500ml",
  objective: "Show how easy it is to drink",
  content_format: "video",
  usage_platforms: ["instagram"],
  max_video_seconds: 45,
  deliverables_per_creator: 2,
  talking_points: [],
  dos: [],
  donts: [],
  script_mode: "creator_writes",
  script: null,
  languages: [],
  equipment_note: null,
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
};

const GOOD = {
  terms: TERMS,
  creator_accepted_at: "2026-12-17T19:30:48.907625+00:00",
  business_approved_at: "2026-12-19T19:48:00+00:00",
  licence: { state: "pending", starts_at: null, ends_at: null },
};

test("SQL null is no agreement, which is every influencer hire", () => {
  assert.deepEqual(readUsageAgreement(null), { kind: "none" });
});

test("a complete agreement reads as ok with the terms and licence", () => {
  const read = readUsageAgreement(GOOD);
  assert.equal(read.kind, "ok");
  if (read.kind !== "ok") return;
  assert.equal(read.agreement.terms.deliverables_per_creator, 2);
  assert.equal(read.agreement.creatorAcceptedAt, GOOD.creator_accepted_at);
  assert.equal(read.agreement.licence.state, "pending");
});

test("a missing business approval time is still a good agreement", () => {
  const read = readUsageAgreement({ ...GOOD, business_approved_at: null });
  assert.equal(read.kind, "ok");
  if (read.kind === "ok") assert.equal(read.agreement.businessApprovedAt, null);
});

test("an agreement that is there but can't be read is malformed, never none", () => {
  const broken = [
    {},
    "text",
    42,
    [],
    { ...GOOD, terms: null },
    { ...GOOD, terms: { ...TERMS, content_format: "audio" } },
    { ...GOOD, terms: { ...TERMS, deliverables_per_creator: "two" } },
    { ...GOOD, terms: { ...TERMS, rights_territory: "mars" } },
    { ...GOOD, creator_accepted_at: null },
    { ...GOOD, creator_accepted_at: 5 },
    { ...GOOD, licence: null },
    { ...GOOD, licence: { state: "forever", starts_at: null, ends_at: null } },
    { ...GOOD, licence: { starts_at: null, ends_at: null } },
  ];
  for (const data of broken) {
    assert.deepEqual(
      readUsageAgreement(data as never),
      { kind: "malformed" },
      JSON.stringify(data),
    );
  }
});

test("every licence state is accepted", () => {
  for (const state of ["none", "pending", "active", "ended"]) {
    const read = readUsageAgreement({
      ...GOOD,
      licence: { state, starts_at: null, ends_at: null },
    });
    assert.equal(read.kind, "ok", state);
  }
});

test("an agreement frozen before post_on existed reads as ok with no posting platforms", () => {
  const read = readUsageAgreement(GOOD);
  assert.equal(read.kind, "ok");
  if (read.kind === "ok") assert.deepEqual(read.agreement.terms.post_on, []);
});

test("a frozen agreement keeps the platforms the creator agreed to post on", () => {
  const read = readUsageAgreement({
    ...GOOD,
    terms: { ...TERMS, post_on: ["tiktok", "instagram"] },
  });
  assert.equal(read.kind, "ok");
  if (read.kind === "ok") {
    assert.deepEqual(read.agreement.terms.post_on, ["tiktok", "instagram"]);
  }
});

test("a null post_on is none, like an absent one", () => {
  const read = readUsageAgreement({ ...GOOD, terms: { ...TERMS, post_on: null } });
  assert.equal(read.kind, "ok");
  if (read.kind === "ok") assert.deepEqual(read.agreement.terms.post_on, []);
});

test("an empty post_on is read as given", () => {
  const read = readUsageAgreement({ ...GOOD, terms: { ...TERMS, post_on: [] } });
  assert.equal(read.kind, "ok");
  if (read.kind === "ok") assert.deepEqual(read.agreement.terms.post_on, []);
});

test("a post_on that is present but unreadable is malformed, never shortened", () => {
  const broken = [
    "tiktok",
    { tiktok: true },
    5,
    true,
    ["tiktok", "facebook"],
    ["facebook"],
    ["tiktok", 7],
    ["tiktok", null],
    [["tiktok"]],
  ];
  for (const post_on of broken) {
    assert.deepEqual(
      readUsageAgreement({ ...GOOD, terms: { ...TERMS, post_on } } as never),
      { kind: "malformed" },
      JSON.stringify(post_on),
    );
  }
});
