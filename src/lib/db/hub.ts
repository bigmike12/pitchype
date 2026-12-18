// Data access for the Creator Hub (migration 20261207100200). Visitors read
// only through hub_page() and list_hub_handles(), which answer for visible
// hubs and nothing else.

import { cacheLife, cacheTag, updateTag } from "next/cache";

import type { HubPageData, HubSocial } from "@/components/hub/types";
import type { DeliverableKind } from "@/lib/campaign";
import { isPlatform, type Platform } from "@/lib/creator-profile";
import {
  checkSections,
  HUB_ACCENTS,
  HUB_SOCIAL_PLATFORMS,
  HUB_THEME_NAMES,
  type HubAccent,
  type HubColours,
  type HubSection,
  type HubSocialPlatform,
  type HubThemeName,
} from "@/lib/hub";
import {
  coverUrl,
  hubBackgroundUrl,
  linkThumbnailUrl,
  profilePhotoUrl,
  sampleUrl,
} from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createAnonServerClient,
  createSessionClient,
} from "@/lib/supabase/server";

/** The cache tag of one hub page; saving in the editor revalidates it. */
export const hubTag = (handle: string) => `hub:${handle}`;

/**
 * Drops a creator's cached hub page after a change it shows: their photo,
 * bio or platforms, or an admin hiding them. Server Actions only. Changes
 * made elsewhere (a suspension from strikes) show within getHubPage's
 * cache life.
 */
export async function refreshHubOf(userId: string): Promise<void> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("influencer_profiles")
    .select("slug")
    .eq("user_id", userId)
    .maybeSingle();
  // The change itself is saved; a stale page for a minute is the worst case.
  if (error) {
    console.error(`hub handle lookup failed (${error.code})`);
    return;
  }
  if (data?.slug) updateTag(hubTag(data.slug));
}

type HubPageRow = {
  handle: string;
  displayName: string;
  bio: string | null;
  photo: { mediaKey: string; photoVersion: number | null };
  cover: { mediaKey: string; coverVersion: number | null };
  // Missing on a page cached before Hub backgrounds existed.
  hubBackgroundVersion?: number | null;
  theme: string;
  accent: string;
  // Missing on a page cached before custom colours existed.
  colours?: HubColours | null;
  sections: string[];
  socials: HubSocial[];
  links: {
    id: string;
    title: string;
    url: string;
    featured: boolean;
    // Missing on a page cached before thumbnails existed.
    thumbnailVersion?: number | null;
  }[];
  rateCard?: HubPageData["rateCard"];
  workTitle?: string | null;
  workSamples?: {
    id: string;
    imageVersion: number;
    caption: string | null;
    platform: Platform | null;
    /** Null unless the creator switched post links on. */
    postUrl?: string | null;
  }[];
  hypeEnabled: boolean;
  marketplacePublished: boolean;
  allowIndexing: boolean;
  updatedAt: string;
};

function toHubPageData(
  row: HubPageRow,
  supporters: HubPageData["supporters"],
): HubPageData {
  return {
    handle: row.handle,
    displayName: row.displayName,
    bio: row.bio,
    photoUrl: profilePhotoUrl(row.photo.mediaKey, row.photo.photoVersion),
    coverUrl: coverUrl(row.cover.mediaKey, row.cover.coverVersion),
    hubBackgroundUrl: hubBackgroundUrl(
      row.cover.mediaKey,
      row.hubBackgroundVersion ?? null,
    ),
    theme: HUB_THEME_NAMES.find((t) => t === row.theme) ?? "porcelain",
    accent: HUB_ACCENTS.find((a) => a === row.accent) ?? "violet",
    colours: row.colours ?? null,
    sections: checkSections(row.sections) ?? [],
    socials: row.socials,
    links: row.links.map((link) => ({
      id: link.id,
      title: link.title,
      url: link.url,
      featured: link.featured,
      thumbnailUrl: link.thumbnailVersion
        ? linkThumbnailUrl(row.photo.mediaKey, link.id, link.thumbnailVersion)
        : null,
    })),
    // A page cached before the card existed has no field: an empty card.
    rateCard: row.rateCard ?? [],
    workTitle: row.workTitle ?? null,
    // A page cached before the section existed has no field: no samples.
    workSamples: (row.workSamples ?? []).map((sample) => ({
      id: sample.id,
      imageUrl: sampleUrl(row.photo.mediaKey, sample.id, sample.imageVersion),
      caption: sample.caption,
      platform: sample.platform,
      postUrl: sample.postUrl ?? null,
    })),
    hypeEnabled: row.hypeEnabled,
    marketplacePublished: row.marketplacePublished,
    allowIndexing: row.allowIndexing,
    updatedAt: row.updatedAt,
    supporters,
  };
}

/**
 * A visible hub's page, or null (unpublished, hidden, suspended or no such
 * handle: all the same). Cached per handle, dropped by refreshHubOf() and
 * the editor's save; "minutes" bounds every other change (a suspension, a
 * new supporter) to about a minute.
 */
export async function getHubPage(handle: string): Promise<HubPageData | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(hubTag(handle));
  const { data, error } = await createAnonServerClient().rpc("hub_page", {
    h: handle,
  });
  if (error) throw new Error(`hub page lookup failed (${error.code})`);
  if (!data) return null;
  const row = data as unknown as HubPageRow;
  return toHubPageData(
    row,
    row.sections.includes("supporters") ? await getHubSupporters(handle) : [],
  );
}

/** The latest named supporters of a visible hub (hub_supporters()); no amounts. */
async function getHubSupporters(
  handle: string,
): Promise<HubPageData["supporters"]> {
  const { data, error } = await createAnonServerClient().rpc("hub_supporters", {
    h: handle,
  });
  if (error) throw new Error(`hub supporters lookup failed (${error.code})`);
  return data.map((row) => ({
    name: row.supporter_name,
    message: row.message,
  }));
}

/** Visible hubs that allow indexing, for pitchype.me/sitemap.xml. */
export async function listHubHandles(): Promise<
  { handle: string; updatedAt: string }[]
> {
  const { data, error } =
    await createAnonServerClient().rpc("list_hub_handles");
  if (error) throw new Error(`hub handles lookup failed (${error.code})`);
  return data.map((row) => ({ handle: row.handle, updatedAt: row.updated_at }));
}

// The editor (pitchype.com/my-page) ------------------------------------------------
// Runs as the signed-in creator: row level security limits every read and
// write to their own profile, links and socials.

export type MyHubPlatform = {
  platform: Platform;
  handle: string;
  showOnHub: boolean;
};

export type MyHub = {
  handle: string | null;
  handleChangeAvailable: boolean;
  displayName: string;
  bio: string | null;
  photoUrl: string | null;
  /** The marketplace profile's cover, the hero's picture when there's no background. */
  coverUrl: string | null;
  /** The Hub's own tall background, if the creator added one. */
  hubBackgroundVersion: number | null;
  hubBackgroundUrl: string | null;
  /** Names the creator's storage folder. */
  mediaKey: string;
  published: boolean;
  theme: HubThemeName;
  accent: HubAccent;
  colours: HubColours | null;
  sections: HubSection[];
  hypeEnabled: boolean;
  marketplacePublished: boolean;
  allowIndexing: boolean;
  updatedAt: string;
  hiddenReason: string | null;
  links: HubPageData["links"];
  /** The creator's switched-on lines, for the editor's preview. */
  rateCard: HubPageData["rateCard"];
  workSamples: HubPageData["workSamples"];
  workTitle: string | null;
  workLinks: boolean;
  platforms: MyHubPlatform[];
  socialLinks: { platform: HubSocialPlatform; url: string }[];
};

export async function getMyHub(userId: string): Promise<MyHub | null> {
  const supabase = await createSessionClient();
  const [profile, links, platforms, socials, rateLines, thumbnails, samples] =
    await Promise.all([
      supabase
        .from("influencer_profiles")
        .select(
          "slug, handle_change_available, display_name, bio, media_key, photo_version, cover_version, hub_background_version, published, hub_published, hub_theme, hub_accent, hub_colour_background, hub_colour_text, hub_colour_button, hub_colour_button_text, hub_sections, hub_work_title, hub_work_links, hype_enabled, allow_indexing, hidden_reason, updated_at",
        )
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("hub_links")
        .select("id, title, url, featured")
        .eq("user_id", userId)
        .order("position"),
      supabase
        .from("influencer_platforms")
        .select("platform, handle, show_on_hub")
        .eq("user_id", userId)
        .order("platform"),
      supabase
        .from("hub_social_links")
        .select("platform, url")
        .eq("user_id", userId),
      supabase
        .from("rate_card_lines")
        .select("id, platform, kind, price_kobo, turnaround_days, note")
        .eq("user_id", userId)
        .eq("active", true)
        .order("position"),
      // Row level security keeps this to the creator's own links.
      supabase.from("hub_link_thumbnails").select("link_id, url, version"),
      // The samples the public page would show (hidden ones and ones still
      // without a picture are left out), for the preview.
      supabase
        .from("portfolio_samples")
        .select("id, image_version, caption, platform, post_url")
        .eq("user_id", userId)
        .is("hidden_at", null)
        .not("image_version", "is", null)
        .order("position"),
    ]);
  for (const result of [
    profile,
    links,
    platforms,
    socials,
    rateLines,
    thumbnails,
    samples,
  ]) {
    if (result.error) {
      throw new Error(`hub editor lookup failed (${result.error.code})`);
    }
  }
  const row = profile.data;
  if (!row) return null;
  const platformRows = platforms.data ?? [];
  return {
    handle: row.slug,
    handleChangeAvailable: row.handle_change_available,
    displayName: row.display_name,
    bio: row.bio,
    photoUrl: profilePhotoUrl(row.media_key, row.photo_version),
    coverUrl: coverUrl(row.media_key, row.cover_version),
    hubBackgroundVersion: row.hub_background_version,
    hubBackgroundUrl: hubBackgroundUrl(
      row.media_key,
      row.hub_background_version,
    ),
    mediaKey: row.media_key,
    published: row.hub_published,
    theme: row.hub_theme,
    accent: row.hub_accent,
    colours:
      row.hub_colour_background &&
      row.hub_colour_text &&
      row.hub_colour_button &&
      row.hub_colour_button_text
        ? {
            background: row.hub_colour_background,
            text: row.hub_colour_text,
            button: row.hub_colour_button,
            buttonText: row.hub_colour_button_text,
          }
        : null,
    sections: checkSections(row.hub_sections) ?? [],
    hypeEnabled: row.hype_enabled,
    // Listed on the marketplace: published, with a platform, not hidden.
    marketplacePublished:
      row.published && platformRows.length > 0 && row.hidden_reason === null,
    allowIndexing: row.allow_indexing,
    updatedAt: row.updated_at,
    hiddenReason: row.hidden_reason,
    links: (links.data ?? []).map((link) => {
      const thumbnail = thumbnails.data?.find(
        (t) => t.link_id === link.id && t.url === link.url,
      );
      return {
        ...link,
        thumbnailUrl: thumbnail?.version
          ? linkThumbnailUrl(row.media_key, link.id, thumbnail.version)
          : null,
      };
    }),
    rateCard: (rateLines.data ?? []).flatMap((line) =>
      isPlatform(line.platform)
        ? [
            {
              id: line.id,
              platform: line.platform,
              kind: line.kind as DeliverableKind,
              priceKobo: Number(line.price_kobo),
              turnaroundDays: line.turnaround_days,
              note: line.note,
            },
          ]
        : [],
    ),
    workTitle: row.hub_work_title,
    workLinks: row.hub_work_links,
    workSamples: (samples.data ?? []).flatMap((sample) =>
      sample.image_version === null
        ? []
        : [
            {
              id: sample.id,
              imageUrl: sampleUrl(
                row.media_key,
                sample.id,
                sample.image_version,
              ),
              caption: sample.caption,
              platform: sample.platform,
              // The owner's own, for the preview: the editor shows it only
              // while the switch is on, as the public page does.
              postUrl: sample.post_url,
            },
          ],
    ),
    platforms: platformRows.map((p) => ({
      platform: p.platform,
      handle: p.handle,
      showOnHub: p.show_on_hub,
    })),
    socialLinks: (socials.data ?? []).flatMap((s) =>
      (HUB_SOCIAL_PLATFORMS as readonly string[]).includes(s.platform)
        ? [{ platform: s.platform as HubSocialPlatform, url: s.url }]
        : [],
    ),
  };
}

export type HubSettings = {
  published: boolean;
  theme: HubThemeName;
  accent: HubAccent;
  colours: HubColours | null;
  sections: HubSection[];
  /** The owner's name for the Work section; null keeps "Work". */
  workTitle: string | null;
  /** Visitors may open each sample's original post from the Hub. */
  workLinks: boolean;
  hypeEnabled: boolean;
};

export type HubSave = HubSettings & {
  links: { id?: string; title: string; url: string; featured: boolean }[];
  platformsOnHub: Partial<Record<Platform, boolean>>;
  socialLinks: Partial<Record<HubSocialPlatform, string | null>>;
};

/**
 * Saves everything the editor shows, already checked by the action. Links go
 * in one call (save_hub_links) so a reorder is all or nothing.
 */
export async function saveMyHub(userId: string, input: HubSave): Promise<void> {
  const supabase = await createSessionClient();

  const links = await supabase.rpc("save_hub_links", { links: input.links });
  if (links.error)
    throw new Error(`hub links save failed (${links.error.code})`);

  for (const [platform, show] of Object.entries(input.platformsOnHub)) {
    const { error } = await supabase
      .from("influencer_platforms")
      .update({ show_on_hub: show })
      .eq("user_id", userId)
      .eq("platform", platform as Platform);
    if (error) throw new Error(`hub platform save failed (${error.code})`);
  }

  for (const [platform, url] of Object.entries(input.socialLinks)) {
    const { error } = url
      ? await supabase
          .from("hub_social_links")
          .upsert({ user_id: userId, platform, url })
      : await supabase
          .from("hub_social_links")
          .delete()
          .eq("user_id", userId)
          .eq("platform", platform);
    if (error) throw new Error(`hub social link save failed (${error.code})`);
  }

  // Last, so publishing waits until the links and socials are in place.
  const { error } = await supabase
    .from("influencer_profiles")
    .update({
      hub_published: input.published,
      hub_theme: input.theme,
      hub_accent: input.accent,
      hub_colour_background: input.colours?.background ?? null,
      hub_colour_text: input.colours?.text ?? null,
      hub_colour_button: input.colours?.button ?? null,
      hub_colour_button_text: input.colours?.buttonText ?? null,
      hub_sections: input.sections,
      hub_work_title: input.workTitle,
      hub_work_links: input.workLinks,
      hype_enabled: input.hypeEnabled,
    })
    .eq("user_id", userId);
  if (error) throw new Error(`hub settings save failed (${error.code})`);
}

const HANDLE_ANSWERS = new Set([
  "set",
  "changed",
  "not_available",
  "taken",
  "reserved",
  "invalid",
]);

/** A creator with no handle picks one (set_first_handle). */
export async function setFirstHandle(handle: string): Promise<string> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("set_first_handle", {
    new_handle: handle,
  });
  if (error) throw new Error(`first handle failed (${error.code})`);
  if (!HANDLE_ANSWERS.has(data))
    throw new Error("first handle: unknown answer");
  return data;
}

/** An existing creator's one free change (change_handle_once). */
export async function changeHandleOnce(handle: string): Promise<string> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("change_handle_once", {
    new_handle: handle,
  });
  if (error) throw new Error(`handle change failed (${error.code})`);
  if (!HANDLE_ANSWERS.has(data))
    throw new Error("handle change: unknown answer");
  return data;
}

// Views and clicks (migration 20261207100500) ---------------------------------------

/** Counts a visit to a visible hub; once per visitor per Lagos day. Server only. */
export async function recordHubView(
  handle: string,
  visitorHash: string,
): Promise<void> {
  const { error } = await createAdminClient().rpc("record_hub_view", {
    h: handle,
    visitor: visitorHash,
  });
  if (error) throw new Error(`hub view failed (${error.code})`);
}

/**
 * Counts a click (unless visitorHash is null) and answers the link's
 * address, or null if the link or its hub isn't showing. Server only.
 */
export async function recordHubLinkClick(
  linkId: string,
  visitorHash: string | null,
): Promise<string | null> {
  const { data, error } = await createAdminClient().rpc(
    "record_hub_link_click",
    // The generated types don't model SQL nulls for function arguments.
    { link: linkId, visitor: visitorHash as string },
  );
  if (error) throw new Error(`hub link click failed (${error.code})`);
  return data ?? null;
}

export type HubStats = {
  views7: number;
  views30: number;
  links: { id: string; title: string; clicks7: number; clicks30: number }[];
};

/** The signed-in creator's own views and clicks for the editor. */
export async function getMyHubStats(): Promise<HubStats> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("hub_stats");
  if (error) throw new Error(`hub stats failed (${error.code})`);
  return data as unknown as HubStats;
}

// Link thumbnails (src/lib/link-thumbnails.ts) -------------------------------------
// The server's job, so it runs with the secret key: creators can't write
// hub_link_thumbnails (migration 20261208100000).

export type LinkThumbnailState = {
  linkId: string;
  url: string;
  mediaKey: string;
  /** The address the recorded picture was made for; null if never looked at. */
  thumbnailUrl: string | null;
  version: number | null;
  checkedAt: string | null;
};

/** Every link of one creator, with the picture recorded for it so far. */
export async function getLinkThumbnailState(
  userId: string,
): Promise<LinkThumbnailState[]> {
  const { data, error } = await createAdminClient().rpc(
    "hub_link_thumbnail_state",
    { creator: userId },
  );
  if (error) throw new Error(`link thumbnail lookup failed (${error.code})`);
  return data.map((row) => ({
    linkId: row.link_id,
    url: row.url,
    mediaKey: row.media_key,
    thumbnailUrl: row.thumbnail_url,
    version: row.version,
    checkedAt: row.checked_at,
  }));
}

/**
 * Records what was found for a link at an address (a version, or null for
 * nothing). "stale" when the link is gone or its address changed meanwhile;
 * otherwise the version it replaced, if any.
 */
export async function recordLinkThumbnail(
  linkId: string,
  url: string,
  version: number | null,
): Promise<{ result: "stale" } | { result: "saved"; previous: number | null }> {
  const { data, error } = await createAdminClient().rpc(
    "set_hub_link_thumbnail",
    // null is "looked, found nothing"; the generated type can't say so.
    { link: linkId, for_url: url, new_version: version as number },
  );
  if (error) throw new Error(`link thumbnail save failed (${error.code})`);
  const answer = data as { result: string; previous?: number | null };
  return answer.result === "saved"
    ? { result: "saved", previous: answer.previous ?? null }
    : { result: "stale" };
}

/** Sets the Hub background's version (null removes it); the server only. */
export async function setHubBackgroundVersion(
  userId: string,
  version: number | null,
): Promise<void> {
  const { error } = await createAdminClient()
    .from("influencer_profiles")
    .update({ hub_background_version: version })
    .eq("user_id", userId);
  if (error) {
    throw new Error(`hub background update failed (${error.code})`);
  }
}
