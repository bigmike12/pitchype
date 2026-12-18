"use server";

import { refresh, revalidateTag, updateTag } from "next/cache";
import { after } from "next/server";

import { requireRole } from "@/lib/auth";
import { isPlatform } from "@/lib/creator-profile";
import {
  changeHandleOnce,
  getMyHub,
  hubTag,
  refreshHubOf,
  saveMyHub,
  setHubBackgroundVersion,
  setFirstHandle,
  type HubSave,
} from "@/lib/db/hub";
import { text, type FormState } from "@/lib/form-data";
import {
  checkHandleShape,
  HANDLE_MESSAGES,
  handleProblemMessage,
  normaliseHandle,
} from "@/lib/handles";
import {
  checkHubColours,
  checkHubLink,
  checkSections,
  checkWorkTitle,
  HUB_WORK_TITLE_MESSAGE,
  checkSocialUrl,
  HUB_ACCENTS,
  HUB_COLOUR_MESSAGES,
  HUB_LINK_MESSAGES,
  HUB_SOCIAL_LABELS,
  HUB_SOCIAL_PLATFORMS,
  HUB_THEME_NAMES,
  type HubSocialPlatform,
} from "@/lib/hub";
import { refreshLinkThumbnails } from "@/lib/link-thumbnails";
import { nextImageVersion, processImage } from "@/lib/profile-photo";
import { createRateLimiter } from "@/lib/rate-limit";
import { deleteHubBackground, saveHubBackground } from "@/lib/storage";

const SAVE_FAILED =
  "We couldn’t save that just now. Please try again in a minute.";

export type HubSaveResult =
  | { ok: true }
  | {
      ok: false;
      message: string;
      /** Problems with single links, by their place in the list. */
      linkErrors?: Record<number, string>;
      socialErrors?: Partial<Record<HubSocialPlatform, string>>;
      colourError?: string;
    };

/** The editor's unsaved state, as the browser sends it. Checked here. */
export type HubSaveInput = {
  published: boolean;
  theme: string;
  accent: string;
  /** The creator's own colours, or null for the theme's. */
  colours: {
    background: string;
    text: string;
    button: string;
    buttonText: string;
  } | null;
  sections: string[];
  /** The owner's name for the Work section; blank keeps "Work". */
  workTitle: string;
  /** Visitors may open each sample's original post from the Hub. */
  workLinks: boolean;
  links: { id?: string; title: string; url: string; featured: boolean }[];
  platformsOnHub: Record<string, boolean>;
  socialLinks: Record<string, string>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Authenticate, authorise (creators, their own hub), validate, act.
export async function saveHubAction(
  input: HubSaveInput,
): Promise<HubSaveResult> {
  const user = await requireRole("influencer");
  const hub = await getMyHub(user.id);
  if (!hub) return { ok: false, message: "Set up your profile first." };

  const theme = HUB_THEME_NAMES.find((t) => t === input.theme);
  const accent = HUB_ACCENTS.find((a) => a === input.accent);
  const sections = Array.isArray(input.sections)
    ? checkSections(input.sections.filter((s) => typeof s === "string"))
    : null;
  if (!theme || !accent || !sections || typeof input.published !== "boolean") {
    return { ok: false, message: SAVE_FAILED };
  }
  let colours: HubSave["colours"] = null;
  if (input.colours !== null) {
    const checked = checkHubColours({
      background: String(input.colours?.background ?? ""),
      text: String(input.colours?.text ?? ""),
      button: String(input.colours?.button ?? ""),
      buttonText: String(input.colours?.buttonText ?? ""),
    });
    if (!checked.ok) {
      const message = HUB_COLOUR_MESSAGES[checked.error];
      return { ok: false, message, colourError: message };
    }
    colours = checked.value;
  }
  const workTitle = checkWorkTitle(String(input.workTitle ?? ""));
  if (!workTitle.ok) {
    return { ok: false, message: HUB_WORK_TITLE_MESSAGE };
  }
  if (input.published && !hub.handle) {
    return {
      ok: false,
      message: "Choose your handle before you publish your page.",
    };
  }

  if (!Array.isArray(input.links) || input.links.length > 20) {
    return { ok: false, message: "Your page can have up to 20 links." };
  }
  const linkErrors: Record<number, string> = {};
  const links: HubSave["links"] = [];
  input.links.forEach((link, index) => {
    const checked = checkHubLink({
      title: String(link?.title ?? ""),
      url: String(link?.url ?? ""),
    });
    if (!checked.ok) {
      linkErrors[index] = HUB_LINK_MESSAGES[checked.error];
      return;
    }
    links.push({
      ...(typeof link.id === "string" && UUID.test(link.id)
        ? { id: link.id }
        : {}),
      ...checked.value,
      featured: link.featured === true,
    });
  });
  if (links.filter((link) => link.featured).length > 1) {
    return { ok: false, message: "Only one link can be featured." };
  }

  const socialErrors: Partial<Record<HubSocialPlatform, string>> = {};
  const socialLinks: HubSave["socialLinks"] = {};
  for (const platform of HUB_SOCIAL_PLATFORMS) {
    const raw = String(input.socialLinks?.[platform] ?? "").trim();
    if (raw === "") {
      socialLinks[platform] = null;
    } else if (checkSocialUrl(platform, raw)) {
      socialLinks[platform] = raw;
    } else {
      socialErrors[platform] =
        platform === "website"
          ? "Use a full web address starting with https://."
          : `Use a link to your ${HUB_SOCIAL_LABELS[platform]} profile.`;
    }
  }

  if (
    Object.keys(linkErrors).length > 0 ||
    Object.keys(socialErrors).length > 0
  ) {
    return {
      ok: false,
      message: "Some links need fixing before you can save.",
      linkErrors,
      socialErrors,
    };
  }

  const platformsOnHub: HubSave["platformsOnHub"] = {};
  for (const [platform, show] of Object.entries(input.platformsOnHub ?? {})) {
    if (
      isPlatform(platform) &&
      typeof show === "boolean" &&
      hub.platforms.some((p) => p.platform === platform)
    ) {
      platformsOnHub[platform] = show;
    }
  }

  try {
    await saveMyHub(user.id, {
      published: input.published,
      theme,
      accent,
      colours,
      sections,
      workTitle: workTitle.value,
      workLinks: input.workLinks === true,
      hypeEnabled: sections.includes("hype"),
      links,
      platformsOnHub,
      socialLinks,
    });
  } catch (error) {
    console.error(
      "hub save failed",
      error instanceof Error ? error.message : error,
    );
    return { ok: false, message: SAVE_FAILED };
  }
  if (hub.handle) updateTag(hubTag(hub.handle));
  // Link pictures are fetched once the response has gone, so saving stays
  // quick; the page is refreshed again when they're stored.
  const handle = hub.handle;
  after(async () => {
    const changed = await refreshLinkThumbnails(user.id);
    if (changed && handle) revalidateTag(hubTag(handle), { expire: 0 });
  });
  refresh();
  return { ok: true };
}

export type HandleState = FormState<"handle">;

const HANDLE_RESULT_MESSAGES: Record<string, string> = {
  not_available: "You can’t change your handle again.",
  taken: HANDLE_MESSAGES.taken,
  reserved: HANDLE_MESSAGES.reserved,
  invalid: HANDLE_MESSAGES.invalid,
};

/** Picks a first handle, or uses an existing creator's one free change. */
export async function saveHandleAction(
  _previous: HandleState,
  form: FormData,
): Promise<HandleState> {
  const user = await requireRole("influencer");
  const hub = await getMyHub(user.id);
  if (!hub) return { status: "error", message: "Set up your profile first." };

  const handle = normaliseHandle(text(form, "handle"));
  const shape = handle === "" ? "invalid" : checkHandleShape(handle);
  if (shape) {
    return {
      status: "error",
      errors: { handle: handleProblemMessage(handle, shape) },
      values: { handle },
    };
  }

  let answer: string;
  try {
    answer = hub.handle
      ? await changeHandleOnce(handle)
      : await setFirstHandle(handle);
  } catch (error) {
    console.error(
      "handle save failed",
      error instanceof Error ? error.message : error,
    );
    return { status: "error", message: SAVE_FAILED, values: { handle } };
  }
  if (answer !== "set" && answer !== "changed") {
    return {
      status: "error",
      errors: { handle: HANDLE_RESULT_MESSAGES[answer] ?? SAVE_FAILED },
      values: { handle },
    };
  }
  // The old page and the new one both change.
  if (hub.handle) updateTag(hubTag(hub.handle));
  updateTag(hubTag(handle));
  refresh();
  return { status: "success", values: { handle } };
}

// Hub background ------------------------------------------------------------------------

export type BackgroundState = FormState<"background">;

const isBackgroundUploadRateLimited = createRateLimiter({
  name: "hub-background-upload",
  maxAttempts: 20,
  windowMs: 10 * 60 * 1000,
});

const BACKGROUND_PROBLEMS = {
  too_large: "That picture is over 5MB. Choose a smaller one.",
  unsupported: "Use a JPEG, PNG or WebP picture.",
  unreadable: "We couldn’t read that picture. Try another one.",
} as const;

/** The tall picture at the top of the creator's Hub, already cropped to 4:5. */
export async function uploadHubBackgroundAction(
  _previous: BackgroundState,
  form: FormData,
): Promise<BackgroundState> {
  const user = await requireRole("influencer");
  const file = form.get("background");
  if (!(file instanceof File) || file.size === 0) {
    return {
      status: "error",
      errors: { background: "Choose a picture first." },
    };
  }
  if (await isBackgroundUploadRateLimited(user.id)) {
    return {
      status: "error",
      errors: {
        background:
          "That’s a lot of uploads. Wait a few minutes, then try again.",
      },
    };
  }

  // Checked, stripped of metadata and re-encoded whatever the browser sent.
  const result = await processImage(
    new Uint8Array(await file.arrayBuffer()),
    "hub_background",
  );
  if (!result.ok) {
    return {
      status: "error",
      errors: { background: BACKGROUND_PROBLEMS[result.reason] },
    };
  }

  try {
    const hub = await getMyHub(user.id);
    if (!hub) return { status: "error", message: SAVE_FAILED };
    const previous = hub.hubBackgroundVersion;
    const next = nextImageVersion(previous);
    await saveHubBackground(hub.mediaKey, next, result.webp);
    await setHubBackgroundVersion(user.id, next);
    if (previous !== null) {
      await deleteHubBackground(hub.mediaKey, previous).catch((error) =>
        logBackgroundFailure("old background delete", error),
      );
    }
    await refreshHubOf(user.id);
  } catch (error) {
    logBackgroundFailure("background", error);
    return { status: "error", message: SAVE_FAILED };
  }
  refresh();
  return { status: "success", message: "Background updated." };
}

export async function removeHubBackgroundAction(): Promise<void> {
  const user = await requireRole("influencer");
  const hub = await getMyHub(user.id);
  if (hub?.hubBackgroundVersion == null) return;
  await setHubBackgroundVersion(user.id, null);
  await deleteHubBackground(hub.mediaKey, hub.hubBackgroundVersion).catch(
    (error) => logBackgroundFailure("background delete", error),
  );
  await refreshHubOf(user.id);
  refresh();
}

function logBackgroundFailure(what: string, error: unknown) {
  console.error(
    `my page: ${what} failed`,
    error instanceof Error ? error.message : error,
  );
}
