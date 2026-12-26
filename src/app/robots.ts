import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site";
import { hideFromSearch } from "@/lib/search-visibility";

// Signed-in areas and the API stay out of search. They're also marked noindex
// in the page metadata, but a crawler can only see that if it's allowed in.
const PRIVATE_PATHS = [
  "/admin",
  "/account",
  "/applications",
  "/business",
  "/campaigns",
  "/home",
  "/inbox",
  "/onboarding",
  "/profile",
  "/wallet",
  "/api/",
  "/auth/",
  // Creators' tracked links: a crawler following one would only add noise.
  "/r/",
];

export default function robots(): MetadataRoute.Robots {
  // Hidden copies (HIDE_FROM_SEARCH) keep the rules open so crawlers can read
  // the noindex header, and list no sitemap.
  return {
    rules: { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
    ...(hideFromSearch() ? {} : { sitemap: `${SITE_URL}/sitemap.xml` }),
  };
}
