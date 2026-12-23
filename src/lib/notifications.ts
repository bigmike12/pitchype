// The words and links for notifications. The database stores what happened
// (a kind and the facts, see the create_notifications migration); this file
// turns that into what a person reads, so copy changes need no migration.

import { creatorReceivesKobo, formatDay } from "./campaign.ts";
import { lagosDate } from "./checkpoints.ts";
import {
  formatDateTime,
  PLATFORM_RULES,
  type Platform,
} from "./creator-profile.ts";
import { transferFee } from "./fees.ts";
import { removedAfterWords } from "./media.ts";
import { formatNaira } from "./money.ts";

/**
 * How long notifications are kept, in days after they happened. The daily
 * prune_notifications() (migration 20261218100300) uses the same two ages and
 * keeps money and dispute notices for good; change them together.
 */
export const READ_KEPT_DAYS = 90;
export const UNREAD_KEPT_DAYS = 180;

export type NotificationRow = {
  id: string;
  kind: string;
  data: Record<string, unknown>;
  occurredAt: string;
  readAt: string | null;
};

export type NotificationView = {
  title: string;
  /** A second line: a note, a message preview or what to do next. */
  body: string | null;
  href: string;
};

type Role = "business" | "influencer";

/** What to fix after a failed identity check, in plain words. Duplicate IDs stay neutral. */
export function identityFailureLine(
  kind: string | null,
  reason: string | null,
) {
  const lines: Record<string, string> = {
    name_mismatch:
      kind === "business_cac"
        ? "The name doesn’t match CAC’s records. Check the spelling and try again."
        : `The name doesn’t match your NIN record. Check the spelling against your NIN slip and try again.`,
    selfie_mismatch:
      "Your selfie didn’t match. Try again in good light, facing the camera.",
    liveness_failed:
      "Your selfie didn’t match. Try again in good light, facing the camera.",
    id_not_found: `We couldn’t find that NIN. Check the number and try again.`,
    company_not_found:
      "We couldn’t find that registration number at CAC. Check it and try again.",
    company_inactive:
      "CAC lists this company as not active. Contact us if that looks wrong.",
    not_a_director:
      "That person isn’t listed as a director of your company at CAC. A listed director needs to do this check.",
    duplicate_identity:
      "We weren’t able to confirm it. Contact us if you think this is a mistake.",
  };
  return (
    (reason !== null && Object.hasOwn(lines, reason) ? lines[reason] : null) ??
    "Something went wrong with the check. Please try again."
  );
}

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

/** "2027-03-20" → "20 Mar 2027"; null for anything else, so no "Invalid Date" reaches a person. */
export const mediaDate = (value: unknown): string | null =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? formatDay(value)
    : null;

/** How many videos a media notice is about (at least one). */
export const videoCount = (value: unknown): number =>
  typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 1;

/**
 * What a notification says and where it leads, or null for a kind this
 * version of the app doesn't know (a newer one, say), which is then left out
 * rather than shown blank. `role` only matters for kinds both sides receive.
 */
export function describeNotification(
  n: NotificationRow,
  role: Role = "business",
): NotificationView | null {
  const d = n.data;
  const name = text(d.name) ?? "Someone";
  const title = text(d.campaign_title);
  const quoted = title ? `“${title}”` : "your campaign";
  const theirs = title ? `“${title}”` : "a campaign";
  const campaignId = text(d.campaign_id);
  const note = text(d.note);
  const engagementId = text(d.engagement_id);
  const requestLine = text(d.line) ?? "a service";
  // A rehire offer's own title (the facts' `title`), quoted like a campaign's.
  const offerTitle = text(d.title);
  const offerQuoted = offerTitle ? `“${offerTitle}”` : "a job";

  // Where each side sees a hire; the business and creator pages differ.
  const businessHire = engagementId
    ? `/business/engagements/${engagementId}`
    : "/business/campaigns";
  // There is no list of jobs yet; a creator's applications list their hires.
  const creatorJob = engagementId ? `/jobs/${engagementId}` : "/applications";
  // Each side's page for a dispute about a hire.
  const disputePage = engagementId
    ? role === "business"
      ? `/business/engagements/${engagementId}/dispute`
      : `/jobs/${engagementId}/dispute`
    : role === "business"
      ? "/business/campaigns"
      : "/applications";

  const applicants = campaignId
    ? `/business/campaigns/${campaignId}/applications`
    : "/business/campaigns";
  const businessCampaign = campaignId
    ? `/business/campaigns/${campaignId}`
    : "/business/campaigns";
  const creatorCampaign = campaignId
    ? `/campaigns/${campaignId}`
    : "/applications";

  switch (n.kind) {
    case "application_received":
      return {
        title: `${name} applied to ${quoted}`,
        body: null,
        href: applicants,
      };
    case "application_updated":
      return {
        title: `${name} changed their application to ${quoted}`,
        body: "Their price or note changed.",
        href: applicants,
      };
    case "application_withdrawn":
      return {
        title: `${name} withdrew from ${quoted}`,
        body: null,
        href: `${applicants}${campaignId ? "?tab=closed" : ""}`,
      };
    case "application_shortlisted":
      return {
        title: `${name} shortlisted you for ${theirs}`,
        body: null,
        href: creatorCampaign,
      };
    case "application_hired":
      return {
        title: `${name} hired you for ${theirs}`,
        body: "Work starts once they pay. Don’t start before then.",
        href: creatorCampaign,
      };
    case "application_passed":
      return {
        title: `${name} passed on your application to ${theirs}`,
        body: note,
        href: creatorCampaign,
      };
    case "hire_cancelled":
      return {
        title: `${name} cancelled your hire for ${theirs}`,
        body: "It was cancelled before payment, so no work was due.",
        href: creatorCampaign,
      };
    case "hire_lapsed": {
      // An order from a rate card or a rehire offer has no open place to go
      // back to: the brand asks again, and the creator has no campaign page
      // to open. (`rate_card` is true for either.)
      const fromCard = d.rate_card === true;
      return role === "business"
        ? {
            title: `Your hire of ${name} for ${quoted} lapsed`,
            body: fromCard
              ? "It wasn’t paid within 48 hours. Send a new request or offer if you still want it."
              : "It wasn’t paid within 48 hours, so the place is open again.",
            href: engagementId
              ? `/business/engagements/${engagementId}/pay`
              : applicants,
          }
        : {
            title: `${name}’s hire for ${theirs} lapsed`,
            body: "They didn’t pay within 48 hours, so no work is due.",
            href: fromCard ? "/requests" : creatorCampaign,
          };
    }
    case "hire_funded":
      return {
        title: `${name} paid for ${theirs}`,
        body: "The payment is held safely. You can start work now.",
        href: creatorJob,
      };
    case "work_started":
      return {
        title: `${name} started work on ${quoted}`,
        body: null,
        href: businessHire,
      };
    case "funded_hire_cancelled":
      return role === "business"
        ? {
            title: `${name} withdrew from your paid hire for ${quoted}`,
            body: "The money went back to your wallet.",
            href: businessHire,
          }
        : {
            title: `${name} cancelled your paid hire for ${theirs}`,
            body: "They cancelled before you started work, so nothing is due.",
            href: creatorJob,
          };
    case "work_submitted":
      return {
        title: `${name} submitted work for ${quoted}`,
        body: reviewBody(d.review_deadline_at),
        href: businessHire,
      };
    case "submission_denied":
      return {
        title: `${name} sent back your work for ${theirs}`,
        body: denialBody(d),
        href: creatorJob,
      };
    case "review_reminder": {
      const left =
        d.days_left === 1
          ? "About a day left"
          : typeof d.days_left === "number"
            ? `${d.days_left} days left`
            : "Time is running out";
      return {
        title: `${left} to review ${name}’s work for ${quoted}`,
        body: reviewBody(d.review_deadline_at),
        href: businessHire,
      };
    }
    case "dispute_opened":
      return {
        title: `${name} opened a dispute about ${role === "business" ? quoted : theirs}`,
        body: null,
        href: disputePage,
      };
    case "dispute_statement":
      return {
        title: `${name} added to the dispute about ${role === "business" ? quoted : theirs}`,
        body: null,
        href: disputePage,
      };
    case "dispute_withdrawn":
      return {
        title: `${name} withdrew their dispute about ${role === "business" ? quoted : theirs}`,
        body: "The hire is back where it was.",
        href: disputePage,
      };
    case "engagement_settled":
      // A creator who withdraws after starting settles the hire as a refund
      // at their fault. Only the business hears it (the creator was the
      // actor), so it reads as a withdrawal, not a settlement. An admin's
      // fault refund has the same outcome, so only settled_by tells them apart.
      if (
        role === "business" &&
        d.status === "refunded" &&
        d.outcome === "refund_creator_fault" &&
        d.settled_by === "influencer"
      ) {
        return {
          title: `${name} withdrew from ${quoted}`,
          body: settlementBody(d, role),
          href: businessHire,
        };
      }
      return {
        title: title
          ? `“${title}” was ${d.status === "auto_released" ? "released automatically" : "settled"}`
          : d.status === "auto_released"
            ? "A hire was released automatically"
            : "A hire was settled",
        body: settlementBody(d, role),
        href: role === "business" ? businessHire : creatorJob,
      };
    case "payout_paid":
      return {
        title: `Your ${payoutAmount(d)}payout was sent`,
        body: payoutSentBody(d),
        href: "/wallet",
      };
    case "payout_failed":
      return {
        title: `Your ${payoutAmount(d)}payout didn’t go through`,
        body: "The money is back in your wallet. You can ask for it again.",
        href: "/wallet",
      };
    case "payout_rejected":
      return {
        title: `We couldn’t approve your ${payoutAmount(d)}payout`,
        body: text(d.decision_reason),
        href: "/wallet",
      };
    case "payout_reversed":
      return {
        title: `Your ${payoutAmount(d)}payout was returned`,
        body: "The bank sent the money back, so it is in your wallet again. You can ask for it again.",
        href: "/wallet",
      };
    case "wallet_paid_out":
      return {
        title: `${payoutAmount(d)}was paid out from your wallet`,
        body: "We sent your wallet balance to your bank.",
        href: "/business/wallet",
      };
    case "kickoff_done":
      return {
        title: `${name} confirmed the kickoff for ${quoted}`,
        body: "They’ve read the brief and started on the work.",
        href: businessHire,
      };
    case "checkpoint_done": {
      const due = text(d.due_on);
      return {
        title: `${name} sent a progress checkpoint for ${quoted}`,
        body: due ? `It was due on ${formatDay(due)}.` : null,
        href: businessHire,
      };
    }
    case "checkpoint_late": {
      const due = text(d.due_on);
      const dueLine = due ? `It was due on ${formatDay(due)}. ` : "";
      return {
        title:
          d.kickoff === true
            ? `${name} confirmed the kickoff for ${quoted}, after it was due`
            : `${name} sent a late progress checkpoint for ${quoted}`,
        body: `${dueLine}It’s recorded as late. No money is held back because of a missed checkpoint.`,
        href: businessHire,
      };
    }
    case "checkpoint_reminder": {
      const due = text(d.due_at);
      const what = d.kickoff === true ? "your kickoff" : "a checkpoint";
      return {
        title: `${what[0].toUpperCase()}${what.slice(1)} for ${theirs} is due soon`,
        body: due
          ? `Send it by ${formatDateTime(due)} (Lagos time). Late is still accepted.`
          : "Send it today. Late is still accepted.",
        href: creatorJob,
      };
    }
    case "checkpoint_overdue": {
      const what = d.kickoff === true ? "kickoff" : "checkpoint";
      return role === "business"
        ? {
            title: `${name}’s ${what} for ${quoted} is overdue`,
            body: "We’ve reminded them. If it stays missing, you’ll be able to open a dispute.",
            href: businessHire,
          }
        : {
            title: `Your ${what} for ${theirs} is overdue`,
            body: "Send it as soon as you can; it’s still accepted. No money is held back because of a missed checkpoint.",
            href: creatorJob,
          };
    }
    case "checkpoint_warning": {
      const from = text(d.dispute_from);
      const what = d.kickoff === true ? "kickoff" : "checkpoint";
      return {
        title: `Your ${what} for ${theirs} is still missing`,
        body: `${from ? `From ${formatDateTime(from)}, ` : "Soon "}the business can open a dispute about missing work. Sending it now, even late, closes that door. No money is held back because of a missed checkpoint.`,
        href: creatorJob,
      };
    }
    case "checkpoint_dispute_available": {
      const what = d.kickoff === true ? "kickoff" : "checkpoint";
      return {
        title: `You can now open a dispute about missing work on ${quoted}`,
        body: `${name}’s ${what} is more than 3 days overdue and they’ve been warned. An admin decides every dispute.`,
        href: disputePage,
      };
    }
    case "click_cap_reached": {
      const cap = typeof d.cap === "number" ? d.cap : null;
      const earned = kobo(d.earned_kobo);
      return {
        title: `Your link for ${theirs} reached ${cap === null ? "its limit" : `${cap.toLocaleString("en-NG")} clicks`}`,
        body: `That’s the most this job pays${earned === null ? "" : `: ${formatNaira(earned)} before our fee`}. Your link still works, but more clicks won’t count.`,
        href: creatorJob,
      };
    }
    case "clicks_stopped": {
      const settles = text(d.settles_at);
      return {
        title: `${name} withdrew from ${quoted}`,
        body: `Their link stopped counting. They’re paid for the clicks so far when this settles${settles ? ` on ${formatDateTime(settles)}` : ""}; the rest comes back to your wallet.`,
        href: businessHire,
      };
    }
    case "click_hold_started": {
      const settles = text(d.settles_at);
      const when = settles ? formatDateTime(settles) : "in 3 days";
      const billable = typeof d.billable === "number" ? d.billable : null;
      const earned = kobo(d.earned_kobo);
      const counted =
        billable === null
          ? ""
          : `${billable.toLocaleString("en-NG")} ${billable === 1 ? "click" : "clicks"} counted${earned === null ? "" : `, worth ${formatNaira(earned)}`}. `;
      return {
        title: `Clicks are in for ${role === "business" ? quoted : theirs}`,
        body:
          role === "business"
            ? `${counted}It settles on ${when}. If something looks wrong, raise it before then.`
            : `${counted}You’ll be paid on ${when}, less our fee.`,
        href: role === "business" ? businessHire : creatorJob,
      };
    }
    case "payment_stranded": {
      const amount = kobo(d.amount_kobo);
      // Paystack collected more than the hire cost (its charge passed on):
      // the hire is paid and only the extra went to the wallet.
      if (d.extra === true) {
        return {
          title: `${amount === null ? "The extra you paid" : `The extra ${formatNaira(amount)} you paid`} is in your Pitchype wallet`,
          body: "Your hire is paid. Paystack collected more than the amount due, so we kept only what the hire costs.",
          href: "/business/wallet",
        };
      }
      return {
        title: `Your payment ${amount === null ? "" : `of ${formatNaira(amount)} `}arrived, but this hire could not be started`,
        body: "The money is in your Pitchype wallet.",
        href: "/business/wallet",
      };
    }
    case "identity_verified":
      return {
        title: "Your identity is confirmed",
        body: null,
        href: "/account#identity",
      };
    case "feedback_shipped": {
      const number = typeof d.number === "number" ? `#${d.number} ` : "";
      const request = text(d.title) ?? "your request";
      return {
        title: "Something you asked for is live",
        body: note ? `${number}${request}. ${note}` : `${number}${request}`,
        href: "/feedback",
      };
    }
    case "hype_received":
      return {
        title: hypeReceivedTitle(d),
        body: hypeShareLine(d),
        href: "/hypes",
      };
    case "hype_reversed":
      return {
        title: hypeReversedTitle(d),
        body: hypeReversedBody(d),
        href: "/wallet",
      };
    case "hype_debt_cleared":
      return {
        title: "You’re all clear",
        body: "Withdrawals are open again.",
        href: "/wallet",
      };
    case "rate_request_received": {
      const price = kobo(d.total_kobo);
      return {
        title: `${name} requested ${requestLine}`,
        body: `${price === null ? "You’d earn the price on your card" : `You’d earn ${formatNaira(price)}`} before our fee. Answer within 5 days.`,
        href: "/requests",
      };
    }
    case "rate_request_accepted":
      return {
        title: `${name} accepted your request for ${requestLine}`,
        body: "Pay within 48 hours to start the work.",
        href: engagementId ? businessHire : "/business/requests",
      };
    case "rate_request_declined":
      return {
        title: `${name} declined your request for ${requestLine}`,
        body: text(d.reason),
        href: "/business/requests",
      };
    case "rate_request_lapsed":
      return {
        title: `${name} didn’t answer your request for ${requestLine}`,
        body: "It lapsed after 5 days. You can send another.",
        href: "/business/requests",
      };
    case "rehire_offer_received": {
      const price = kobo(d.price_kobo);
      const by = text(d.deliver_by);
      return {
        title: `${name} offered you ${offerQuoted}${price === null ? "" : `: ${formatNaira(price)}`}${by ? ` by ${formatDay(by)}` : ""}`,
        body: `${price === null ? "You’d receive the price on the offer" : `You’d receive ${formatNaira(creatorReceivesKobo(price))}`} after our fee. Answer within 5 days.`,
        href: "/requests",
      };
    }
    case "rehire_offer_accepted": {
      // total_kobo is the price before our fee (the creator's), not what the
      // brand pays: the words say the fee is added.
      const price = kobo(d.total_kobo);
      return {
        title: `${name} accepted your offer for ${offerQuoted}`,
        body: `Pay within 48 hours to start the work${price === null ? "" : `: ${formatNaira(price)} plus our fee`}.`,
        href: engagementId ? businessHire : "/business/requests",
      };
    }
    case "rehire_offer_declined":
      return {
        title: `${name} declined your offer for ${offerQuoted}`,
        body: text(d.reason),
        href: "/business/requests",
      };
    case "rehire_offer_lapsed":
      return {
        title: `${name} didn’t answer your offer for ${offerQuoted}`,
        body: "It lapsed after 5 days. You can send another.",
        href: "/business/requests",
      };
    // Post drafts (migration 20261223100000). Facts: engagement_id,
    // campaign_id, campaign_title and `name` (the other person), plus
    // `review_by` (the answer-by time) on submitted, reminder and
    // auto_approved, and `reasons` (a list of texts) on changes_requested.
    // The business gets submitted and reminder, the creator approved and
    // changes_requested, both get auto_approved.
    case "draft_submitted": {
      const by = text(d.review_by);
      return {
        title: `${name} sent a draft for ${quoted}`,
        body: by
          ? `Answer by ${formatDateTime(by)}. If you don’t, it’s approved automatically.`
          : "Answer within 3 days. If you don’t, it’s approved automatically.",
        href: businessHire,
      };
    }
    case "draft_reminder": {
      const by = text(d.review_by);
      return {
        title: `About a day left to answer the draft for ${quoted}`,
        body: by
          ? `Answer by ${formatDateTime(by)}. If you don’t, it’s approved automatically and ${text(d.name) ?? "the creator"} can post.`
          : `If you don’t answer, it’s approved automatically and ${text(d.name) ?? "the creator"} can post.`,
        href: businessHire,
      };
    }
    case "draft_approved":
      return {
        title: `Your draft for ${theirs} was approved`,
        body: "You can post it now, then send your work for review.",
        href: creatorJob,
      };
    case "draft_changes_requested": {
      const reasons = Array.isArray(d.reasons)
        ? d.reasons.filter(
            (r): r is string => typeof r === "string" && r.trim() !== "",
          )
        : [];
      return {
        title: `${text(d.name) ?? "The business"} asked for changes to your draft for ${theirs}`,
        body:
          reasons.length > 0
            ? reasons.join(" · ")
            : "You can send a new draft.",
        href: creatorJob,
      };
    }
    case "draft_auto_approved": {
      const them = text(d.name) ?? "the creator";
      return role === "business"
        ? {
            title: `The draft for ${quoted} was approved automatically`,
            body: `You didn’t answer in time, so ${them} can post now.`,
            href: businessHire,
          }
        : {
            title: `Your draft for ${theirs} was approved automatically`,
            body: "The business didn’t answer in time, so you can post it now.",
            href: creatorJob,
          };
    }
    case "identity_needs_review":
      return {
        title: "We’re taking a closer look",
        body: "This usually takes 1–2 working days.",
        href: "/account#identity",
      };
    case "identity_failed":
      return {
        title: "We couldn’t confirm your identity",
        body: identityFailureLine(text(d.kind), text(d.reason)),
        href: "/account#identity",
      };
    case "new_message": {
      const count = typeof d.count === "number" && d.count > 1 ? d.count : 1;
      const conversationId = text(d.conversation_id);
      return {
        title:
          count > 1
            ? `${count} new messages from ${name}`
            : `New message from ${name}`,
        body: text(d.preview),
        href: conversationId ? `/inbox/${conversationId}` : "/inbox",
      };
    }
    case "campaign_approved":
      return {
        title: `${quoted.replace(/^y/, "Y")} is live`,
        body: "We approved it, and creators can apply now.",
        href: businessCampaign,
      };
    case "campaign_sent_back":
      return {
        title: `${quoted.replace(/^y/, "Y")} needs changes`,
        body: note,
        href: businessCampaign,
      };
    case "campaign_taken_down":
      return {
        title: `We took down ${quoted}`,
        body: note,
        href: businessCampaign,
      };
    case "verification_approved":
      return {
        title: `Your ${platformLabel(d.platform)} account is verified`,
        body: null,
        href: "/profile",
      };
    case "verification_rejected":
      return {
        title: `We couldn’t verify your ${platformLabel(d.platform)} account`,
        body:
          text(d.reason) ?? "Check the code is in your bio, then try again.",
        href: "/profile",
      };
    case "profile_hidden":
      return {
        title: "Your profile is hidden from the directory",
        body: note,
        href: "/profile",
      };
    case "portfolio_sample_hidden": {
      // The admin's reason is the second line (null if missing, never blank).
      const caption = text(d.caption);
      return {
        title: caption
          ? `We took down a work sample: “${caption}”`
          : "We took down one of your work samples",
        body: note,
        href: "/profile#samples",
      };
    }
    case "media_expiring": {
      const when = mediaDate(d.date);
      const n = videoCount(d.count);
      if (role === "influencer") {
        return {
          title: `Your video for ${theirs} will be removed${when ? ` on ${when}` : " soon"}`,
          body: "Download a copy if you want to keep it. Your payment and ratings aren’t affected.",
          href: creatorJob,
        };
      }
      if (engagementId) {
        return {
          title: `${n === 1 ? "A creator’s video" : `${n} videos`} on a hire for ${quoted} will be removed${when ? ` on ${when}` : " soon"}`,
          body: "Download a copy if you want to keep it. Your agreement with the creator doesn’t change.",
          href: businessHire,
        };
      }
      return {
        title: `The video on ${quoted} will be removed${when ? ` on ${when}` : " soon"}`,
        body: "Download a copy if you want to keep it.",
        href: businessCampaign,
      };
    }
    case "media_removed": {
      const reason = note ?? removedAfterWords();
      if (role === "influencer") {
        return {
          title: note
            ? `We removed your video for ${theirs}`
            : `Your video for ${theirs} was removed`,
          body: reason,
          href: creatorJob,
        };
      }
      return {
        title: engagementId
          ? note
            ? `We removed a video on a hire for ${quoted}`
            : `A creator’s video on a hire for ${quoted} was removed`
          : `The video on ${quoted} was removed`,
        body: reason,
        href: engagementId ? businessHire : businessCampaign,
      };
    }
    case "campaign_attachment_removed":
      return {
        title: `We removed an attachment from ${quoted}`,
        body: note,
        href: businessCampaign,
      };
    case "cover_removed":
      return {
        title: "We removed your cover picture",
        body: note,
        href: "/profile#cover",
      };
    case "hub_background_removed":
      return {
        title: "We removed your page background",
        body: note,
        href: "/my-page#hub-look",
      };
    case "profile_restored":
      return {
        title: "Your profile is back in the directory",
        body: null,
        href: "/profile",
      };
    case "appeal_answered":
      return {
        title: "We answered your appeal",
        body: null,
        href: "/account/standing",
      };
    // Only TikTok can be connected. Neutral words: never why it stopped.
    case "social_needs_reconnect":
      return {
        title: "Your TikTok connection needs you",
        body: "Reconnect TikTok to keep your figures up to date. Your campaigns and applications are not affected.",
        href: "/profile#platforms",
      };
    // Views flags: neutral words, never why (we can show a gap, not prove it).
    case "audience_flagged": {
      const figures = audienceFigures(d);
      return {
        title: `Views on your ${platformLabel(d.platform)} posts look low for your audience size`,
        body: `${figures ? `${figures} ` : ""}If that’s changed, ask for a recheck on your profile.`,
        href: audienceHref(d.platform),
      };
    }
    case "audience_cleared":
      return {
        ...clearedWords(d),
        href: audienceHref(d.platform),
      };
    case "audience_recheck_done":
      return {
        title: `We’ve rechecked your ${platformLabel(d.platform)} views`,
        body: recheckResult(d.state),
        href: audienceHref(d.platform),
      };
    // Hire ratings: each leads to the reader's own page for the hire.
    case "rating_requested":
      return {
        title:
          role === "business"
            ? `Rate your work with ${text(d.name) ?? "the creator"}`
            : `Rate ${text(d.name) ?? "the business"}`,
        body: "Ratings stay hidden until you both rate or 14 days pass.",
        href: role === "business" ? businessHire : creatorJob,
      };
    case "rating_revealed":
      return {
        title: "You have a new rating",
        body: null,
        href: role === "business" ? businessHire : creatorJob,
      };
    case "rating_reply":
      return {
        title: `${name} replied to your rating`,
        body: null,
        href: role === "business" ? businessHire : creatorJob,
      };
    // Both people on the hire get this; it never says whose rating it was.
    case "rating_hidden":
      return {
        title: `A rating on one of your ${role === "business" ? "hires" : "jobs"} was removed`,
        body: text(d.reason),
        href: role === "business" ? businessHire : creatorJob,
      };
    default:
      return null;
  }
}

/** What the business is asked to do with a new submission, and by when. */
export function reviewBody(deadline: unknown): string {
  const when = text(deadline);
  return when
    ? `Review it by ${formatDateTime(when)}. After that it’s released to them automatically.`
    : "If you don’t respond within 7 days, it’s released to them automatically.";
}

/** The reasons for a denial, then what the creator can do next. */
function denialBody(d: Record<string, unknown>): string | null {
  const reasons = Array.isArray(d.reasons)
    ? d.reasons.filter((r): r is string => typeof r === "string")
    : [];
  const left = typeof d.rounds_left === "number" ? d.rounds_left : null;
  const next =
    left === null
      ? null
      : left > 0
        ? `You can resubmit (${left} ${left === 1 ? "time" : "times"} left) or open a dispute.`
        : "You can’t resubmit again, but you can open a dispute.";
  const line = [reasons.join(" · "), next].filter(Boolean).join(" ");
  return line === "" ? null : line;
}

export function platformLabel(value: unknown): string {
  return typeof value === "string" && value in PLATFORM_RULES
    ? PLATFORM_RULES[value as Platform].label
    : "social";
}

/**
 * "Your recent posts got a median of 260 views for 7,394 followers.", or null
 * when the facts are missing.
 */
export function audienceFigures(d: Record<string, unknown>): string | null {
  const whole = (value: unknown, one: string, many: string) =>
    typeof value === "number" && Number.isInteger(value) && value >= 0
      ? `${value.toLocaleString("en-NG")} ${value === 1 ? one : many}`
      : null;
  const views = whole(d.median_views, "view", "views");
  const followers = whole(d.follower_count, "follower", "followers");
  if (views === null || followers === null) return null;
  return `Your recent posts got a median of ${views} for ${followers}.`;
}

/** The platform's view figures on the creator's profile, or the profile. */
export function audienceHref(platform: unknown): string {
  return typeof platform === "string" && Object.hasOwn(PLATFORM_RULES, platform)
    ? `/profile#audience-${platform}`
    : "/profile";
}

/**
 * Why a views note went: the views fit (a check), there weren’t enough recent
 * posts to check (a check with fewer than 5), or a cut-off change means it no
 * longer applies, which never claims we looked again. A notice from before
 * the state was recorded reads as fitting, as it did then.
 */
export type ClearedReason = "fits" | "not_enough_posts" | "cutoff";

export function clearedReason(d: Record<string, unknown>): ClearedReason {
  if (d.state === "not_enough_posts") return "not_enough_posts";
  if (d.reason === "cutoff") return "cutoff";
  return "fits";
}

// A lookup, not a switch, for the same reason as RECHECK_RESULTS below.
const CLEARED_TITLES: Record<ClearedReason, (platform: string) => string> = {
  fits: (platform) => `Your ${platform} views now fit your audience size`,
  not_enough_posts: (platform) =>
    `We couldn’t find enough recent ${platform} posts to check your views`,
  cutoff: (platform) =>
    `The note about low views on your ${platform} posts no longer applies`,
};

function clearedWords(d: Record<string, unknown>): {
  title: string;
  body: string | null;
} {
  const reason = clearedReason(d);
  return {
    title: CLEARED_TITLES[reason](platformLabel(d.platform)),
    body:
      reason === "not_enough_posts"
        ? "The note about low views is off your profile for now."
        : null,
  };
}

// A lookup, not a switch: notification-email.test.ts reads every `case "…":`
// in this file as a notification kind.
const RECHECK_RESULTS: Record<string, string> = {
  low_views: "They’re still low for your audience size.",
  fits: "They fit your audience size.",
  not_enough_posts: "There weren’t enough recent posts to check.",
};

/** What a finished recheck found, or null for a state this app doesn't know. */
export function recheckResult(state: unknown): string | null {
  return typeof state === "string" && Object.hasOwn(RECHECK_RESULTS, state)
    ? RECHECK_RESULTS[state]
    : null;
}

/** "₦47,500 " ready to sit before "payout", or "" if the amount is missing. */
export function payoutAmount(d: Record<string, unknown>): string {
  const amount = kobo(d.amount_kobo);
  return amount === null ? "" : `${formatNaira(amount)} `;
}

/**
 * What reaches the bank. The notification stores only the gross amount taken
 * from the wallet, so the transfer cost is worked out again with
 * transferFee(), the same table the creator saw when asking (fees.ts mirrors
 * fee_config; if they ever differ, this line is what drifts, not the money).
 */
export function payoutSentBody(d: Record<string, unknown>): string {
  const amount = kobo(d.amount_kobo);
  if (amount === null || amount <= 0) {
    return "It’s on its way to your bank account.";
  }
  const fee = transferFee(amount);
  if (fee >= amount) return "It’s on its way to your bank account.";
  return `${formatNaira(amount - fee)} is on its way to your bank after the ${formatNaira(fee)} transfer cost.`;
}

/** "₦1,000 " ready to sit before "Hype", or "" if the amount is missing. */
function hypeAmount(d: Record<string, unknown>): string {
  const amount = kobo(d.amountKobo);
  return amount === null ? "" : `${formatNaira(amount)} `;
}

/** "Ada sent you a ₦1,000 Hype"; "Someone" when the fan stayed anonymous. */
export function hypeReceivedTitle(d: Record<string, unknown>): string {
  const from =
    typeof d.supporterName === "string" && d.supporterName.trim() !== ""
      ? d.supporterName
      : "Someone";
  const amount = hypeAmount(d);
  return `${from} sent you ${amount ? `a ${amount}` : "a "}Hype`;
}

/** "₦950 is yours after our 5%. You can withdraw it from 9 Dec 2026." */
export function hypeShareLine(d: Record<string, unknown>): string | null {
  const net = kobo(d.netKobo);
  const clearsAt = typeof d.clearsAt === "string" ? new Date(d.clearsAt) : null;
  const when =
    clearsAt && !Number.isNaN(clearsAt.getTime())
      ? ` You can withdraw it from ${formatDay(lagosDate(clearsAt))}.`
      : "";
  if (net === null) return when.trim() || null;
  return `${formatNaira(net)} is yours after our 5%.${when}`;
}

export function hypeReversedTitle(d: Record<string, unknown>): string {
  const amount = hypeAmount(d);
  return `${amount ? `A ${amount}` : "A "}Hype was reversed by the fan’s bank`;
}

/** What came back out of their balance and, if any, what they now owe. */
export function hypeReversedBody(d: Record<string, unknown>): string | null {
  const taken = kobo(d.takenKobo);
  const debt = kobo(d.debtKobo);
  const parts: string[] = [];
  if (taken !== null && taken > 0) {
    parts.push(`${formatNaira(taken)} was taken back from your balance.`);
  }
  if (debt !== null && debt > 0) {
    parts.push(
      `You owe ${formatNaira(debt)}. Withdrawals are paused until it’s cleared.`,
    );
  }
  return parts.length > 0 ? parts.join(" ") : null;
}

export function kobo(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

/** What an admin settlement did with the money, from one side's point of view. */
export function settlementBody(
  d: Record<string, unknown>,
  role: Role,
): string | null {
  const released = kobo(d.released_kobo);
  const refunded = kobo(d.refunded_kobo);
  if (released === null || refunded === null) return null;

  const business = role === "business";
  const toBusiness = business
    ? `${formatNaira(refunded)} went back to your wallet`
    : `${formatNaira(refunded)} went back to the business`;

  if (business) {
    if (released > 0 && refunded > 0) {
      return `${formatNaira(released)} was released to the creator, and ${toBusiness}.`;
    }
    if (released > 0)
      return `${formatNaira(released)} was released to the creator.`;
    return `${toBusiness}.`;
  }

  // The creator is told what reached their wallet. `released_kobo` is the
  // amount that left escrow, before our fee, so it is never shown as the
  // wallet credit. Notices from before the net was recorded fall back to a
  // line that does not claim an amount for the wallet.
  if (released === 0) return `${toBusiness}. Nothing is due to you.`;
  const net = kobo(d.creator_net_kobo);
  const fee = kobo(d.creator_fee_kobo);
  let line: string;
  if (net === null || fee === null) {
    line = `${formatNaira(released)} was released for you. Your wallet gets that less our fee: see the exact amount in your wallet.`;
  } else if (refunded > 0) {
    line = `${formatNaira(net)} was added to your wallet: ${formatNaira(released)} of the job price less our ${formatNaira(fee)} fee.`;
  } else {
    line = `${formatNaira(net)} was added to your wallet: the ${formatNaira(released)} job price less our ${formatNaira(fee)} fee.`;
  }
  return refunded > 0 ? `${line} ${toBusiness}.` : line;
}
