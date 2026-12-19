import assert from "node:assert/strict";
import { test } from "node:test";

import {
  combineChecks,
  parseUrlhausHostAnswer,
  parseUrlhausUrlAnswer,
  parseWebRiskAnswer,
} from "./url-scan.ts";

test("Web Risk: an empty answer is clean, a threat names the lists", () => {
  assert.deepEqual(parseWebRiskAnswer({}), { verdict: "clean" });
  assert.deepEqual(
    parseWebRiskAnswer({
      threat: { threatTypes: ["MALWARE", "SOCIAL_ENGINEERING"] },
    }),
    { verdict: "unsafe", threats: ["MALWARE", "SOCIAL_ENGINEERING"] },
  );
});

test("Web Risk: an error body or odd shape is not an answer", () => {
  for (const body of [{ error: { code: 403 } }, { threat: {} }, null, "x"]) {
    assert.deepEqual(parseWebRiskAnswer(body), { verdict: "unscanned" });
  }
});

test("URLhaus url: listed is unsafe, no results is clean, anything else is no answer", () => {
  assert.equal(parseUrlhausUrlAnswer({ query_status: "ok" }).verdict, "unsafe");
  assert.equal(
    parseUrlhausUrlAnswer({ query_status: "no_results" }).verdict,
    "clean",
  );
  for (const status of ["invalid_url", "http_post_expected", undefined]) {
    assert.equal(
      parseUrlhausUrlAnswer({ query_status: status }).verdict,
      "unscanned",
    );
  }
  assert.equal(parseUrlhausUrlAnswer(null).verdict, "unscanned");
});

test("URLhaus host: an online listed URL flags the host", () => {
  const answer = parseUrlhausHostAnswer({
    query_status: "ok",
    urls: [{ url_status: "offline" }, { url_status: "online" }],
    blacklists: { surbl: "not listed", spamhaus_dbl: "not listed" },
  });
  assert.deepEqual(answer, { verdict: "unsafe", threats: ["MALWARE_HOST"] });
});

test("URLhaus host: only offline URLs and no blocklist is clean", () => {
  assert.equal(
    parseUrlhausHostAnswer({
      query_status: "ok",
      urls: [{ url_status: "offline" }],
      blacklists: { surbl: "not listed", spamhaus_dbl: "not listed" },
    }).verdict,
    "clean",
  );
  assert.equal(
    parseUrlhausHostAnswer({ query_status: "no_results" }).verdict,
    "clean",
  );
});

test("URLhaus host: a domain blocklist flags it, an IP host has no blocklists", () => {
  assert.deepEqual(
    parseUrlhausHostAnswer({
      query_status: "ok",
      urls: [],
      blacklists: { surbl: "not listed", spamhaus_dbl: "phishing_domain" },
    }),
    { verdict: "unsafe", threats: ["SPAMHAUS_DBL:PHISHING_DOMAIN"] },
  );
  assert.equal(
    parseUrlhausHostAnswer({ query_status: "ok", urls: [] }).verdict,
    "clean",
  );
});

test("URLhaus host: an invalid host or odd shape is no answer", () => {
  assert.equal(
    parseUrlhausHostAnswer({ query_status: "invalid_host" }).verdict,
    "unscanned",
  );
  assert.equal(parseUrlhausHostAnswer(null).verdict, "unscanned");
});

test("combining: any scanner flagging wins, clean needs every scanner", () => {
  const clean = { verdict: "clean" } as const;
  const bad = { verdict: "unsafe" as const, threats: ["MALWARE"] };
  const none = { verdict: "unscanned" } as const;
  assert.deepEqual(combineChecks([]), { verdict: "unscanned" });
  assert.deepEqual(
    combineChecks([
      { provider: "a", check: clean },
      { provider: "b", check: bad },
    ]),
    { verdict: "unsafe", threats: ["MALWARE"], providers: ["b"] },
  );
  assert.deepEqual(
    combineChecks([
      { provider: "a", check: clean },
      { provider: "b", check: none },
    ]),
    { verdict: "unscanned" },
  );
  assert.deepEqual(
    combineChecks([
      { provider: "a", check: clean },
      { provider: "b", check: clean },
    ]),
    { verdict: "clean", providers: ["a", "b"] },
  );
  // A flag wins even when another scanner didn't answer.
  assert.equal(
    combineChecks([
      { provider: "a", check: none },
      { provider: "b", check: bad },
    ]).verdict,
    "unsafe",
  );
});
