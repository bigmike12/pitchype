"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import {
  isPlatform,
  MAX_SAMPLES,
  parseAboutForm,
  parsePlatformForm,
  parseSampleForm,
  PLATFORM_RULES,
  publishProblems,
  type AboutField,
  type PlatformField,
  type SampleField,
} from "@/lib/creator-profile";
import {
  createSample,
  deleteSample,
  getOwnCreatorProfile,
  listNiches,
  listOwnSamples,
  removePlatform,
  savePlatform,
  setCoverVersion,
  setCreatorIndexing,
  setCreatorPublished,
  setPhotoVersion,
  setSampleImageVersion,
  swapSamples,
  updateCreatorAbout,
  updateSample,
} from "@/lib/db/creators";
import { refreshHubOf } from "@/lib/db/hub";
import { requestAudienceRecheck } from "@/lib/db/audience";
import { setSocialSharing } from "@/lib/db/social";
import { requestVerification, submitVerification } from "@/lib/db/verification";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { isUuid, text, type FormState } from "@/lib/form-data";
import {
  nextImageVersion,
  processImage,
  processProfilePhoto,
} from "@/lib/profile-photo";
import { createRateLimiter } from "@/lib/rate-limit";
import { refusalText } from "@/lib/refusals";
import {
  READERS,
  disconnectSocial,
  isSocialPlatform,
  readAudienceQuietly,
} from "@/lib/social-actions";
import { readFailureText } from "@/lib/social-card";
import type { SocialPlatform } from "@/lib/social-rows";
import {
  deleteCover,
  deleteProfilePhoto,
  deleteSampleImage,
  saveCover,
  saveProfilePhoto,
  saveSampleImage,
} from "@/lib/storage";

export type AboutState = FormState<AboutField>;
export type PlatformState = FormState<PlatformField>;
export type PhotoState = FormState<"photo">;
export type CoverState = FormState<"cover">;
export type SampleState = FormState<SampleField | "image">;
export type RecheckState = FormState<never>;
export type SocialState = FormState<never>;

const SAVE_FAILED =
  "We couldn’t save that just now. Please try again in a minute.";

// Every action checks the session and role itself, and only ever touches the
// signed-in creator's own rows: the user id comes from the session.

export async function saveAboutAction(
  _previous: AboutState,
  form: FormData,
): Promise<AboutState> {
  const user = await requireRole("influencer");
  const niches = await listNiches();
  const parsed = parseAboutForm(
    form,
    niches.map((n) => n.slug),
  );
  if (!parsed.ok) {
    return { status: "error", errors: parsed.errors, values: parsed.values };
  }
  try {
    await updateCreatorAbout(user.id, parsed.value);
  } catch (error) {
    logFailure("about", error);
    return { status: "error", message: SAVE_FAILED };
  }
  await refreshHubOf(user.id);
  refresh();
  return { status: "success", message: "Saved." };
}

export async function savePlatformAction(
  _previous: PlatformState,
  form: FormData,
): Promise<PlatformState> {
  const user = await requireRole("influencer");
  const parsed = parsePlatformForm(form);
  if (!parsed) return { status: "error", message: SAVE_FAILED };
  if (!parsed.ok) {
    return { status: "error", errors: parsed.errors, values: parsed.values };
  }
  try {
    await savePlatform(user.id, parsed.value);
  } catch (error) {
    logFailure("platform", error);
    return { status: "error", message: SAVE_FAILED, values: valuesOf(form) };
  }
  await refreshHubOf(user.id);
  refresh();
  // Show what was stored ("bayo.cooks"), not what was typed (a pasted link).
  return {
    status: "success",
    message: "Saved.",
    values: {
      handle: parsed.value.handle,
      followerRange: parsed.value.followerRange,
    },
  };
}

export async function removePlatformAction(form: FormData): Promise<void> {
  const user = await requireRole("influencer");
  const platform = text(form, "platform");
  if (!isPlatform(platform)) return;
  await removePlatform(user.id, platform);
  await refreshHubOf(user.id);
  refresh();
}

// Codes are cheap to make but each one replaces the last; this stops a stuck
// button from churning them.
const isVerificationRateLimited = createRateLimiter({
  name: "verification",
  maxAttempts: 10,
  windowMs: 60 * 60 * 1000,
});

export async function requestVerificationAction(form: FormData): Promise<void> {
  const user = await requireRole("influencer");
  const platform = text(form, "platform");
  if (!isPlatform(platform) || (await isVerificationRateLimited(user.id)))
    return;
  await requestVerification(platform);
  refresh();
}

export async function submitVerificationAction(form: FormData): Promise<void> {
  await requireRole("influencer");
  const requestId = text(form, "requestId");
  if (!/^[0-9a-f-]{36}$/.test(requestId)) return;
  // "expired" needs no message: the page then offers a new code.
  await submitVerification(requestId);
  refresh();
}

// Audience rechecks -------------------------------------------------------------------

/**
 * Asks Pitchype to check a platform's views again. The database enforces the
 * limits (a check to recheck, one open request, one a week), so no rate
 * limiter here; its refusal is shown in words.
 */
export async function requestAudienceRecheckAction(
  _previous: RecheckState,
  form: FormData,
): Promise<RecheckState> {
  const user = await requireRole("influencer");
  const platform = text(form, "platform");
  if (!isPlatform(platform)) return { status: "error", message: SAVE_FAILED };
  try {
    const result = await requestAudienceRecheck(platform);
    if (!result.ok) {
      return { status: "error", message: refusalText(result.reason) };
    }
  } catch (error) {
    logFailure("audience recheck", error);
    return { status: "error", message: SAVE_FAILED };
  }
  // A connected account is read at once, which answers the request. If it
  // can't be, the request stays open for an admin.
  const answered =
    isSocialPlatform(platform) &&
    (await readAudienceQuietly(user.id, platform, { ignoreDailyLimit: true }));
  if (answered) sendEmailsAfterResponse();
  refresh();
  return {
    status: "success",
    message:
      answered && isSocialPlatform(platform)
        ? `We’ve read your latest figures from ${PLATFORM_RULES[platform].label}.`
        : "Recheck requested. We’ll let you know when it’s done.",
  };
}

// Connected accounts --------------------------------------------------------------------

// The once-a-day limit counts only reads that wrote a check, and two presses
// can both pass it; this caps how often one person makes us call TikTok,
// YouTube or Instagram (one limit for all three).
const isSocialReadRateLimited = createRateLimiter({
  name: "social-read",
  maxAttempts: 5,
  windowMs: 60 * 60 * 1000,
});

const SOCIAL_FAILED = readFailureText("unavailable");

export async function updateSocialFiguresAction(
  _previous: SocialState,
  form: FormData,
): Promise<SocialState> {
  const user = await requireRole("influencer");
  const platform = text(form, "platform");
  if (!isSocialPlatform(platform)) {
    return { status: "error", message: SOCIAL_FAILED };
  }
  try {
    if (await isSocialReadRateLimited(user.id)) {
      return {
        status: "error",
        message: "That’s a lot of tries. Wait an hour, then try again.",
      };
    }
    const result = await READERS[platform](user.id, new Date(), {});
    if (!result.ok) {
      // The connection may now need reconnecting, or be gone.
      refresh();
      return {
        status: "error",
        message: readFailureText(result.reason, platform),
      };
    }
  } catch (error) {
    logSocialFailure(platform, "figures", error);
    return { status: "error", message: SOCIAL_FAILED };
  }
  sendEmailsAfterResponse();
  refresh();
  return { status: "success", message: "Figures updated." };
}

export async function disconnectSocialAction(
  _previous: SocialState,
  form: FormData,
): Promise<SocialState> {
  const user = await requireRole("influencer");
  const platform = text(form, "platform");
  if (!isSocialPlatform(platform)) {
    return { status: "error", message: SOCIAL_FAILED };
  }
  try {
    await disconnectSocial(user.id, platform, new Date());
  } catch (error) {
    logSocialFailure(platform, "disconnect", error);
    return { status: "error", message: SOCIAL_FAILED };
  }
  refresh();
  return {
    status: "success",
    message: `${PLATFORM_RULES[platform].label} disconnected.`,
  };
}

export async function setSocialSharingAction(
  _previous: SocialState,
  form: FormData,
): Promise<SocialState> {
  const user = await requireRole("influencer");
  const platform = text(form, "platform");
  // Businesses never see YouTube figures (YouTube's rules), so there is nothing to allow.
  if (!isSocialPlatform(platform) || platform === "youtube") {
    return { status: "error", message: SOCIAL_FAILED };
  }
  const allow = text(form, "allow") === "true";
  try {
    if (!(await setSocialSharing(user.id, platform, allow))) {
      return { status: "error", message: SOCIAL_FAILED };
    }
  } catch (error) {
    logSocialFailure(platform, "sharing", error);
    return { status: "error", message: SOCIAL_FAILED };
  }
  refresh();
  return {
    status: "success",
    message: allow
      ? "Businesses you work with can now see these figures."
      : "Businesses can no longer see these figures.",
  };
}

export async function setPublishedAction(form: FormData): Promise<void> {
  const user = await requireRole("influencer");
  const publish = text(form, "published") === "true";
  if (publish) {
    const profile = await getOwnCreatorProfile(user.id);
    if (
      !profile ||
      publishProblems({
        niches: profile.niches,
        platformCount: profile.platforms.length,
      }).length > 0
    ) {
      return;
    }
  }
  await setCreatorPublished(user.id, publish);
  await refreshHubOf(user.id);
  refresh();
}

export async function setIndexingAction(form: FormData): Promise<void> {
  const user = await requireRole("influencer");
  await setCreatorIndexing(user.id, text(form, "allowIndexing") === "true");
  refresh();
}

// Photos ------------------------------------------------------------------------------

// Shared by the photo, the cover and work samples (up to eight pictures).
const isUploadRateLimited = createRateLimiter({
  name: "photo-upload",
  maxAttempts: 20,
  windowMs: 10 * 60 * 1000,
});

const TOO_MANY_UPLOADS =
  "That’s a lot of uploads. Wait a few minutes, then try again.";

const PHOTO_PROBLEMS = {
  too_large: "That photo is over 5MB. Choose a smaller one.",
  unsupported: "Use a JPEG, PNG or WebP photo.",
  unreadable: "We couldn’t read that photo. Try another one.",
} as const;

export async function uploadPhotoAction(
  _previous: PhotoState,
  form: FormData,
): Promise<PhotoState> {
  const user = await requireRole("influencer");
  const file = form.get("photo");
  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", errors: { photo: "Choose a photo first." } };
  }
  if (await isUploadRateLimited(user.id)) {
    return {
      status: "error",
      errors: { photo: TOO_MANY_UPLOADS },
    };
  }

  const result = await processProfilePhoto(
    new Uint8Array(await file.arrayBuffer()),
  );
  if (!result.ok) {
    return {
      status: "error",
      errors: { photo: PHOTO_PROBLEMS[result.reason] },
    };
  }

  try {
    const profile = await getOwnCreatorProfile(user.id);
    if (!profile) return { status: "error", message: SAVE_FAILED };
    const previous = profile.photoVersion;
    const next = nextImageVersion(previous);

    await saveProfilePhoto(profile.mediaKey, next, result.webp);
    await setPhotoVersion(user.id, next);
    if (previous !== null) {
      // Best effort: a leftover old file is harmless, a failed upload isn't.
      await deleteProfilePhoto(profile.mediaKey, previous).catch((error) =>
        logFailure("old photo delete", error),
      );
    }
  } catch (error) {
    logFailure("photo", error);
    return { status: "error", message: SAVE_FAILED };
  }
  await refreshHubOf(user.id);
  refresh();
  return { status: "success", message: "Photo updated." };
}

export async function removePhotoAction(): Promise<void> {
  const user = await requireRole("influencer");
  const profile = await getOwnCreatorProfile(user.id);
  if (profile?.photoVersion == null) return;
  await setPhotoVersion(user.id, null);
  await deleteProfilePhoto(profile.mediaKey, profile.photoVersion).catch(
    (error) => logFailure("photo delete", error),
  );
  await refreshHubOf(user.id);
  refresh();
}

// Covers -----------------------------------------------------------------------------

const COVER_PROBLEMS = {
  too_large: "That picture is over 5MB. Choose a smaller one.",
  unsupported: "Use a JPEG, PNG or WebP picture.",
  unreadable: "We couldn’t read that picture. Try another one.",
} as const;

export async function uploadCoverAction(
  _previous: CoverState,
  form: FormData,
): Promise<CoverState> {
  const user = await requireRole("influencer");
  const file = form.get("cover");
  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", errors: { cover: "Choose a picture first." } };
  }
  if (await isUploadRateLimited(user.id)) {
    return { status: "error", errors: { cover: TOO_MANY_UPLOADS } };
  }

  const result = await processImage(
    new Uint8Array(await file.arrayBuffer()),
    "cover",
  );
  if (!result.ok) {
    return {
      status: "error",
      errors: { cover: COVER_PROBLEMS[result.reason] },
    };
  }

  try {
    const profile = await getOwnCreatorProfile(user.id);
    if (!profile) return { status: "error", message: SAVE_FAILED };
    const previous = profile.coverVersion;
    const next = nextImageVersion(previous);

    await saveCover(profile.mediaKey, next, result.webp);
    await setCoverVersion(user.id, next);
    if (previous !== null) {
      await deleteCover(profile.mediaKey, previous).catch((error) =>
        logFailure("old cover delete", error),
      );
    }
    await refreshHubOf(user.id);
  } catch (error) {
    logFailure("cover", error);
    return { status: "error", message: SAVE_FAILED };
  }
  refresh();
  return { status: "success", message: "Cover updated." };
}

export async function removeCoverAction(): Promise<void> {
  const user = await requireRole("influencer");
  const profile = await getOwnCreatorProfile(user.id);
  if (profile?.coverVersion == null) return;
  await setCoverVersion(user.id, null);
  await deleteCover(profile.mediaKey, profile.coverVersion).catch((error) =>
    logFailure("cover delete", error),
  );
  await refreshHubOf(user.id);
  refresh();
}

// Work samples --------------------------------------------------------------------------

export async function addSampleAction(
  _previous: SampleState,
  form: FormData,
): Promise<SampleState> {
  const user = await requireRole("influencer");
  const parsed = parseSampleForm(form);
  const file = form.get("image");
  const hasFile = file instanceof File && file.size > 0;
  if (!parsed.ok || !hasFile) {
    return {
      status: "error",
      errors: {
        ...(parsed.ok ? {} : parsed.errors),
        ...(hasFile ? {} : { image: "Choose a picture of your work." }),
      },
      values: parsed.ok ? undefined : parsed.values,
    };
  }
  if (await isUploadRateLimited(user.id)) {
    return { status: "error", errors: { image: TOO_MANY_UPLOADS } };
  }

  const profile = await getOwnCreatorProfile(user.id);
  if (!profile) return { status: "error", message: SAVE_FAILED };
  const samples = await listOwnSamples(user.id, profile.mediaKey);
  if (samples.length >= MAX_SAMPLES) {
    return {
      status: "error",
      message: `You have ${MAX_SAMPLES} samples, the most a profile shows. Remove one to add another.`,
    };
  }
  // The first free place, so a removed sample's gap is filled.
  const taken = new Set(samples.map((s) => s.position));
  const position = [0, 1, 2, 3, 4, 5].find((p) => !taken.has(p)) ?? 0;

  const result = await processImage(
    new Uint8Array(await file.arrayBuffer()),
    "sample",
  );
  if (!result.ok) {
    return {
      status: "error",
      errors: { image: COVER_PROBLEMS[result.reason] },
    };
  }

  let sampleId: string | null = null;
  try {
    const created = await createSample(user.id, position, parsed.value);
    if (created === "taken") {
      return {
        status: "error",
        message:
          "Your samples changed in another tab. Reload the page and try again.",
      };
    }
    sampleId = created.id;
    await saveSampleImage(profile.mediaKey, sampleId, 1, result.webp);
    await setSampleImageVersion(user.id, sampleId, 1);
  } catch (error) {
    logFailure("sample", error);
    // Don't leave a row without a picture behind.
    if (sampleId) await deleteSample(user.id, sampleId).catch(() => undefined);
    return { status: "error", message: SAVE_FAILED };
  }
  await refreshHubOf(user.id);
  refresh();
  return { status: "success", message: "Sample added." };
}

export async function updateSampleAction(
  _previous: SampleState,
  form: FormData,
): Promise<SampleState> {
  const user = await requireRole("influencer");
  const sampleId = text(form, "sampleId");
  if (!isUuid(sampleId)) return { status: "error", message: SAVE_FAILED };
  const parsed = parseSampleForm(form);
  if (!parsed.ok) {
    return { status: "error", errors: parsed.errors, values: parsed.values };
  }
  try {
    await updateSample(user.id, sampleId, parsed.value);
  } catch (error) {
    logFailure("sample update", error);
    return { status: "error", message: SAVE_FAILED };
  }
  await refreshHubOf(user.id);
  refresh();
  return { status: "success", message: "Saved." };
}

export async function removeSampleAction(form: FormData): Promise<void> {
  const user = await requireRole("influencer");
  const sampleId = text(form, "sampleId");
  if (!isUuid(sampleId)) return;
  const profile = await getOwnCreatorProfile(user.id);
  if (!profile) return;
  const removed = await deleteSample(user.id, sampleId);
  if (removed?.imageVersion != null) {
    await deleteSampleImage(
      profile.mediaKey,
      sampleId,
      removed.imageVersion,
    ).catch((error) => logFailure("sample image delete", error));
  }
  await refreshHubOf(user.id);
  refresh();
}

/** Moves a sample one place earlier ("up") or later ("down"). */
export async function moveSampleAction(form: FormData): Promise<void> {
  const user = await requireRole("influencer");
  const sampleId = text(form, "sampleId");
  const direction = text(form, "direction");
  if (!isUuid(sampleId) || (direction !== "up" && direction !== "down")) return;
  const profile = await getOwnCreatorProfile(user.id);
  if (!profile) return;
  const samples = await listOwnSamples(user.id, profile.mediaKey);
  const index = samples.findIndex((s) => s.id === sampleId);
  const neighbour = samples[direction === "up" ? index - 1 : index + 1];
  if (index === -1 || !neighbour) return;
  await swapSamples(sampleId, neighbour.id);
  await refreshHubOf(user.id);
  refresh();
}

function valuesOf(form: FormData): PlatformState["values"] {
  return {
    handle: text(form, "handle").trim(),
    followerRange: text(form, "followerRange"),
  };
}

// The name only: nothing from TikTok or a stored token may reach the log.
function logSocialFailure(
  platform: SocialPlatform,
  what: string,
  error: unknown,
) {
  console.error(
    `profile: ${platform} ${what} failed`,
    error instanceof Error ? error.name : "NonError",
  );
}

function logFailure(what: string, error: unknown) {
  console.error(
    `profile: ${what} failed`,
    error instanceof Error ? error.message : error,
  );
}
