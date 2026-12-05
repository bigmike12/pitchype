import assert from "node:assert/strict";
import { test } from "node:test";

import { HOME_FAQ } from "./faq.ts";
import { buildHubLlmsTxt, buildLlmsTxt } from "./llms.ts";
import { CONTACT_EMAIL, HUB_URL, SITE_DESCRIPTION, SITE_URL } from "./site.ts";

const text = buildLlmsTxt();
const hubText = buildHubLlmsTxt();

test("follows the llms.txt shape: a title, a one-line summary, then sections", () => {
  const lines = text.split("\n");
  assert.equal(lines[0], "# Pitchype");
  assert.equal(lines[2], `> ${SITE_DESCRIPTION}`);
  assert.ok(text.includes("\n## Pages\n"));
  assert.ok(text.includes("\n## Frequently asked questions\n"));
});

test("every link is an absolute link on one of our own sites", () => {
  const links = [...text.matchAll(/\]\((\S+?)\)/g)].map((match) => match[1]);
  assert.ok(links.length >= 5);
  for (const link of links) {
    assert.ok(
      link.startsWith(`${SITE_URL}/`) || link.startsWith(`${HUB_URL}/`),
      `${link} is not on ${SITE_URL} or ${HUB_URL}`,
    );
  }
});

test("points to the creator pages and their sitemap", () => {
  assert.ok(text.includes("\n## Creator pages\n"));
  assert.ok(text.includes(`](${HUB_URL}/sitemap.xml)`));
  assert.ok(text.includes(`](${HUB_URL}/llms.txt)`));
});

test("lists the public pages and the sitemap", () => {
  for (const path of [
    "/",
    "/for-business",
    "/for-creators",
    "/how-escrow-works",
    "/pricing",
    "/creators",
    "/contact",
    "/sitemap.xml",
  ]) {
    assert.ok(text.includes(`](${SITE_URL}${path})`), `missing ${path}`);
  }
});

test("leaves out pages that are drafts or signed-in only", () => {
  for (const path of ["/privacy", "/terms", "/login", "/signup", "/home"]) {
    assert.ok(
      !text.includes(`${SITE_URL}${path}`),
      `${path} should not be listed`,
    );
  }
  assert.ok(!text.includes("/admin"));
  assert.ok(!text.includes("/api/"));
});

test("repeats the site's own questions and answers, word for word", () => {
  for (const { question, answer } of HOME_FAQ) {
    assert.ok(text.includes(question), question);
    assert.ok(text.includes(answer), question);
  }
});

test("says what stays private on a creator's profile, and what is public by choice", () => {
  assert.match(text, /handles.*social accounts.*signed-in businesses/i);
  // Rates are public only for a creator who publishes a rate card.
  assert.match(text, /publish.*rate card.*public/i);
  assert.doesNotMatch(text, /handles.*rates.*signed-in businesses/i);
});

test("ends with the contact address and a single newline", () => {
  assert.ok(text.includes(CONTACT_EMAIL));
  assert.ok(text.endsWith("\n") && !text.endsWith("\n\n"));
});

test("the creator page file follows the llms.txt shape and names the site", () => {
  const lines = hubText.split("\n");
  assert.equal(lines[0], "# Pitchype Creator Hub");
  assert.match(lines[2], /^> /);
  assert.ok(hubText.includes("\n## Pages\n"));
  assert.ok(hubText.includes(`${HUB_URL}/{handle}`));
});

test("the creator page file links only to our own sites and lists the sitemap", () => {
  const links = [...hubText.matchAll(/\]\((\S+?)\)/g)].map((m) => m[1]);
  assert.ok(links.length >= 3);
  for (const link of links) {
    assert.ok(
      link.startsWith(`${SITE_URL}/`) || link.startsWith(`${HUB_URL}/`),
      link,
    );
  }
  assert.ok(hubText.includes(`](${HUB_URL}/sitemap.xml)`));
  assert.ok(hubText.includes(`](${SITE_URL}/llms.txt)`));
});

test("the creator page file says what a page can show, and that creators can opt out", () => {
  assert.match(hubText, /links/i);
  assert.match(hubText, /rate card/i);
  assert.match(hubText, /Hype/);
  assert.match(hubText, /opt out|not indexed|choose.*not/i);
  assert.ok(!hubText.includes("/admin") && !hubText.includes("/api/"));
  assert.ok(hubText.endsWith("\n") && !hubText.endsWith("\n\n"));
});
