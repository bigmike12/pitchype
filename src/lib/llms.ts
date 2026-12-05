// The text served at /llms.txt: a plain-text map of the public site for AI
// assistants and answer engines (the llmstxt.org format: a title, a one-line
// summary, then sections of links).
//
// It says nothing the site doesn't already say. The summary is
// SITE_DESCRIPTION and the questions are the home page's own FAQ, so a fee or
// escrow change shows up here with the page. Only public, indexable pages are
// listed (never the draft legal pages or anything behind a sign-in).

import { HOME_FAQ } from "./faq.ts";
import { BUSINESS_PAGE, CREATOR_PAGE } from "./signup-link.ts";
import {
  CONTACT_EMAIL,
  HUB_URL,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_URL,
  SOCIAL_PROFILES,
} from "./site.ts";

const PAGES: { label: string; path: string; about: string }[] = [
  {
    label: "Home",
    path: "/",
    about:
      "What Pitchype is and how the payment is held until the work is done.",
  },
  {
    label: "For businesses",
    path: BUSINESS_PAGE,
    about:
      "Hiring creators: campaigns, choosing creators and paying through escrow.",
  },
  {
    label: "For creators",
    path: CREATOR_PAGE,
    about: "Finding paid work, applying to campaigns and getting paid.",
  },
  {
    label: "How escrow works",
    path: "/how-escrow-works",
    about:
      "How a payment is held until the work is approved, the fees, and what happens when a job is cancelled or disputed.",
  },
  {
    label: "Pricing",
    path: "/pricing",
    about: "Fees for businesses and creators, with a worked example.",
  },
  {
    label: "Find creators",
    path: "/creators",
    about:
      "The public creator directory. Follower counts are marked self-reported or verified.",
  },
  {
    label: "Contact",
    path: "/contact",
    about:
      "How to reach the Pitchype team: a contact form, email and social profiles.",
  },
];

export function buildLlmsTxt(): string {
  const lines: string[] = [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_DESCRIPTION}`,
    "",
    "Work starts in one of two ways: a business publishes a campaign and creators apply to it, or a business browses creators, chats and hires one directly. Either way the job is paid through escrow.",
    "",
    "## Pages",
    "",
    ...PAGES.map(
      ({ label, path, about }) => `- [${label}](${SITE_URL}${path}): ${about}`,
    ),
    "",
    "## Creator profiles",
    "",
    `Each listed creator has a public page at ${SITE_URL}/creators/{slug} with their name, location, niches, bio, platforms with follower ranges, and samples of their work. On this profile, handles and links to their social accounts are shown only to signed-in businesses. A creator who publishes a rate card makes those prices public. Every public profile is in the [sitemap](${SITE_URL}/sitemap.xml).`,
    "",
    "## Creator pages",
    "",
    `Creators also have their own link-in-bio page at ${HUB_URL}/{handle}: their links, social profiles and, if they choose, a rate card and a way for fans to send a tip (a Hype). The pages are listed in the [creator pages sitemap](${HUB_URL}/sitemap.xml), and [${HUB_URL}/llms.txt](${HUB_URL}/llms.txt) describes them.`,
    "",
    "## Frequently asked questions",
    "",
    ...HOME_FAQ.flatMap(({ question, answer }) => [
      `### ${question}`,
      "",
      answer,
      "",
    ]),
    "## Contact",
    "",
    `- Email: ${CONTACT_EMAIL}`,
    ...SOCIAL_PROFILES.map(({ label, url }) => `- ${label}: ${url}`),
  ];
  return `${lines.join("\n")}\n`;
}

/**
 * The text served at pitchype.me/llms.txt: what the creator pages are, for
 * assistants that land on the hub domain. Says only what the pages show.
 */
export function buildHubLlmsTxt(): string {
  const lines = [
    "# Pitchype Creator Hub",
    "",
    `> Each creator on ${SITE_NAME} can have a public link-in-bio page at ${HUB_URL}/{handle}: one address for their links and social profiles, and optionally their prices and a way for fans to send a tip.`,
    "",
    "A page shows the creator's name, handle and bio, their social profiles, and the links they chose to share. If they list prices, it shows a rate card of fixed prices per platform and kind of post. If they turn it on, fans can send a Hype, a one-off tip, without an account. A creator can opt out of search engines, and then their page is left out of the sitemap and marked not to be indexed.",
    "",
    "## Pages",
    "",
    `- [Creator pages sitemap](${HUB_URL}/sitemap.xml): every published page that allows indexing.`,
    `- [Get your own page](${HUB_URL}/): choose a handle and sign up.`,
    `- [About ${SITE_NAME}](${SITE_URL}/): the marketplace where businesses hire creators and pay through escrow.`,
    `- [${SITE_NAME} site summary for assistants](${SITE_URL}/llms.txt)`,
    "",
    "## Contact",
    "",
    `- Email: ${CONTACT_EMAIL}`,
    ...SOCIAL_PROFILES.map(({ label, url }) => `- ${label}: ${url}`),
  ];
  return `${lines.join("\n")}\n`;
}
