// The hub page's data: what hub_page() returns (migration 20261207100200),
// with the photo turned into a URL by the server. The public page gets it
// from src/lib/db/hub.ts; the editor builds it from the form's unsaved values.

import type { Platform } from "@/lib/creator-profile";
import type {
  HubAccent,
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
};

export type HubSupporter = { name: string; message: string | null };

export type HubPageData = {
  handle: string;
  displayName: string;
  bio: string | null;
  photoUrl: string | null;
  /** The marketplace profile's cover; null shows the accent gradient. */
  coverUrl: string | null;
  theme: HubThemeName;
  accent: HubAccent;
  sections: HubSection[];
  socials: HubSocial[];
  links: HubLinkData[];
  hypeEnabled: boolean;
  marketplacePublished: boolean;
  allowIndexing: boolean;
  updatedAt: string;
  /** Latest named Hypes, shown only when "supporters" is in sections. */
  supporters: HubSupporter[];
};
