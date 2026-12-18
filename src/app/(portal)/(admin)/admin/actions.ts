"use server";

import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";

import { requireRole } from "@/lib/auth";
import { resolveCampaignReport, transitionCampaign } from "@/lib/db/campaigns";
import {
  HOME_CREATORS_TAG,
  listHomeCreatorPicks,
  setHomeCreatorPicks,
  setPhotoVersion,
} from "@/lib/db/creators";
import { refreshHubOf } from "@/lib/db/hub";
import {
  clearCover,
  clearHubBackground,
  getCreatorImages,
  getSampleImage,
  hideSample,
  resolveReport,
  setCreatorHidden,
} from "@/lib/db/reports";
import {
  parseFollowerCount,
  parseRecentViews,
  percentToBps,
  savedViewsText,
} from "@/lib/audience";
import { isPlatform } from "@/lib/creator-profile";
import { recordAudienceCheck, setAudienceCutoff } from "@/lib/db/audience";
import {
  dismissRatingReport,
  hideRating,
  unhideRating,
} from "@/lib/db/ratings";
import {
  correctConnectedVerification,
  liftConnectionCorrection,
  reviewVerification,
  type ReviewOutcome,
} from "@/lib/db/verification";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { text, type FormState } from "@/lib/form-data";
import { answerAppeal, liftSuspension, voidStrike } from "@/lib/db/moderation";
import { refusalText } from "@/lib/refusals";
import {
  deleteCover,
  deleteHubBackground,
  deleteProfilePhoto,
  deleteSampleImage,
} from "@/lib/storage";

// Each action checks the admin role itself; the database functions check it
// again (they refuse anyone else).

const UUID = /^[0-9a-f-]{36}$/;

/** The follower count and recent views an admin typed, as the forms send them. */
type FiguresField = "followerCount" | "recentViews";

export type ReviewState = FormState<FiguresField | "reason">;

/**
 * The follower count and the recent views, checked before anything is sent:
 * the database refuses bad figures with 22023, which the db functions treat
 * as a failure, not a refusal.
 */
function parseFigures(
  form: FormData,
):
  | { ok: true; followerCount: number; views: number[] }
  | { ok: false; state: FormState<FiguresField> } {
  const values = {
    followerCount: text(form, "followerCount"),
    recentViews: text(form, "recentViews"),
  };
  const followerCount = parseFollowerCount(values.followerCount);
  const views = parseRecentViews(values.recentViews);
  const errors: Partial<Record<FiguresField, string>> = {};
  if (typeof followerCount !== "number") {
    errors.followerCount = followerCount.error;
  }
  if (!Array.isArray(views)) errors.recentViews = views.error;
  if (typeof followerCount !== "number" || !Array.isArray(views)) {
    return { ok: false, state: { status: "error", errors, values } };
  }
  return { ok: true, followerCount, views };
}

export async function reviewVerificationAction(
  _previous: ReviewState,
  form: FormData,
): Promise<ReviewState> {
  await requireRole("admin");
  const requestId = text(form, "requestId");
  const decision = text(form, "decision");
  if (!UUID.test(requestId))
    return { status: "error", message: "Unknown request." };

  let outcome: ReviewOutcome;
  let values: ReviewState["values"];
  if (decision === "verify") {
    const figures = parseFigures(form);
    if (!figures.ok) return figures.state;
    values = {
      followerCount: text(form, "followerCount"),
      recentViews: text(form, "recentViews"),
    };
    // No views typed means no check: they're optional so verifying isn't
    // slowed down.
    outcome = await reviewVerification(requestId, {
      approve: true,
      followerCount: figures.followerCount,
      recentViews: figures.views,
    });
  } else {
    // A rejection always says why: the creator reads it on their profile.
    const reason = text(form, "reason").trim();
    values = { reason };
    if (reason.length < 3 || reason.length > 300) {
      return {
        status: "error",
        errors: {
          reason:
            "Write the reason the creator will see (3 to 300 characters).",
        },
        values,
      };
    }
    outcome = await reviewVerification(requestId, { approve: false, reason });
  }

  if (outcome === "not_waiting") {
    return {
      status: "error",
      message:
        "This request isn’t waiting any more (already reviewed, or the creator changed the handle).",
    };
  }
  // The whole review is one transaction, so neither of these verified anything.
  if (outcome === "not_verified") {
    return {
      status: "error",
      message:
        "Nothing was saved: this handle isn’t the creator’s current one any more.",
      values,
    };
  }
  if (outcome === "invalid_figures") {
    return {
      status: "error",
      message: "Nothing was saved. Check the follower count and the views.",
      values,
    };
  }
  if (outcome === "held_by_connection") {
    return {
      status: "error",
      message:
        "Nothing was saved: another creator verified this handle by connecting their account, and an approval can’t take that badge. Reject this request and ask them to contact us if the account isn’t theirs.",
      values,
    };
  }
  if (outcome === "correction_in_force") {
    return {
      status: "error",
      message:
        "Nothing was saved: you removed this creator’s connected badge for this handle, and a bio code can’t undo that. Lift the correction first if you’ve changed your mind, or reject this request.",
      values,
    };
  }
  sendEmailsAfterResponse();
  refresh();
  return { status: "success" };
}

// Correcting a connected verification -----------------------------------------------------

/**
 * Ends a verification the creator earned by connecting their account, with a
 * reason they read. They can't get it back by connecting again until an admin
 * lifts the correction (`lift_connection_correction`). A refused or stale
 * request does nothing: the list shows what is true after the refresh.
 */
export async function correctConnectedVerificationAction(
  form: FormData,
): Promise<void> {
  await requireRole("admin");
  const requestId = text(form, "requestId");
  const reason = takedownReason(form);
  if (!UUID.test(requestId) || !reason) return;
  await correctConnectedVerification(requestId, reason);
  sendEmailsAfterResponse();
  refresh();
}

/** Lets the creator verify the handle by connecting again; verifies nothing itself. */
export async function liftConnectionCorrectionAction(
  form: FormData,
): Promise<void> {
  await requireRole("admin");
  const requestId = text(form, "requestId");
  const reason = takedownReason(form);
  if (!UUID.test(requestId) || !reason) return;
  await liftConnectionCorrection(requestId, reason);
  sendEmailsAfterResponse();
  refresh();
}

// Audience checks ------------------------------------------------------------------------

export type AudienceCheckState = FormState<FiguresField> & {
  /** Which form sent it, when several forms share one state (the queue). */
  form?: string;
};

/** Records a check on a verified platform (and answers any open recheck on it). */
export async function recordAudienceCheckAction(
  _previous: AudienceCheckState,
  form: FormData,
): Promise<AudienceCheckState> {
  await requireRole("admin");
  const formId = text(form, "formId");
  const creatorId = text(form, "creatorId");
  const platform = text(form, "platform");
  if (!UUID.test(creatorId) || !isPlatform(platform)) {
    return { status: "error", message: "Unknown platform.", form: formId };
  }
  const figures = parseFigures(form);
  if (!figures.ok) return { ...figures.state, form: formId };
  // Blank here would record a check with no posts. (On the verify form blank
  // means no check, so verifying isn't slowed down.)
  if (figures.views.length === 0) {
    return {
      status: "error",
      errors: {
        recentViews: "Enter the views you see. Fewer than 5 is fine.",
      },
      values: {
        followerCount: text(form, "followerCount"),
        recentViews: text(form, "recentViews"),
      },
      form: formId,
    };
  }

  const result = await recordAudienceCheck(
    creatorId,
    platform,
    figures.followerCount,
    figures.views,
  );
  if (!result.ok) {
    return {
      status: "error",
      message:
        result.reason === "not_verified"
          ? "Nothing was saved: this handle isn’t verified any more."
          : refusalText(result.reason),
      values: {
        followerCount: text(form, "followerCount"),
        recentViews: text(form, "recentViews"),
      },
      form: formId,
    };
  }
  sendEmailsAfterResponse();
  refresh();
  // The numbers as read, so a mistyped "250,300" shows as one post.
  return {
    status: "success",
    message: savedViewsText(figures.views),
    form: formId,
  };
}

export type AudienceCutoffState = FormState<"percent">;

/** Sets a platform's cut-off; blank clears it (nothing on it is flagged). */
export async function setAudienceCutoffAction(
  _previous: AudienceCutoffState,
  form: FormData,
): Promise<AudienceCutoffState> {
  await requireRole("admin");
  const platform = text(form, "platform");
  if (!isPlatform(platform)) {
    return { status: "error", message: "Unknown platform." };
  }
  const typed = text(form, "percent");
  const bps = percentToBps(typed);
  if (bps !== null && typeof bps !== "number") {
    return {
      status: "error",
      errors: { percent: bps.error },
      values: { percent: typed },
    };
  }

  const result = await setAudienceCutoff(platform, bps);
  if (!result.ok) {
    return {
      status: "error",
      message: refusalText(result.reason),
      values: { percent: typed },
    };
  }
  sendEmailsAfterResponse();
  refresh();
  return {
    status: "success",
    message: bps === null ? "Cut-off cleared." : "Cut-off saved.",
  };
}

export async function resolveReportAction(form: FormData): Promise<void> {
  await requireRole("admin");
  const reportId = text(form, "reportId");
  if (!UUID.test(reportId)) return;
  await resolveReport(reportId);
  refresh();
}

/** Takes the photo down and closes the report. */
export async function removeReportedPhotoAction(form: FormData): Promise<void> {
  await requireRole("admin");
  const reportId = text(form, "reportId");
  const creatorId = text(form, "creatorId");
  if (!UUID.test(reportId) || !UUID.test(creatorId)) return;

  const images = await getCreatorImages(creatorId);
  if (images && images.photoVersion !== null) {
    await setPhotoVersion(creatorId, null);
    await deleteProfilePhoto(images.mediaKey, images.photoVersion);
  }
  await refreshHubOf(creatorId);
  await resolveReport(reportId);
  refresh();
}

/** A reason as typed: spaces tidied, or null when it isn't 2 to 200 characters. */
function takedownReason(form: FormData): string | null {
  const reason = text(form, "reason").trim().replace(/\s+/g, " ");
  return reason.length >= 2 && reason.length <= 200 ? reason : null;
}

/**
 * Takes one work sample off the creator's page, with a reason they see, and
 * deletes its file so the picture's address stops working too. The report
 * stays open: there may be more to look at.
 */
export async function hideReportedSampleAction(form: FormData): Promise<void> {
  await requireRole("admin");
  const sampleId = text(form, "sampleId");
  const reason = takedownReason(form);
  if (!UUID.test(sampleId) || !reason) return;

  const sample = await getSampleImage(sampleId);
  if (!sample) return;
  await hideSample(sampleId, reason);
  if (sample.imageVersion !== null) {
    await deleteSampleImage(sample.mediaKey, sampleId, sample.imageVersion);
  }
  // The creator's Hub shows their samples too.
  await refreshHubOf(sample.creatorId);
  refresh();
}

/**
 * Removes the creator's cover and deletes its file. The creator is told, with
 * the reason (clear_cover sends the notice).
 */
export async function removeReportedCoverAction(form: FormData): Promise<void> {
  await requireRole("admin");
  const creatorId = text(form, "creatorId");
  const reason = takedownReason(form);
  if (!UUID.test(creatorId) || !reason) return;

  const images = await getCreatorImages(creatorId);
  const removed = await clearCover(creatorId, reason);
  if (removed !== null && images) await deleteCover(images.mediaKey, removed);
  await refreshHubOf(creatorId);
  refresh();
}

export async function removeReportedHubBackgroundAction(
  form: FormData,
): Promise<void> {
  await requireRole("admin");
  const creatorId = text(form, "creatorId");
  const reason = takedownReason(form);
  if (!UUID.test(creatorId) || !reason) return;

  const images = await getCreatorImages(creatorId);
  const removed = await clearHubBackground(creatorId, reason);
  if (removed !== null && images) {
    await deleteHubBackground(images.mediaKey, removed);
  }
  await refreshHubOf(creatorId);
  sendEmailsAfterResponse();
  refresh();
}

/** Hides the profile from the directory and closes the report. */
export async function hideReportedCreatorAction(form: FormData): Promise<void> {
  await requireRole("admin");
  const reportId = text(form, "reportId");
  const creatorId = text(form, "creatorId");
  const reason = text(form, "reason").trim().replace(/\s+/g, " ");
  if (
    !UUID.test(reportId) ||
    !UUID.test(creatorId) ||
    reason.length < 2 ||
    reason.length > 200
  ) {
    return;
  }
  await setCreatorHidden(creatorId, reason);
  await refreshHubOf(creatorId);
  sendEmailsAfterResponse();
  await resolveReport(reportId);
  refresh();
}

export async function unhideCreatorAction(form: FormData): Promise<void> {
  await requireRole("admin");
  const creatorId = text(form, "creatorId");
  if (!UUID.test(creatorId)) return;
  await setCreatorHidden(creatorId, null);
  await refreshHubOf(creatorId);
  sendEmailsAfterResponse();
  refresh();
}

// Campaigns ----------------------------------------------------------------------------

export async function approveCampaignAction(form: FormData): Promise<void> {
  await requireRole("admin");
  const campaignId = text(form, "campaignId");
  if (!UUID.test(campaignId)) return;
  // "stale" (someone else got there first) needs nothing more than a refresh.
  const result = await transitionCampaign(campaignId, "approve");
  if (result.ok) sendEmailsAfterResponse();
  refresh();
}

export async function sendBackCampaignAction(form: FormData): Promise<void> {
  await requireRole("admin");
  const campaignId = text(form, "campaignId");
  const note = text(form, "note").trim().replace(/\s+/g, " ");
  if (!UUID.test(campaignId) || note.length < 2 || note.length > 500) return;
  const result = await transitionCampaign(campaignId, "reject", note);
  if (result.ok) sendEmailsAfterResponse();
  refresh();
}

export async function resolveCampaignReportAction(
  form: FormData,
): Promise<void> {
  await requireRole("admin");
  const reportId = text(form, "reportId");
  if (!UUID.test(reportId)) return;
  await resolveCampaignReport(reportId);
  refresh();
}

/** Takes the campaign down (the business sees the reason) and closes the report. */
export async function takeDownCampaignAction(form: FormData): Promise<void> {
  await requireRole("admin");
  const reportId = text(form, "reportId");
  const campaignId = text(form, "campaignId");
  const reason = text(form, "reason").trim().replace(/\s+/g, " ");
  if (
    !UUID.test(reportId) ||
    !UUID.test(campaignId) ||
    reason.length < 2 ||
    reason.length > 200
  ) {
    return;
  }
  const result = await transitionCampaign(campaignId, "take_down", reason);
  if (result.ok) sendEmailsAfterResponse();
  await resolveCampaignReport(reportId);
  refresh();
}

// Account standing -----------------------------------------------------------------------
// Every decision needs a written reason; the database refuses one without.

export type StandingDecisionState = FormState<"reason">;

export async function standingDecisionAction(
  _previous: StandingDecisionState,
  form: FormData,
): Promise<StandingDecisionState> {
  await requireRole("admin");
  const decision = text(form, "decision");
  const target = text(form, "target");
  const reason = text(form, "reason").trim();
  const values = { reason };
  if (!UUID.test(target)) {
    return { status: "error", message: "Something went wrong.", values };
  }
  const limit = decision === "answer" || decision === "decline" ? 1000 : 200;
  if (reason.length < 2 || reason.length > limit) {
    return {
      status: "error",
      errors: {
        reason: `Write 2 to ${limit.toLocaleString("en-NG")} characters.`,
      },
      values,
    };
  }

  const result =
    decision === "void"
      ? await voidStrike(target, reason)
      : decision === "lift"
        ? await liftSuspension(target, reason)
        : decision === "answer" || decision === "decline"
          ? await answerAppeal(target, reason, decision === "decline")
          : null;
  if (!result) return { status: "error", message: "Unknown decision.", values };
  if (!result.ok) {
    return { status: "error", message: refusalText(result.reason), values };
  }
  sendEmailsAfterResponse();
  refresh();
  return { status: "success", message: "Done." };
}

// Ratings --------------------------------------------------------------------------------
// Hiding and unhiding need a reason of 3 to 500 characters (both people on the
// hire see a hiding's reason); dismissing a report takes an optional note.

export type RatingDecisionState = FormState<"reason" | "note">;

/** What hiding or unhiding a rating no longer in that state (no_such_rating) says. */
const RATING_ALREADY_DONE = "It may already be hidden or shown.";

/** The reason as typed, trimmed, or null when it isn't 3 to 500 characters. */
function ratingReason(form: FormData): string | null {
  const reason = text(form, "reason").trim();
  const length = [...reason].length;
  return length >= 3 && length <= 500 ? reason : null;
}

/** Hides a revealed rating (and its reply) and closes its open reports. */
export async function hideRatingAction(
  _previous: RatingDecisionState,
  form: FormData,
): Promise<RatingDecisionState> {
  await requireRole("admin");
  const ratingId = text(form, "ratingId");
  const values = { reason: text(form, "reason") };
  if (!UUID.test(ratingId)) {
    return { status: "error", message: refusalText("no_such_rating"), values };
  }
  const reason = ratingReason(form);
  if (!reason) {
    return {
      status: "error",
      errors: { reason: "Write 3 to 500 characters." },
      values,
    };
  }
  const result = await hideRating(ratingId, reason);
  // Not refreshed on a refusal, so the row (and this message) stays put.
  if (!result.ok) {
    return {
      status: "error",
      message:
        result.reason === "no_such_rating"
          ? RATING_ALREADY_DONE
          : refusalText(result.reason),
      values,
    };
  }
  sendEmailsAfterResponse();
  refresh();
  return { status: "success", message: "Rating hidden. Both people are told." };
}

/** Shows a hidden rating again. Nobody is told; the reason is kept on record. */
export async function unhideRatingAction(
  _previous: RatingDecisionState,
  form: FormData,
): Promise<RatingDecisionState> {
  await requireRole("admin");
  const ratingId = text(form, "ratingId");
  const values = { reason: text(form, "reason") };
  if (!UUID.test(ratingId)) {
    return { status: "error", message: refusalText("no_such_rating"), values };
  }
  const reason = ratingReason(form);
  if (!reason) {
    return {
      status: "error",
      errors: { reason: "Write 3 to 500 characters." },
      values,
    };
  }
  const result = await unhideRating(ratingId, reason);
  if (!result.ok) {
    return {
      status: "error",
      message:
        result.reason === "no_such_rating"
          ? RATING_ALREADY_DONE
          : refusalText(result.reason),
      values,
    };
  }
  refresh();
  return { status: "success", message: "Rating shown again." };
}

/** Closes a report without hiding the rating. Nobody is told. */
export async function dismissRatingReportAction(
  _previous: RatingDecisionState,
  form: FormData,
): Promise<RatingDecisionState> {
  await requireRole("admin");
  const reportId = text(form, "reportId");
  const values = { note: text(form, "note") };
  const note = values.note.trim();
  if (!UUID.test(reportId)) {
    return { status: "error", message: refusalText("no_such_report"), values };
  }
  if ([...note].length > 500) {
    return {
      status: "error",
      errors: { note: "Keep the note to 500 characters or fewer." },
      values,
    };
  }
  const result = await dismissRatingReport(reportId, note === "" ? null : note);
  if (!result.ok) {
    return { status: "error", message: refusalText(result.reason), values };
  }
  refresh();
  return { status: "success", message: "Report closed." };
}

// Home page creators -------------------------------------------------------------------
// Each change saves the whole ordered list (set_home_creator_picks), then
// refreshes the home page's cached creators so the change shows straight away.

const SLUG = /^[a-z0-9-]{1,70}$/;

async function pickedSlugs(): Promise<string[]> {
  return (await listHomeCreatorPicks()).map((pick) => pick.slug);
}

async function saveHomeCreators(slugs: string[]): Promise<void> {
  const result = await setHomeCreatorPicks(slugs);
  if (!result.ok) redirect(`/admin/home-creators?error=${result.code}`);
  updateTag(HOME_CREATORS_TAG);
  refresh();
}

export async function addHomeCreatorAction(form: FormData): Promise<void> {
  await requireRole("admin");
  const slug = text(form, "slug");
  if (!SLUG.test(slug)) return;
  const slugs = await pickedSlugs();
  if (slugs.includes(slug)) return;
  await saveHomeCreators([...slugs, slug]);
}

export async function removeHomeCreatorAction(form: FormData): Promise<void> {
  await requireRole("admin");
  const slug = text(form, "slug");
  if (!SLUG.test(slug)) return;
  const slugs = await pickedSlugs();
  if (!slugs.includes(slug)) return;
  await saveHomeCreators(slugs.filter((s) => s !== slug));
}

export async function moveHomeCreatorAction(form: FormData): Promise<void> {
  await requireRole("admin");
  const slug = text(form, "slug");
  const direction = text(form, "direction");
  if (!SLUG.test(slug) || (direction !== "up" && direction !== "down")) return;
  const slugs = await pickedSlugs();
  const from = slugs.indexOf(slug);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= slugs.length) return;
  [slugs[from], slugs[to]] = [slugs[to], slugs[from]];
  await saveHomeCreators(slugs);
}
