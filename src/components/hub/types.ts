// The hub page's data: what hub_page() returns (migration 20261207100200),
// with the photo turned into a URL by the server. The public page gets it
// from src/lib/db/hub.ts; the editor builds it from the form's unsaved values.

import type { DeliverableKind } from "@/lib/campaign";
import type { Platform } from "@/lib/creator-profile";
import type { PortfolioSample } from "@/lib/db/creators";
import type {
  HubAccent,
  HubColours,
  HubSection,
  HubSocialPlatform,
  HubThemeName,
} from "@/lib/hub";

export type HubSocial =
  | { platform: Platform; handle: string }
  | { platform: HubSocialPlatform; url: string };

export type HubLinkData = {
  id: string;
  title: string;
  url: string;
  featured: boolean;
  /** The picture from the link's page (or YouTube video); null when none. */
  thumbnailUrl: string | null;
};

/** One priced line of a creator's rate card, as public_rate_card() returns it. */
export type RateLineData = {
  id: string;
  platform: Platform;
  kind: DeliverableKind;
  priceKobo: number;
  turnaroundDays: number;
  note: string | null;
};

export type HubSupporter = { name: string; message: string | null };

export type HubPageData = {
  handle: string;
  displayName: string;
  bio: string | null;
  photoUrl: string | null;
  /** The marketplace profile's cover; the hero's picture when there's no background. */
  coverUrl: string | null;
  /** The Hub's own tall (4:5) background; the hero's first choice. */
  hubBackgroundUrl: string | null;
  theme: HubThemeName;
  accent: HubAccent;
  /** The creator's own colours over the theme's; null uses the theme's. */
  colours: HubColours | null;
  sections: HubSection[];
  socials: HubSocial[];
  links: HubLinkData[];
  /** Active rate card lines; empty unless the creator is listed on the marketplace. */
  rateCard: RateLineData[];
  /** Visible work samples, in order; empty unless the creator is listed. Never post links. */
  workSamples: PortfolioSample[];
  /** The owner's name for the Work section; null shows "Work". */
  workTitle: string | null;
  hypeEnabled: boolean;
  marketplacePublished: boolean;
  allowIndexing: boolean;
  updatedAt: string;
  /** Latest named Hypes, shown only when "supporters" is in sections. */
  supporters: HubSupporter[];
};
