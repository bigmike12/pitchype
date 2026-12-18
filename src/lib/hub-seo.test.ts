import assert from "node:assert/strict";
import { test } from "node:test";

import type { HubPageData } from "../components/hub/types.ts";
import {
  hubDescription,
  hubJsonLd,
  jsonLdScript,
  socialTarget,
} from "./hub-seo.ts";

const BASE: HubPageData = {
  handle: "tolu",
  displayName: "Tolu Eats",
  bio: null,
  photoUrl: null,
  coverUrl: null,
  hubBackgroundUrl: null,
  theme: "porcelain",
  accent: "violet",
  colours: null,
  sections: [],
  socials: [],
  links: [],
  rateCard: [],
  workSamples: [],
  workTitle: null,
  hypeEnabled: false,
  marketplacePublished: false,
  allowIndexing: true,
  updatedAt: "2026-12-05T10:00:00.000Z",
  supporters: [],
};

const URL = "https://pitchype.me/tolu";

test("a bio is the description, cut to fit a search result", () => {
  assert.equal(
    hubDescription({ ...BASE, bio: "Lagos food creator." }),
    "Lagos food creator.",
  );
  const long = hubDescription({ ...BASE, bio: "word ".repeat(80) });
  assert.ok(long.length <= 155, String(long.length));
  assert.ok(long.endsWith("…"));
});

test("no bio: the description says what the page has, from the page itself", () => {
  const description = hubDescription({
    ...BASE,
    sections: ["socials", "links"],
    socials: [
      { platform: "instagram", handle: "tolueats" },
      { platform: "tiktok", handle: "tolueats" },
      { platform: "facebook", url: "https://facebook.com/tolueats" },
    ],
    links: [
      {
        id: "1",
        title: "Recipes",
        url: "https://example.com",
        featured: false,
        thumbnailUrl: null,
      },
    ],
  });
  assert.equal(
    description,
    "Tolu Eats (@tolu) on Pitchype: Instagram, TikTok, Facebook and links.",
  );
});

test("no bio and a rate card: it says the prices are there", () => {
  const description = hubDescription({
    ...BASE,
    sections: ["rate_card"],
    marketplacePublished: true,
    rateCard: [
      {
        id: "r1",
        platform: "instagram",
        kind: "reel",
        priceKobo: 5_000_000,
        turnaroundDays: 7,
        note: null,
      },
    ],
  });
  assert.equal(
    description,
    "Tolu Eats (@tolu) on Pitchype: rates for sponsored posts.",
  );
});

test("a section the creator has switched off is not described", () => {
  const description = hubDescription({
    ...BASE,
    sections: [],
    socials: [{ platform: "instagram", handle: "tolueats" }],
    links: [
      {
        id: "1",
        title: "Recipes",
        url: "https://example.com",
        featured: false,
        thumbnailUrl: null,
      },
    ],
  });
  assert.equal(description, "Tolu Eats (@tolu) on Pitchype.");
});

test("rates are described only while the page shows them, which needs a marketplace listing", () => {
  const description = hubDescription({
    ...BASE,
    sections: ["rate_card"],
    marketplacePublished: false,
    rateCard: [
      {
        id: "r1",
        platform: "instagram",
        kind: "reel",
        priceKobo: 5_000_000,
        turnaroundDays: 7,
        note: null,
      },
    ],
  });
  assert.equal(description, "Tolu Eats (@tolu) on Pitchype.");
});

test("no bio and an empty page still reads as a sentence", () => {
  assert.equal(hubDescription(BASE), "Tolu Eats (@tolu) on Pitchype.");
});

test("social links go to the platform's profile, or the address the creator gave", () => {
  assert.deepEqual(
    socialTarget({ platform: "instagram", handle: "tolueats" }),
    { href: "https://www.instagram.com/tolueats/", label: "Instagram" },
  );
  assert.deepEqual(
    socialTarget({ platform: "website", url: "https://tolu.example" }),
    { href: "https://tolu.example", label: "Website" },
  );
});

test("the structured data is a profile page about one person", () => {
  const data = hubJsonLd(
    {
      ...BASE,
      bio: "Lagos food creator.",
      photoUrl: "https://files.example/tolu.webp",
      sections: ["socials"],
      socials: [
        { platform: "instagram", handle: "tolueats" },
        { platform: "website", url: "https://tolu.example" },
      ],
    },
    URL,
  );
  assert.deepEqual(data, {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: URL,
    dateModified: "2026-12-05T10:00:00.000Z",
    mainEntity: {
      "@type": "Person",
      name: "Tolu Eats",
      alternateName: "@tolu",
      url: URL,
      description: "Lagos food creator.",
      image: "https://files.example/tolu.webp",
      sameAs: ["https://www.instagram.com/tolueats/", "https://tolu.example"],
    },
  });
});

test("structured data leaves out what the page doesn't have", () => {
  const person = hubJsonLd(BASE, URL).mainEntity as Record<string, unknown>;
  for (const key of ["description", "image", "sameAs"]) {
    assert.ok(!(key in person), `${key} should be left out`);
  }
});

test("structured data lists no profiles the creator has switched off", () => {
  const person = hubJsonLd(
    { ...BASE, socials: [{ platform: "instagram", handle: "tolueats" }] },
    URL,
  ).mainEntity as Record<string, unknown>;
  assert.ok(!("sameAs" in person));
});

test("a bio can't close the script tag it's printed in", () => {
  const script = jsonLdScript(
    hubJsonLd({ ...BASE, bio: "</script><script>alert(1)</script>" }, URL),
  );
  assert.ok(!script.includes("</script>"));
  assert.ok(!script.includes("<"));
  assert.equal(
    (JSON.parse(script) as { mainEntity: { description: string } }).mainEntity
      .description,
    "</script><script>alert(1)</script>",
  );
});
