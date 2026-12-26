import type { MetadataRoute } from "next";
import { connection } from "next/server";

import { listIndexableCreators } from "@/lib/db/creators";
import { hideFromSearch } from "@/lib/search-visibility";
import { SITE_URL } from "@/lib/site";
import { BUSINESS_PAGE, CREATOR_PAGE } from "@/lib/signup-link";

// The landing page, the two audience pages, the creator directory, the
// escrow, pricing and contact pages, and each creator who may be indexed.
// Built per request so a newly published profile shows up straight away.
// The privacy notice and terms are listed too.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (hideFromSearch()) return [];
  await connection();
  const home = {
    url: `${SITE_URL}/`,
    changeFrequency: "weekly",
    priority: 1,
  } as const;

  let creators: { slug: string; updatedAt: string }[] = [];
  try {
    creators = await listIndexableCreators();
  } catch (error) {
    // A database hiccup shouldn't take the whole sitemap down.
    console.error(
      "sitemap: creators lookup failed",
      error instanceof Error ? error.message : error,
    );
  }
  // The directory page is listed even while it's empty, so the search engines
  // find it from the start (docs/TODO.md).
  return [
    home,
    ...[BUSINESS_PAGE, CREATOR_PAGE].map((page) => ({
      url: `${SITE_URL}${page}`,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
    { url: `${SITE_URL}/creators`, changeFrequency: "daily", priority: 0.8 },
    {
      url: `${SITE_URL}/how-escrow-works`,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    { url: `${SITE_URL}/pricing`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/contact`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/privacy`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/terms`, changeFrequency: "yearly", priority: 0.3 },
    ...creators.map((creator) => ({
      url: `${SITE_URL}/creators/${creator.slug}`,
      lastModified: creator.updatedAt,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
  ];
}
