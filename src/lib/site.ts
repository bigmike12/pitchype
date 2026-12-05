export const SITE_NAME = "Pitchype";

// Absolute URL for canonical links, the sitemap, robots.txt and social cards.
// Falls back to Vercel's production domain so a missing env var never ships
// localhost canonicals, then to localhost for development.
export const SITE_URL = (
  process.env.NEXT_PUBLIC_APP_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3030")
).replace(/\/+$/, "");

// The Creator Hub's own domain (pitchype.me), where each creator's page lives
// at /<handle>. HUB_HOST is the host the app answers hub pages on
// (next.config.ts rewrites); unset means hub pages are off.
export const HUB_URL = (
  process.env.NEXT_PUBLIC_HUB_URL || "https://pitchype.me"
).replace(/\/+$/, "");
export const HUB_HOST = process.env.HUB_HOST ?? "";

// The team inbox; the contact form sends here too.
export const CONTACT_EMAIL = "hello@pitchype.com";

// Official profiles: footer links, the JSON-LD `sameAs` list and the X card.
// Keep these as clean profile URLs, without share-sheet tracking parameters.
export const SOCIAL_PROFILES = [
  { label: "LinkedIn", url: "https://www.linkedin.com/company/pitchype" },
  { label: "X (Twitter)", url: "https://x.com/pitchype" },
  { label: "Instagram", url: "https://www.instagram.com/pitchype" },
] as const;

export const X_HANDLE = "@pitchype";

export const SITE_DESCRIPTION =
  "Pitchype connects businesses with micro and nano creators for paid campaigns. Agree the price up front and pay through escrow: the money is held until the work is approved or 7 days pass.";
