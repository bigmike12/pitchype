// Staging (and any other copy of the site that must not turn up in search)
// sets HIDE_FROM_SEARCH=true. Every response then carries X-Robots-Tag
// noindex, and the sitemap is empty. robots.txt is left open on purpose: a
// crawler that's blocked from a page never sees its noindex header.

type HeaderRule = {
  source: string;
  headers: { key: string; value: string }[];
};

type Env = Record<string, string | undefined>;

export function hideFromSearch(env: Env = process.env): boolean {
  return env.HIDE_FROM_SEARCH === "true";
}

export function searchHeaderRules(env: Env = process.env): HeaderRule[] {
  if (!hideFromSearch(env)) return [];
  return [
    {
      source: "/:path*",
      headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
    },
  ];
}
