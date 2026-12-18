// Rules for the Creator Hub page (design §7, docs/superpowers/specs/2026-12-02-creator-hub-design.md):
// which links are allowed, which sections exist, and the colours of the four
// themes and eight accents. Pure, so the editor, the Server Actions and the
// tests share it. The database enforces the same shapes (migration
// 20261207100200_creator_hub).

import { findContactDetails } from "./contact-details.ts";

export const HUB_SECTIONS = [
  "socials",
  "links",
  "rate_card",
  "work",
  "hype",
  "work_with_me",
  "supporters",
] as const;
export type HubSection = (typeof HUB_SECTIONS)[number];

export const HUB_SECTION_LABELS: Record<HubSection, string> = {
  socials: "Socials",
  links: "Links",
  rate_card: "Rate card",
  work: "Work",
  hype: "Hype",
  work_with_me: "Work with me",
  supporters: "Supporters",
};

export const HUB_ACCENTS = [
  "violet",
  "coral",
  "lime",
  "ocean",
  "rose",
  "amber",
  "forest",
  "ink",
] as const;
export type HubAccent = (typeof HUB_ACCENTS)[number];

export const HUB_ACCENT_LABELS: Record<HubAccent, string> = {
  violet: "Violet",
  coral: "Coral",
  lime: "Lime",
  ocean: "Ocean",
  rose: "Rose",
  amber: "Amber",
  forest: "Forest",
  ink: "Mono",
};

export type HubThemeName = "porcelain" | "aurora" | "midnight" | "bold";

type AccentColours = { accent: string; buttonText: string };

export type HubTheme = {
  label: string;
  /** Every colour the page background can show (a gradient's stops). */
  backgrounds: string[];
  /** Cards (links, the Hype box). */
  card: string;
  hairline: string;
  ink: string;
  muted: string;
  accents: Record<HubAccent, AccentColours>;
};

// On light themes an accent is a deep shade with white text; on midnight a
// bright one with ink text; on bold (an orange page) a very dark one. The
// test in hub.test.ts holds each to 4.5:1 for its button text and 3:1
// against the page. ink/muted/card/hairline are also --hub-* tokens in
// globals.css (a test keeps them equal).
const LIGHT_ACCENTS: Record<HubAccent, AccentColours> = {
  violet: { accent: "#5b3df5", buttonText: "#ffffff" },
  coral: { accent: "#c4381b", buttonText: "#ffffff" },
  lime: { accent: "#3f6212", buttonText: "#ffffff" },
  ocean: { accent: "#0369a1", buttonText: "#ffffff" },
  rose: { accent: "#be185d", buttonText: "#ffffff" },
  amber: { accent: "#a14a06", buttonText: "#ffffff" },
  forest: { accent: "#166534", buttonText: "#ffffff" },
  ink: { accent: "#0e0e10", buttonText: "#ffffff" },
};

export const HUB_THEMES: Record<HubThemeName, HubTheme> = {
  porcelain: {
    label: "Porcelain",
    backgrounds: ["#f8f8f6"],
    card: "#ffffff",
    hairline: "#e6e6e1",
    ink: "#0e0e10",
    muted: "#5c5c64",
    accents: LIGHT_ACCENTS,
  },
  aurora: {
    label: "Aurora",
    backgrounds: ["#f6f4ff", "#e6dfff", "#ffe2d4", "#d6f4e8"],
    card: "#fbfaff",
    hairline: "#ffffff",
    ink: "#0e0e10",
    muted: "#55555f",
    accents: LIGHT_ACCENTS,
  },
  midnight: {
    label: "Midnight",
    backgrounds: ["#0e0e10"],
    card: "#1c1c22",
    hairline: "#2c2c34",
    ink: "#f3f3f1",
    muted: "#a8a8b0",
    accents: {
      violet: { accent: "#a594ff", buttonText: "#0e0e10" },
      coral: { accent: "#ff8a6b", buttonText: "#0e0e10" },
      lime: { accent: "#c6f432", buttonText: "#0e0e10" },
      ocean: { accent: "#5cc8ff", buttonText: "#0e0e10" },
      rose: { accent: "#ff8fc0", buttonText: "#0e0e10" },
      amber: { accent: "#ffc247", buttonText: "#0e0e10" },
      forest: { accent: "#5fd38d", buttonText: "#0e0e10" },
      ink: { accent: "#f3f3f1", buttonText: "#0e0e10" },
    },
  },
  bold: {
    label: "Bold",
    backgrounds: ["#ff7a2f"],
    card: "#ffe6d6",
    hairline: "#ffb98f",
    ink: "#1a0d05",
    muted: "#4a2614",
    accents: {
      violet: { accent: "#2e1a8a", buttonText: "#ffffff" },
      coral: { accent: "#6e1a0a", buttonText: "#ffffff" },
      lime: { accent: "#26400a", buttonText: "#ffffff" },
      ocean: { accent: "#0b3352", buttonText: "#ffffff" },
      rose: { accent: "#6b0d36", buttonText: "#ffffff" },
      amber: { accent: "#4f2402", buttonText: "#ffffff" },
      forest: { accent: "#0f3d2e", buttonText: "#ffffff" },
      ink: { accent: "#1a0d05", buttonText: "#ffffff" },
    },
  },
};

export const HUB_THEME_NAMES = Object.keys(HUB_THEMES) as HubThemeName[];

// Links ---------------------------------------------------------------------------

const MAX_TITLE = 60;
const MAX_URL = 2048;

// Routes off the platform that the contact rules refuse (design §7.5).
const BLOCKED_HOSTS = [
  "wa.me",
  "api.whatsapp.com",
  "chat.whatsapp.com",
  "t.me",
  "telegram.me",
];

function parseHttps(raw: string): URL | null {
  if (raw.length > MAX_URL) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !url.hostname.includes(".")) return null;
  return url;
}

function hostIs(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function blockedHost(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return BLOCKED_HOSTS.some((domain) => hostIs(host, domain));
}

export type HubLinkProblem = "title" | "url" | "contact" | "blocked_host";

export function checkHubLink(input: {
  title: string;
  url: string;
}):
  | { ok: true; value: { title: string; url: string } }
  | { ok: false; error: HubLinkProblem } {
  const title = input.title.trim();
  const raw = input.url.trim();
  if (title.length < 1 || title.length > MAX_TITLE) {
    return { ok: false, error: "title" };
  }
  const url = parseHttps(raw);
  if (!url) return { ok: false, error: "url" };
  if (blockedHost(url)) return { ok: false, error: "blocked_host" };
  if (findContactDetails(title) || findContactDetails(raw)) {
    return { ok: false, error: "contact" };
  }
  return { ok: true, value: { title, url: raw } };
}

export const HUB_LINK_MESSAGES: Record<HubLinkProblem, string> = {
  title: "Give the link a title of up to 60 characters.",
  url: "Use a full web address starting with https://.",
  contact: "Links can't include phone numbers or email addresses.",
  blocked_host: "WhatsApp and Telegram links can't go on your page.",
};

// Socials -------------------------------------------------------------------------

export const HUB_SOCIAL_PLATFORMS = [
  "facebook",
  "threads",
  "snapchat",
  "linkedin",
  "spotify",
  "website",
] as const;
export type HubSocialPlatform = (typeof HUB_SOCIAL_PLATFORMS)[number];

export const HUB_SOCIAL_LABELS: Record<HubSocialPlatform, string> = {
  facebook: "Facebook",
  threads: "Threads",
  snapchat: "Snapchat",
  linkedin: "LinkedIn",
  spotify: "Spotify",
  website: "Website",
};

const SOCIAL_DOMAINS: Record<Exclude<HubSocialPlatform, "website">, string> = {
  facebook: "facebook.com",
  threads: "threads.net",
  snapchat: "snapchat.com",
  linkedin: "linkedin.com",
  spotify: "open.spotify.com",
};

/** True when the URL is https and on that platform's own site. */
export function checkSocialUrl(
  platform: HubSocialPlatform,
  raw: string,
): boolean {
  const url = parseHttps(raw.trim());
  if (!url || blockedHost(url)) return false;
  if (findContactDetails(raw)) return false;
  if (platform === "website") return true;
  return hostIs(url.hostname.toLowerCase(), SOCIAL_DOMAINS[platform]);
}

// Icons ---------------------------------------------------------------------------

/** The four marketplace platforms draw their own glyphs; the rest are Lucide icons. */
export type LinkIcon =
  | "instagram"
  | "tiktok"
  | "youtube"
  | "x"
  | "headphones"
  | "shopping-bag"
  | "calendar"
  | "newspaper"
  | "link";

const ICON_DOMAINS: [string, LinkIcon][] = [
  ["youtube.com", "youtube"],
  ["youtu.be", "youtube"],
  ["instagram.com", "instagram"],
  ["tiktok.com", "tiktok"],
  ["x.com", "x"],
  ["twitter.com", "x"],
  ["spotify.com", "headphones"],
  ["music.apple.com", "headphones"],
  ["audiomack.com", "headphones"],
  ["boomplay.com", "headphones"],
  ["soundcloud.com", "headphones"],
  ["selar.co", "shopping-bag"],
  ["paystack.shop", "shopping-bag"],
  ["jumia.com.ng", "shopping-bag"],
  ["eventbrite.com", "calendar"],
  ["tix.africa", "calendar"],
  ["substack.com", "newspaper"],
  ["medium.com", "newspaper"],
];

export function linkIcon(raw: string): LinkIcon {
  let host: string;
  try {
    host = new URL(raw).hostname.toLowerCase();
  } catch {
    return "link";
  }
  const match = ICON_DOMAINS.find(([domain]) => hostIs(host, domain));
  return match ? match[1] : "link";
}

// Sections ------------------------------------------------------------------------

export const HUB_WORK_TITLE_MAX = 40;
export const HUB_WORK_TITLE_MESSAGE =
  "Give the section a name of up to 40 characters, without phone numbers or email addresses.";

/** The owner's name for the Work section: blank keeps "Work" (null). */
export function checkWorkTitle(
  raw: string,
): { ok: true; value: string | null } | { ok: false } {
  const title = raw.trim();
  if (title === "") return { ok: true, value: null };
  if (title.length > HUB_WORK_TITLE_MAX || findContactDetails(title)) {
    return { ok: false };
  }
  return { ok: true, value: title };
}

/** The list as given, or null if it repeats or names an unknown section. */
export function checkSections(list: string[]): HubSection[] | null {
  if (new Set(list).size !== list.length) return null;
  if (!list.every((s) => (HUB_SECTIONS as readonly string[]).includes(s))) {
    return null;
  }
  return list as HubSection[];
}

/**
 * The sections drawn down the page, in the creator's order. Socials sit under
 * the bio and Hype is a floating button (design 2026-12-03 §5), so neither is
 * part of the flow; both stay in the stored list as on/off switches.
 */
export function flowSections(sections: HubSection[]): HubSection[] {
  return sections.filter((s) => s !== "hype" && s !== "socials");
}

// Contrast ------------------------------------------------------------------------

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const value = parseInt(hex.slice(i, i + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio of two #rrggbb colours, 1 to 21. */
export function contrastRatio(fg: string, bg: string): number {
  const [light, dark] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

// Custom colours (since 2026-12-04) -------------------------------------------------
// A creator may replace their theme's colours with four of their own. The
// theme still sets the shape (pill or card links). Text and button text must
// stay readable: 4.5:1, the WCAG AA level for body text.

export type HubColours = {
  background: string;
  text: string;
  button: string;
  buttonText: string;
};

export const HUB_COLOUR_LABELS: Record<keyof HubColours, string> = {
  background: "Background",
  text: "Text",
  button: "Buttons",
  buttonText: "Button text",
};

export const MIN_COLOUR_CONTRAST = 4.5;

const HEX = /^#[0-9a-f]{6}$/;

export type HubColourProblem = "format" | "text_contrast" | "button_contrast";

export const HUB_COLOUR_MESSAGES: Record<HubColourProblem, string> = {
  format: "Pick each colour again: one of them isn’t a colour we can read.",
  text_contrast:
    "Your text is hard to read on that background. Pick a lighter or darker text colour.",
  button_contrast:
    "Button text is hard to read on that button colour. Pick a lighter or darker button text.",
};

export function checkHubColours(
  input: HubColours,
): { ok: true; value: HubColours } | { ok: false; error: HubColourProblem } {
  const value = {
    background: input.background.toLowerCase(),
    text: input.text.toLowerCase(),
    button: input.button.toLowerCase(),
    buttonText: input.buttonText.toLowerCase(),
  };
  if (!Object.values(value).every((colour) => HEX.test(colour))) {
    return { ok: false, error: "format" };
  }
  if (contrastRatio(value.text, value.background) < MIN_COLOUR_CONTRAST) {
    return { ok: false, error: "text_contrast" };
  }
  if (contrastRatio(value.buttonText, value.button) < MIN_COLOUR_CONTRAST) {
    return { ok: false, error: "button_contrast" };
  }
  return { ok: true, value };
}

/** White or black, whichever reads better on `colour`. */
export function readableTextOn(colour: string): string {
  const white = "#ffffff";
  // Pure black, not our ink: with white it guarantees 4.58:1 on any colour.
  const ink = "#000000";
  return contrastRatio(white, colour) >= contrastRatio(ink, colour)
    ? white
    : ink;
}

/**
 * The page's --hub-* variables for custom colours, set on the page's root
 * over the theme's own. Cards and lines are the text colour mixed faintly
 * into the background; secondary text is the text colour itself, so it is
 * as readable as the rest.
 */
export function hubColourVariables(
  colours: HubColours,
): Record<string, string> {
  return {
    "--hub-bg": colours.background,
    "--hub-ink": colours.text,
    "--heading": colours.text,
    "--hub-muted": colours.text,
    "--hub-card": `color-mix(in oklab, ${colours.text} 7%, ${colours.background})`,
    "--hub-hairline": `color-mix(in oklab, ${colours.text} 20%, ${colours.background})`,
    "--hub-link-bg": colours.button,
    "--hub-link-text": colours.buttonText,
    "--hub-link-border": colours.button,
    "--hub-accent": colours.button,
    "--hub-accent-text": colours.buttonText,
    background: colours.background,
  };
}
