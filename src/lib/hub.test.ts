import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  checkHubLink,
  checkSections,
  checkSocialUrl,
  flowSections,
  contrastRatio,
  HUB_ACCENTS,
  HUB_SECTION_LABELS,
  HUB_SECTIONS,
  checkWorkTitle,
  HUB_THEMES,
  linkIcon,
} from "./hub.ts";

test("a plain https link is accepted and tidied", () => {
  assert.deepEqual(
    checkHubLink({ title: "  My videos ", url: " https://youtube.com/@ada " }),
    {
      ok: true,
      value: { title: "My videos", url: "https://youtube.com/@ada" },
    },
  );
});

test("links must be https, short enough and not a contact route", () => {
  const cases: [{ title: string; url: string }, string][] = [
    [{ title: "Site", url: "http://example.com" }, "url"],
    [{ title: "Mail", url: "mailto:ada@example.com" }, "url"],
    [{ title: "Call", url: "tel:+2348031234567" }, "url"],
    [{ title: "Text", url: "sms:+2348031234567" }, "url"],
    [{ title: "Site", url: "not a url" }, "url"],
    [{ title: "Site", url: `https://example.com/${"a".repeat(2048)}` }, "url"],
    [{ title: "Chat", url: "https://wa.me/2348031234567" }, "blocked_host"],
    [
      { title: "Chat", url: "https://api.whatsapp.com/send?phone=1" },
      "blocked_host",
    ],
    [{ title: "Group", url: "https://chat.whatsapp.com/abc" }, "blocked_host"],
    [{ title: "Channel", url: "https://t.me/ada" }, "blocked_host"],
    [{ title: "Call 08031234567", url: "https://example.com" }, "contact"],
    [
      { title: "Site", url: "https://example.com/?to=ada@example.com" },
      "contact",
    ],
    [{ title: "", url: "https://example.com" }, "title"],
    [{ title: "a".repeat(61), url: "https://example.com" }, "title"],
  ];
  for (const [input, error] of cases) {
    assert.deepEqual(checkHubLink(input), { ok: false, error }, input.url);
  }
});

test("a social link must be on that platform's site", () => {
  assert.equal(checkSocialUrl("facebook", "https://evil.com/ada"), false);
  assert.equal(
    checkSocialUrl("facebook", "https://www.facebook.com/ada"),
    true,
  );
  assert.equal(
    checkSocialUrl("facebook", "https://facebook.com.evil.com"),
    false,
  );
  assert.equal(checkSocialUrl("threads", "https://www.threads.net/@ada"), true);
  assert.equal(
    checkSocialUrl("snapchat", "https://snapchat.com/add/ada"),
    true,
  );
  assert.equal(
    checkSocialUrl("linkedin", "https://ng.linkedin.com/in/ada"),
    true,
  );
  assert.equal(
    checkSocialUrl("spotify", "https://open.spotify.com/artist/1"),
    true,
  );
  assert.equal(checkSocialUrl("spotify", "https://spotify.evil.com"), false);
  assert.equal(checkSocialUrl("website", "https://ada.example.com"), true);
  assert.equal(checkSocialUrl("website", "http://ada.example.com"), false);
  assert.equal(checkSocialUrl("website", "https://wa.me/234803"), false);
});

test("links get an icon from known sites, else a plain link", () => {
  assert.equal(linkIcon("https://www.youtube.com/x"), "youtube");
  assert.equal(linkIcon("https://youtu.be/x"), "youtube");
  assert.equal(linkIcon("https://instagram.com/ada"), "instagram");
  assert.equal(linkIcon("https://www.tiktok.com/@ada"), "tiktok");
  assert.equal(linkIcon("https://x.com/ada"), "x");
  assert.equal(linkIcon("https://open.spotify.com/x"), "headphones");
  assert.equal(linkIcon("https://example.com"), "link");
  assert.equal(linkIcon("not a url"), "link");
});

test("sections are a distinct list of known sections", () => {
  assert.deepEqual(checkSections(["links", "hype"]), ["links", "hype"]);
  assert.equal(checkSections(["links", "links"]), null);
  assert.equal(checkSections(["links", "shop"]), null);
  assert.deepEqual(checkSections([]), []);
  assert.equal(HUB_SECTIONS.length, 7);
  assert.deepEqual(checkSections(["work", "rate_card"]), ["work", "rate_card"]);
  assert.equal(HUB_SECTION_LABELS.work, "Work");
  assert.deepEqual(checkSections(["links", "rate_card"]), [
    "links",
    "rate_card",
  ]);
  assert.equal(
    HUB_SECTIONS.indexOf("rate_card"),
    HUB_SECTIONS.indexOf("links") + 1,
  );
  assert.equal(HUB_SECTION_LABELS.rate_card, "Rate card");
});

test("contrastRatio matches WCAG's figures", () => {
  assert.equal(Math.round(contrastRatio("#000000", "#ffffff") * 10) / 10, 21);
  assert.equal(contrastRatio("#777777", "#777777"), 1);
});

test("every accent is readable on every theme", () => {
  for (const [themeName, theme] of Object.entries(HUB_THEMES)) {
    for (const accent of HUB_ACCENTS) {
      const colours = theme.accents[accent];
      assert.ok(
        contrastRatio(colours.buttonText, colours.accent) >= 4.5,
        `${themeName}/${accent}: button text on the accent`,
      );
      for (const background of theme.backgrounds) {
        assert.ok(
          contrastRatio(colours.accent, background) >= 3,
          `${themeName}/${accent}: the accent on ${background}`,
        );
      }
    }
    for (const background of [...theme.backgrounds, theme.card]) {
      assert.ok(
        contrastRatio(theme.ink, background) >= 7,
        `${themeName}: ink on ${background}`,
      );
      assert.ok(
        contrastRatio(theme.muted, background) >= 4.5,
        `${themeName}: muted text on ${background}`,
      );
    }
  }
});

// globals.css carries the same theme colours as --hub-<theme>-* tokens, for
// the page's CSS; keep the two equal.
test("the theme tokens in globals.css equal HUB_THEMES", () => {
  const css = readFileSync(
    new URL("../app/globals.css", import.meta.url),
    "utf8",
  );
  for (const [themeName, theme] of Object.entries(HUB_THEMES)) {
    for (const part of ["ink", "muted", "card", "hairline"] as const) {
      const match = css.match(
        new RegExp(`--hub-${themeName}-${part}:\\s*(#[0-9a-f]{6});`),
      );
      assert.ok(match, `--hub-${themeName}-${part} is defined`);
      assert.equal(match[1], theme[part], `--hub-${themeName}-${part}`);
    }
  }
});

// The base layer colours h1–h3 with var(--heading, ink), so a theme that
// doesn't set --heading shows the creator's name in porcelain ink: invisible
// on Midnight.
test("every hub theme colours its headings with the theme's ink", () => {
  const css = readFileSync(
    new URL("../app/globals.css", import.meta.url),
    "utf8",
  );
  for (const themeName of Object.keys(HUB_THEMES)) {
    const block = css.match(
      new RegExp(`\\.hub-theme-${themeName} \\{([^}]*)\\}`),
    )?.[1];
    assert.ok(block, `.hub-theme-${themeName} is defined`);
    assert.match(block, /--heading:\s*var\(--hub-ink\);/, themeName);
  }
});

test("flowSections keeps the creator's order without hype and socials", () => {
  assert.deepEqual(
    flowSections(["socials", "hype", "links", "supporters", "work_with_me"]),
    ["links", "supporters", "work_with_me"],
  );
  assert.deepEqual(flowSections(["hype"]), []);
});

test("the Work section's name: blank keeps the default, otherwise 1 to 40 characters", () => {
  assert.deepEqual(checkWorkTitle("   "), { ok: true, value: null });
  assert.deepEqual(checkWorkTitle("  Music videos "), {
    ok: true,
    value: "Music videos",
  });
  assert.deepEqual(checkWorkTitle("a".repeat(40)), {
    ok: true,
    value: "a".repeat(40),
  });
  assert.deepEqual(checkWorkTitle("a".repeat(41)), { ok: false });
  assert.deepEqual(checkWorkTitle("Call me on 08012345678"), { ok: false });
  assert.deepEqual(checkWorkTitle("Mail bayo@example.com"), { ok: false });
});
