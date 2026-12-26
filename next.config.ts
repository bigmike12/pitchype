import type { NextConfig } from "next";

import { hubRewrites, siteRedirects } from "./src/lib/hub-routing";
import { securityHeaderRules } from "./src/lib/security-headers";
import { searchHeaderRules } from "./src/lib/search-visibility";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // The Creator Hub's domain (pitchype.me) is served from src/app/hub/*;
  // without HUB_HOST there are no rewrites and the hub pages are off.
  async rewrites() {
    return hubRewrites(process.env.HUB_HOST ?? "");
  },
  async redirects() {
    return siteRedirects(process.env.HUB_HOST ?? "");
  },
  async headers() {
    return [...securityHeaderRules(), ...searchHeaderRules()];
  },
  experimental: {
    serverActions: {
      // Profile photos are up to 5MB (plus form overhead) when the browser
      // can't shrink them first. Vercel itself stops request bodies at 4.5MB.
      bodySizeLimit: "6mb",
    },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
