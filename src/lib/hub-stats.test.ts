import assert from "node:assert/strict";
import { test } from "node:test";

import { hashVisitor } from "./clicks.ts";
import {
  handleHubLinkHit,
  hubVisitorHash,
  isLikelyBot,
  type HubLinkDeps,
} from "./hub-stats.ts";

const SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const LINK_ID = "5537f215-fb57-47f6-86f8-0c6275f24c5e";
const URL_ = "https://www.youtube.com/@adatest";

test("a hub visitor's hash is stable, differs by IP and never holds the IP", () => {
  const a = hubVisitorHash("s3cret", "102.89.4.7", SAFARI);
  assert.equal(a, hubVisitorHash("s3cret", "102.89.4.7", SAFARI));
  assert.notEqual(a, hubVisitorHash("s3cret", "102.89.4.8", SAFARI));
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.ok(!a.includes("102.89.4.7"));
});

test("a hub visitor's hash differs from the tracked-link hash of the same visitor", () => {
  assert.notEqual(
    hubVisitorHash("s3cret", "102.89.4.7", SAFARI),
    hashVisitor("s3cret", "102.89.4.7", SAFARI),
  );
});

test("bots, previews and prefetches are not counted; a browser is", () => {
  const headers = (init: Record<string, string>) => new Headers(init);
  assert.equal(isLikelyBot("GET", headers({ "user-agent": SAFARI })), false);
  assert.equal(isLikelyBot("HEAD", headers({ "user-agent": SAFARI })), true);
  assert.equal(isLikelyBot("GET", headers({})), true);
  assert.equal(
    isLikelyBot("GET", headers({ "user-agent": "Googlebot/2.1" })),
    true,
  );
  assert.equal(
    isLikelyBot("GET", headers({ "user-agent": "WhatsApp/2.23" })),
    true,
  );
  assert.equal(
    isLikelyBot("GET", headers({ "user-agent": SAFARI, purpose: "prefetch" })),
    true,
  );
});

function deps(over: Partial<HubLinkDeps> = {}) {
  const calls = { visitors: [] as (string | null)[], logs: [] as string[] };
  const d: HubLinkDeps = {
    secret: "s3cret",
    click: async (_link, visitor) => {
      calls.visitors.push(visitor);
      return URL_;
    },
    log: (line) => calls.logs.push(line),
    ...over,
  };
  return { d, calls };
}

function hit(init: { id?: string; method?: string; ua?: string } = {}) {
  return {
    linkId: init.id ?? LINK_ID,
    method: init.method ?? "GET",
    ip: "102.89.4.7",
    headers: new Headers({ "user-agent": init.ua ?? SAFARI }),
  };
}

test("a person's click is recorded with their hash, then redirected", async () => {
  const { d, calls } = deps();
  assert.deepEqual(await handleHubLinkHit(hit(), d), {
    status: 302,
    location: URL_,
  });
  assert.deepEqual(calls.visitors, [
    hubVisitorHash("s3cret", "102.89.4.7", SAFARI),
  ]);
});

test("a bot is redirected without being recorded", async () => {
  const { d, calls } = deps();
  assert.deepEqual(await handleHubLinkHit(hit({ ua: "Googlebot/2.1" }), d), {
    status: 302,
    location: URL_,
  });
  assert.deepEqual(calls.visitors, [null]);
});

test("a click whose recording fails still redirects", async () => {
  let tries = 0;
  const { d, calls } = deps({
    click: async (_link, visitor) => {
      tries += 1;
      if (visitor !== null) throw new Error("db down");
      return URL_;
    },
  });
  assert.deepEqual(await handleHubLinkHit(hit(), d), {
    status: 302,
    location: URL_,
  });
  assert.equal(tries, 2);
  assert.equal(calls.logs.length, 1);
});

test("without the secret nothing is recorded, and it's logged", async () => {
  const { d, calls } = deps({ secret: undefined });
  assert.equal((await handleHubLinkHit(hit(), d)).status, 302);
  assert.deepEqual(calls.visitors, [null]);
  assert.equal(calls.logs.length, 1);
});

test("an unknown link, a hidden hub or a malformed id is a 404", async () => {
  assert.deepEqual(
    await handleHubLinkHit(hit(), deps({ click: async () => null }).d),
    { status: 404 },
  );
  const { d, calls } = deps();
  assert.deepEqual(await handleHubLinkHit(hit({ id: "not-a-uuid" }), d), {
    status: 404,
  });
  assert.deepEqual(calls.visitors, []);
});
