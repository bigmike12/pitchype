import assert from "node:assert/strict";
import { test } from "node:test";

import { hubRewrites, siteRedirects } from "./hub-routing.ts";

test("no hub host means no rewrites: the app behaves as before", () => {
  assert.deepEqual(hubRewrites(""), { beforeFiles: [] });
});

test("hub paths are rewritten on the hub host, in order", () => {
  const { beforeFiles } = hubRewrites("pitchype.me");
  const onHub = beforeFiles.filter((rule) => rule.has);
  assert.deepEqual(
    onHub.map((rule) => [rule.source, rule.destination]),
    [
      ["/", "/hub"],
      ["/robots.txt", "/hub/robots"],
      ["/sitemap.xml", "/hub/sitemap"],
      ["/llms.txt", "/hub/llms.txt"],
      ["/hype/return", "/hub/hype/return"],
      ["/l/:id", "/hub/l/:id"],
      ["/api/hub/:path*", "/api/hub/:path*"],
      [
        "/:handle((?!(?:_next|hub|icon|apple-icon|opengraph-image|twitter-image|manifest)$)[^/.]+)",
        "/hub/:handle",
      ],
      [
        "/:handle((?!(?:_next|hub|icon|apple-icon|opengraph-image|twitter-image|manifest)$)[^/.]+)/report",
        "/hub/:handle/report",
      ],
      [
        "/:path((?!_next/|api/hub/|hub/|hype/return$|l/)[^/]+/.+)",
        "/hub/not-found",
      ],
    ],
  );
  for (const rule of onHub) {
    assert.deepEqual(rule.has, [{ type: "host", value: "pitchype\\.me" }]);
  }
});

test("the hub's own routes are a 404 on every other host", () => {
  const { beforeFiles } = hubRewrites("pitchype.me");
  const elsewhere = beforeFiles.filter((rule) => rule.missing);
  assert.deepEqual(elsewhere, [
    {
      source: "/hub/:path*",
      destination: "/hub-only-on-the-hub-domain",
      missing: [{ type: "host", value: "pitchype\\.me" }],
    },
    {
      source: "/hub",
      destination: "/hub-only-on-the-hub-domain",
      missing: [{ type: "host", value: "pitchype\\.me" }],
    },
  ]);
});

test("a port in HUB_HOST is dropped: Next matches the host name only", () => {
  const { beforeFiles } = hubRewrites("hub.localhost:3030");
  assert.deepEqual(beforeFiles[0].has, [
    { type: "host", value: "hub\\.localhost" },
  ]);
});

// Next keeps applying rewrites to an already rewritten path, so "/" → "/hub"
// must not then be read as the handle "hub" (it rendered /hub/hub).
test("the handle rule never matches a hub path or a framework path", () => {
  const { beforeFiles } = hubRewrites("pitchype.me");
  const handleRule = beforeFiles.find(
    (rule) => rule.destination === "/hub/:handle",
  );
  assert.ok(handleRule);
  const pattern = handleRule.source.match(/^\/:handle\((.*)\)$/)?.[1];
  assert.ok(pattern);
  const matches = (segment: string) => new RegExp(`^${pattern}$`).test(segment);
  for (const path of [
    "hub",
    "_next",
    "icon",
    "apple-icon",
    "opengraph-image",
  ]) {
    assert.equal(matches(path), false, path);
  }
  for (const handle of ["ada", "hubert", "iconic", "api-man"]) {
    assert.equal(matches(handle), true, handle);
  }
});

test("the old site's redirects never fire on the hub host, where those words are handles", () => {
  const redirects = siteRedirects("pitchype.me:3000");
  assert.deepEqual(
    redirects.map((rule) => [rule.source, rule.destination, rule.permanent]),
    [
      ["/services", "/for-business", true],
      ["/service", "/for-business", true],
      ["/home-services", "/for-business", true],
      ["/contact-us", "/contact", true],
      ["/contactus", "/contact", true],
    ],
  );
  for (const rule of redirects) {
    assert.deepEqual(rule.missing, [{ type: "host", value: "pitchype\\.me" }]);
  }
});

test("without a hub host the old redirects apply everywhere", () => {
  for (const rule of siteRedirects("")) assert.equal(rule.missing, undefined);
});
