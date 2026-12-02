// Data access for the Creator Hub (migration 20261207100200). Visitors read
// only through hub_page() and list_hub_handles(), which answer for visible
// hubs and nothing else.

import { cacheLife, cacheTag } from "next/cache";

import type { HubPageData, HubSocial } from "@/components/hub/types";
import { checkSections, HUB_ACCENTS, HUB_THEME_NAMES } from "@/lib/hub";
import { profilePhotoUrl } from "@/lib/storage";
import { createAnonServerClient } from "@/lib/supabase/server";

/** The cache tag of one hub page; saving in the editor revalidates it. */
export const hubTag = (handle: string) => `hub:${handle}`;

type HubPageRow = {
  handle: string;
  displayName: string;
  bio: string | null;
  photo: { mediaKey: string; photoVersion: number | null };
  theme: string;
  accent: string;
  sections: string[];
  socials: HubSocial[];
  links: HubPageData["links"];
  hypeEnabled: boolean;
  marketplacePublished: boolean;
  allowIndexing: boolean;
  updatedAt: string;
};

function toHubPageData(row: HubPageRow): HubPageData {
  return {
    handle: row.handle,
    displayName: row.displayName,
    bio: row.bio,
    photoUrl: profilePhotoUrl(row.photo.mediaKey, row.photo.photoVersion),
    theme: HUB_THEME_NAMES.find((t) => t === row.theme) ?? "porcelain",
    accent: HUB_ACCENTS.find((a) => a === row.accent) ?? "violet",
    sections: checkSections(row.sections) ?? [],
    socials: row.socials,
    links: row.links,
    hypeEnabled: row.hypeEnabled,
    marketplacePublished: row.marketplacePublished,
    allowIndexing: row.allowIndexing,
    updatedAt: row.updatedAt,
    supporters: [],
  };
}

/**
 * A visible hub's page, or null (unpublished, hidden, suspended or no such
 * handle: all the same). Cached per handle until the creator saves.
 */
export async function getHubPage(handle: string): Promise<HubPageData | null> {
  "use cache";
  cacheLife("hours");
  cacheTag(hubTag(handle));
  const { data, error } = await createAnonServerClient().rpc("hub_page", {
    h: handle,
  });
  if (error) throw new Error(`hub page lookup failed (${error.code})`);
  if (!data) return null;
  return toHubPageData(data as unknown as HubPageRow);
}

/** Visible hubs that allow indexing, for pitchype.me/sitemap.xml. */
export async function listHubHandles(): Promise<
  { handle: string; updatedAt: string }[]
> {
  const { data, error } = await createAnonServerClient().rpc(
    "list_hub_handles",
  );
  if (error) throw new Error(`hub handles lookup failed (${error.code})`);
  return data.map((row) => ({ handle: row.handle, updatedAt: row.updated_at }));
}
