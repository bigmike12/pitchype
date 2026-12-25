"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { requireRole } from "@/lib/auth";
import {
  BUSINESS_ACTIONS,
  lagosToday,
  parseAttachmentLinks,
  parseCampaignForm,
  parseLiveEditForm,
  type CampaignAction,
  type CampaignField,
} from "@/lib/campaign";
import { setCampaignAttachments } from "@/lib/db/campaign-files";
import {
  deleteDraft,
  getOwnCampaign,
  saveCampaignDraft,
  transitionCampaign,
  updateLiveCampaign,
} from "@/lib/db/campaigns";
import { listClickPrices } from "@/lib/db/click-prices";
import { listNiches } from "@/lib/db/creators";
import { setDraftsRequired } from "@/lib/db/drafts";
import { recheckDomainForLink } from "@/lib/db/domains";
import { scanCampaignLinks } from "@/lib/db/link-scans";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { parseDraftsRequired } from "@/lib/drafts";
import { text, type FormState } from "@/lib/form-data";
import { refusalText } from "@/lib/refusals";

export type CampaignFormState = FormState<CampaignField>;
export type ActionState = { status: "idle" | "error"; message?: string };

const SAVE_FAILED =
  "We couldn’t save your campaign just now. Please try again in a minute.";

// Every action checks the session and role itself. Ownership is checked by
// the database: row level security and transition_campaign() only let a
// business touch its own campaigns.

export async function saveCampaignAction(
  _previous: CampaignFormState,
  form: FormData,
): Promise<CampaignFormState> {
  const user = await requireRole("business");
  const existing = text(form, "campaignId");
  // A UGC campaign has its own form and its own save; this one would write
  // influencer-only fields onto it (the database refuses those too).
  if (existing) {
    const current = await getOwnCampaign(user.id, existing);
    if (current?.campaignType === "ugc") {
      return {
        status: "error",
        message: refusalText("wrong_campaign_type"),
        values: typed(form),
      };
    }
  }
  const [niches, clickPrices] = await Promise.all([
    listNiches(),
    listClickPrices(),
  ]);
  const parsed = parseCampaignForm(
    form,
    niches.map((n) => n.slug),
    lagosToday(),
    clickPrices,
  );
  if (!parsed.ok) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      errors: parsed.errors,
      values: parsed.values,
    };
  }

  const attachmentLinks = parseAttachmentLinks(form);
  if (!attachmentLinks.ok) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      errors: { attachments: attachmentLinks.error },
      values: typed(form),
    };
  }
  // Ids of the files to keep, in order; blank entries are ignored.
  const attachmentFiles = form
    .getAll("attachmentFile")
    .filter((v): v is string => typeof v === "string" && v !== "");

  // A per-click campaign cannot require drafts (campaigns_drafts_fixed_check),
  // and the form hides the switch for it, so a draft saved earlier with the
  // switch on would fail that check when saved as per click. Clear it first,
  // while the stored model is still fixed. This step never blocks the save: a
  // campaign that has left draft is reported by the save itself.
  if (existing && parsed.value.paymentModel === "per_click") {
    try {
      await setDraftsRequired(existing, false);
    } catch (error) {
      logFailure("drafts switch clear", error);
    }
  }

  let id: string;
  try {
    const saved = await saveCampaignDraft(existing || null, parsed.value);
    if (saved === "not_a_draft") {
      return {
        status: "error",
        message:
          "This campaign has been submitted, so only its wording, places and deadlines can change now.",
        values: typed(form),
      };
    }
    id = saved;
  } catch (error) {
    logFailure("save", error);
    return { status: "error", message: SAVE_FAILED, values: typed(form) };
  }
  // The approval-before-posting switch is its own call, made only once the
  // draft is saved. If only it fails, open the draft with the reason beside the
  // field rather than showing the form again, which would make a second draft
  // of a new campaign.
  let draftsRefusal: string | null = null;
  try {
    const set = await setDraftsRequired(id, parseDraftsRequired(form));
    if (!set.ok) draftsRefusal = set.reason;
  } catch (error) {
    logFailure("drafts switch", error);
    draftsRefusal = "failed";
  }
  // The draft is saved; if only its attachments weren’t, open it with a
  // notice rather than showing the form again, which would make a second
  // draft of a new campaign.
  let attachments: Awaited<ReturnType<typeof setCampaignAttachments>> =
    "campaign_locked";
  try {
    attachments = await setCampaignAttachments(
      id,
      attachmentLinks.links,
      attachmentFiles,
    );
  } catch (error) {
    logFailure("attachments", error);
  }
  if (attachments !== "ok" || draftsRefusal) {
    const problems = new URLSearchParams();
    if (attachments !== "ok") problems.set("attachments", "failed");
    if (draftsRefusal) problems.set("drafts", draftsRefusal);
    redirect(`/business/campaigns/${id}/edit?${problems}`);
  }
  redirect(`/business/campaigns/${id}`);
}

export async function liveEditAction(
  _previous: CampaignFormState,
  form: FormData,
): Promise<CampaignFormState> {
  const user = await requireRole("business");
  const id = text(form, "campaignId");
  const campaign = await getOwnCampaign(user.id, id);
  if (!campaign || !["open", "paused"].includes(campaign.status)) {
    return {
      status: "error",
      message: "This campaign can’t be edited now. Refresh to see why.",
    };
  }
  if (campaign.campaignType === "ugc") {
    return {
      status: "error",
      message: refusalText("wrong_campaign_type"),
      values: typed(form),
    };
  }

  const parsed = parseLiveEditForm(form, campaign);
  if (!parsed.ok) {
    return { status: "error", errors: parsed.errors, values: parsed.values };
  }
  try {
    const outcome = await updateLiveCampaign(id, parsed.value);
    if (outcome === "locked") {
      return {
        status: "error",
        message: "This campaign can’t be edited now. Refresh to see why.",
        values: typed(form),
      };
    }
    if (outcome === "window_closed") {
      return {
        status: "error",
        errors: {
          deliverBy:
            "Clicks have stopped, so the end date can’t change. The campaign settles 72 hours after it ended.",
        },
        values: typed(form),
      };
    }
  } catch (error) {
    logFailure("live edit", error);
    return { status: "error", message: SAVE_FAILED, values: typed(form) };
  }
  redirect(`/business/campaigns/${id}`);
}

export async function campaignTransitionAction(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const user = await requireRole("business");
  const id = text(form, "campaignId");
  const action = text(form, "action") as CampaignAction;
  if (!BUSINESS_ACTIONS.includes(action)) {
    return { status: "error", message: "Unknown action." };
  }

  // A verified website stays verified only while its DNS record is there, so
  // look again before the database decides (migration 20261219100000).
  if (action === "submit") {
    const campaign = await getOwnCampaign(user.id, id);
    if (campaign?.destinationUrl) {
      await recheckDomainForLink(user.id, campaign.destinationUrl);
    }
    if (campaign) {
      // A scanner that is down must not stop a campaign: the database then
      // sends it to an admin because no link has a clean answer.
      await scanCampaignLinks(id, campaign.destinationUrl).catch((error) =>
        logFailure("link scan", error),
      );
    }
  }

  const result = await transitionCampaign(id, action);
  if (!result.ok) {
    return {
      status: "error",
      message:
        result.reason === "invalid"
          ? sentence(result.message)
          : result.reason === "identity_required"
            ? refusalText("identity_required")
            : "This campaign changed since you opened it. Refresh the page and try again.",
    };
  }
  sendEmailsAfterResponse();
  refresh();
  return { status: "idle" };
}

export async function deleteDraftAction(form: FormData): Promise<void> {
  await requireRole("business");
  await deleteDraft(text(form, "campaignId"));
  redirect("/business/campaigns");
}

/** What was typed, so a failed save shows it again rather than clearing it. */
function typed(form: FormData): CampaignFormState["values"] {
  const fields: CampaignField[] = [
    "title",
    "brief",
    "guidelines",
    "price",
    "places",
    "applicationsCloseOn",
    "postFrom",
    "deliverBy",
    "endsOn",
  ];
  return Object.fromEntries(fields.map((f) => [f, text(form, f).trim()]));
}

/** The database's messages are lower-case fragments; make them sentences. */
function sentence(message: string) {
  const trimmed = message.trim();
  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}${trimmed.endsWith(".") ? "" : "."}`;
}

function logFailure(what: string, error: unknown) {
  console.error(
    `campaigns: ${what} failed`,
    error instanceof Error ? error.message : error,
  );
}
