// How one Next.js app serves two domains (Creator Hub design §7.1): on the hub
// host (pitchype.me) every path is rewritten into src/app/hub/*, and on any
// other host those pages don't exist. Rewrites, not the proxy, so the hub
// pages stay cached and the landing page stays static. Used by next.config.ts;
// a plain function so it can be tested.

type HostCondition = { type: "host"; value: string };
type Rewrite = {
  source: string;
  destination: string;
  has?: HostCondition[];
  missing?: HostCondition[];
};

// Single paths the framework serves itself (icons, social cards) that must
// keep working on the hub host. These words are reserved handles too.
// "hub" too: Next keeps applying rewrites to a rewritten path, so /hub (from
// "/") must not be taken for a handle.
const FRAMEWORK_PATHS =
  "_next|hub|icon|apple-icon|opengraph-image|twitter-image|manifest";

export function hubRewrites(hubHost: string): { beforeFiles: Rewrite[] } {
  // Next matches a host condition against the host name, without the port,
  // as a regular expression.
  const hostName = hubHost.split(":")[0].trim().toLowerCase();
  if (hostName === "") return { beforeFiles: [] };
  const host: HostCondition[] = [
    { type: "host", value: hostName.replace(/\./g, "\\.") },
  ];
  const onHub = (source: string, destination: string): Rewrite => ({
    source,
    destination,
    has: host,
  });
  // Any path that doesn't exist; the app's 404 answers.
  const nowhere = "/hub-only-on-the-hub-domain";

  return {
    beforeFiles: [
      onHub("/", "/hub"),
      onHub("/robots.txt", "/hub/robots"),
      onHub("/sitemap.xml", "/hub/sitemap"),
      onHub("/hype/return", "/hub/hype/return"),
      onHub("/l/:id", "/hub/l/:id"),
      onHub("/api/hub/:path*", "/api/hub/:path*"),
      onHub(`/:handle((?!(?:${FRAMEWORK_PATHS})$)[^/.]+)`, "/hub/:handle"),
      onHub(
        `/:handle((?!(?:${FRAMEWORK_PATHS})$)[^/.]+)/report`,
        "/hub/:handle/report",
      ),
      // Every other path with two or more parts (the rest of pitchype.com) is
      // a 404 here, so the site isn't served twice under two domains.
      onHub(
        "/:path((?!_next/|api/hub/|hub/|hype/return$|l/)[^/]+/.+)",
        "/hub/not-found",
      ),
      { source: "/hub/:path*", destination: nowhere, missing: host },
      { source: "/hub", destination: nowhere, missing: host },
    ],
  };
}
