// What search engines and AI assistants read from a Hub page (pitchype.me/<handle>):
// the description under the title, and the structured data (schema.org
// ProfilePage) in the page. Pure functions of the page's data, so they are
// tested without a server. Only what the page itself shows is said here.

import type { HubPageData, HubSocial } from "../components/hub/types.ts";
import { PLATFORM_RULES } from "./creator-profile.ts";
import { HUB_SOCIAL_LABELS } from "./hub.ts";

// Search results show about 155 characters of a description.
const DESCRIPTION_LENGTH = 155;

/** Where a social icon goes, and what it's called. */
export function socialTarget(social: HubSocial): {
  href: string;
  label: string;
} {
  if ("handle" in social) {
    const rules = PLATFORM_RULES[social.platform];
    return { href: rules.profileUrl(social.handle), label: rules.label };
  }
  return { href: social.url, label: HUB_SOCIAL_LABELS[social.platform] };
}

function sentenceList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

// What hub-page.tsx draws. The creator's section switches decide; rates also
// need a marketplace listing. Anything a search engine reads must match this.
function socialsShown(data: HubPageData): HubSocial[] {
  return data.sections.includes("socials") ? data.socials : [];
}

function linksShown(data: HubPageData): boolean {
  return data.sections.includes("links") && data.links.length > 0;
}

function ratesShown(data: HubPageData): boolean {
  return (
    data.sections.includes("rate_card") &&
    data.marketplacePublished &&
    data.rateCard.length > 0
  );
}

/**
 * The creator's bio, cut to fit a search result. Without a bio, a plain
 * sentence listing what the page has (a creator who hasn't written one still
 * gets a page worth showing), never more than the page shows.
 */
export function hubDescription(data: HubPageData): string {
  if (data.bio) {
    return data.bio.length > DESCRIPTION_LENGTH
      ? `${data.bio.slice(0, DESCRIPTION_LENGTH - 1).trimEnd()}…`
      : data.bio;
  }
  const has = [
    ...socialsShown(data).map((social) => socialTarget(social).label),
    ...(linksShown(data) ? ["links"] : []),
    ...(ratesShown(data) ? ["rates for sponsored posts"] : []),
  ];
  const lead = `${data.displayName} (@${data.handle}) on Pitchype`;
  return has.length > 0 ? `${lead}: ${sentenceList(has)}.` : `${lead}.`;
}

/** schema.org ProfilePage: one person, with their profiles elsewhere. */
export function hubJsonLd(data: HubPageData, url: string) {
  const sameAs = socialsShown(data).map((social) => socialTarget(social).href);
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url,
    dateModified: data.updatedAt,
    mainEntity: {
      "@type": "Person",
      name: data.displayName,
      alternateName: `@${data.handle}`,
      url,
      ...(data.bio ? { description: data.bio } : {}),
      ...(data.photoUrl ? { image: data.photoUrl } : {}),
      ...(sameAs.length > 0 ? { sameAs } : {}),
    },
  };
}

/**
 * JSON for a <script type="application/ld+json"> tag. "<" is escaped so a bio
 * can't close the tag; the escaped text is still the same JSON.
 */
export function jsonLdScript(data: object): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
