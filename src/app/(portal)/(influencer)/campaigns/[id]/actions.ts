"use server";

import { refresh } from "next/cache";

import {
  parseApplicationForm,
  type ApplicationField,
} from "@/lib/applications";
import { requireRole, requireUser } from "@/lib/auth";
import { takingApplications } from "@/lib/campaign";
import {
  applyToCampaign,
  applyToUgcCampaign,
  editApplication,
  setApplicationRate,
  withdrawApplication,
} from "@/lib/db/applications";
import {
  getCampaign,
  reportCampaign,
  type CampaignReportReason,
} from "@/lib/db/campaigns";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import {
  text,
  typedValues,
  type FieldErrors,
  type FormState,
} from "@/lib/form-data";
import { createRateLimiter } from "@/lib/rate-limit";
import { refusalText } from "@/lib/refusals";
import { parseSampleLinks } from "@/lib/ugc";

export type CampaignReportState = FormState<"reason" | "note">;

const REASONS: CampaignReportReason[] = [
  "scam_or_fraud",
  "off_platform_contact",
  "banned_content",
  "misleading",
  "other",
];

const isRateLimited = createRateLimiter({
  name: "campaign-report",
  maxAttempts: 5,
  windowMs: 10 * 60 * 1000,
});

export async function reportCampaignAction(
  _previous: CampaignReportState,
  form: FormData,
): Promise<CampaignReportState> {
  const user = await requireUser();
  const reason = text(form, "reason") as CampaignReportReason;
  const note = text(form, "note").trim();
  const values = { reason, note };

  if (!REASONS.includes(reason)) {
    return {
      status: "error",
      errors: { reason: "Choose what’s wrong." },
      values,
    };
  }
  if (note.length > 500) {
    return {
      status: "error",
      errors: { note: "Use 500 characters or fewer." },
      values,
    };
  }
  if (await isRateLimited(user.id)) {
    return {
      status: "error",
      message: "That’s a lot of reports. Wait a few minutes, then try again.",
      values,
    };
  }

  try {
    const outcome = await reportCampaign(
      text(form, "campaignId"),
      reason,
      note || null,
    );
    if (outcome === "not_found") {
      return {
        status: "error",
        message: "This campaign is no longer open.",
        values,
      };
    }
  } catch (error) {
    console.error(
      "campaign report failed",
      error instanceof Error ? error.message : error,
    );
    return {
      status: "error",
      message: "We couldn’t send your report just now. Please try again.",
      values,
    };
  }
  return {
    status: "success",
    message: "Thanks. Our team will look at this campaign.",
  };
}

// Applying ----------------------------------------------------------------------------

export type ApplyState = FormState<ApplicationField>;

const isApplyLimited = createRateLimiter({
  name: "apply",
  maxAttempts: 10,
  windowMs: 10 * 60 * 1000,
});

/**
 * Applies, or edits an application when `applicationId` is set. The price
 * is checked against the campaign as the server reads it, never the form;
 * eligibility, places and standing are checked by the database.
 */
export async function applyAction(
  _previous: ApplyState,
  form: FormData,
): Promise<ApplyState> {
  const user = await requireRole("influencer");
  const campaignId = text(form, "campaignId");
  const applicationId = text(form, "applicationId");
  const values = {
    price: text(form, "price"),
    rate: text(form, "rate"),
    note: text(form, "note"),
  };

  if (await isApplyLimited(user.id)) {
    return {
      status: "error",
      message: "Too many tries. Wait a few minutes, then try again.",
      values,
    };
  }
  const campaign = await getCampaign(campaignId);
  // Someone who applied can still read a closed campaign, so reading it is no
  // longer proof that it takes applications or changes to them.
  if (
    !campaign ||
    campaign.priceKobo === null ||
    !takingApplications(campaign.status, campaign.applicationsCloseOn)
  ) {
    return { status: "error", message: refusalText("campaign_closed"), values };
  }
  // A new application to a UGC job carries samples and the usage agreement, so
  // it only goes through applyUgcAction. Changing an application you already
  // have is the same for both kinds.
  if (campaign.campaignType === "ugc" && !applicationId) {
    return {
      status: "error",
      message:
        "This is a UGC job. Apply from its page so you can add your samples and accept the usage terms.",
      values,
    };
  }
  const parsed = parseApplicationForm(
    form,
    campaign.priceKobo,
    campaign.paymentModel,
    campaign.cpcKobo,
    campaign.minCpcKobo,
  );
  if (!parsed.ok) {
    return { status: "error", errors: parsed.errors, values: parsed.values };
  }

  const result = applicationId
    ? await editApplication(applicationId, parsed.value)
    : await applyToCampaign(campaign.id, parsed.value);
  if (!result.ok) {
    return { status: "error", message: refusalText(result.reason), values };
  }

  // A per-click campaign's rate is a second call, made for every apply or
  // edit so that applying again after a lapsed hire clears an old rate.
  const perClick = campaign.paymentModel === "per_click";
  if (perClick) {
    const savedId = applicationId || (result.value as string);
    const saved = await setApplicationRate(
      savedId,
      parsed.value.proposedCpcKobo,
    );
    if (!saved.ok) {
      sendEmailsAfterResponse();
      refresh();
      return {
        status: "error",
        message: `${applicationId ? "Your note was saved" : "Your application was sent"}, but your rate wasn’t: ${refusalText(saved.reason)} Change it under “Change your rate or note”.`,
        values,
      };
    }
  }
  sendEmailsAfterResponse();
  refresh();
  return {
    status: "success",
    message: applicationId
      ? `Saved. The business sees your new ${perClick ? "rate" : "price"} and note.`
      : "Applied. The business can now see your application.",
    values,
  };
}

// "sampleUrl" and "sampleCaption" are the rows of links, kept so an error can show them again.
export type ApplyUgcField =
  "price" | "note" | "samples" | "agree" | "sampleUrl" | "sampleCaption";
export type ApplyUgcState = FormState<ApplyUgcField>;

/**
 * Applies to a UGC job: up to 3 sample links, an optional price of the
 * creator's own and a short pitch, and the tick that accepts the campaign's
 * usage terms. The terms are read from the campaign as the server has them,
 * never the form, and the database records the acceptance with the application.
 * Every problem is reported together, so one try shows everything to fix.
 */
export async function applyUgcAction(
  _previous: ApplyUgcState,
  form: FormData,
): Promise<ApplyUgcState> {
  const user = await requireRole("influencer");
  const campaignId = text(form, "campaignId");
  // What was typed comes back after an error, including the rows of links.
  const values = typedValues(form);

  if (await isApplyLimited(user.id)) {
    return {
      status: "error",
      message: "Too many tries. Wait a few minutes, then try again.",
      values,
    };
  }
  const campaign = await getCampaign(campaignId);
  if (
    !campaign ||
    campaign.priceKobo === null ||
    !takingApplications(campaign.status, campaign.applicationsCloseOn)
  ) {
    return { status: "error", message: refusalText("campaign_closed"), values };
  }
  if (campaign.campaignType !== "ugc" || !campaign.ugc) {
    return {
      status: "error",
      message: "This isn’t a UGC job, so it can’t be applied to this way.",
      values,
    };
  }

  const errors: FieldErrors<ApplyUgcField> = {};
  const parsed = parseApplicationForm(form, campaign.priceKobo);
  if (!parsed.ok) {
    if (parsed.errors.price) errors.price = parsed.errors.price;
    if (parsed.errors.note) errors.note = parsed.errors.note;
  }
  // Read the rows from the form itself, not the joined typed values, so a
  // line break in a hand-made request can't shift a caption onto another link.
  const urls = form
    .getAll("sampleUrl")
    .map((v) => (typeof v === "string" ? v : ""));
  const captions = form
    .getAll("sampleCaption")
    .map((v) => (typeof v === "string" ? v : ""));
  const samples = parseSampleLinks(
    urls.map((url, i) => ({ url, caption: captions[i] ?? "" })),
    campaign.ugc.samples_required,
  );
  if (!samples.ok) errors.samples = samples.message;
  const accepted = text(form, "agree") === "on";
  if (!accepted) errors.agree = refusalText("usage_terms_not_accepted");
  if (!parsed.ok || !samples.ok || !accepted) {
    return { status: "error", errors, values };
  }

  const result = await applyToUgcCampaign(
    campaign.id,
    parsed.value,
    samples.links,
    accepted,
  );
  if (!result.ok) {
    return { status: "error", message: refusalText(result.reason), values };
  }
  sendEmailsAfterResponse();
  refresh();
  return {
    status: "success",
    message:
      "Applied. The business can see your application and your samples, and that you accepted the usage terms.",
    values,
  };
}

export async function withdrawAction(form: FormData): Promise<void> {
  await requireRole("influencer");
  const result = await withdrawApplication(text(form, "applicationId"));
  if (result.ok) sendEmailsAfterResponse();
  refresh();
}
