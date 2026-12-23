// Which notification kinds are emailed, and which of them a person can switch
// off. Email is a delivery channel off the notifications table (CLAUDE.md §8):
// an email means you need to act, or money moved. Everything else can be
// turned off in four groups. A kind missing here is never emailed, and a test
// fails if describeNotification handles a kind that has no entry.

export type EmailGroup = "applications" | "campaigns" | "messages" | "hypes";

/** "always" kinds are money or deadline emails and ignore the switches. */
export type EmailPolicy = "always" | EmailGroup;

export type EmailPreferences = {
  applications: boolean;
  campaigns: boolean;
  messages: boolean;
  /** Fans' Hypes (creators only); on unless switched off. */
  hypes: boolean;
};

/**
 * What a person has before they choose anything (no stored row). Chat email
 * is opt-in; it matches the database default and claim_due_emails().
 */
export const DEFAULT_EMAIL_PREFERENCES: EmailPreferences = {
  applications: true,
  campaigns: true,
  messages: false,
  hypes: true,
};

export const EMAIL_POLICY: Record<string, EmailPolicy> = {
  application_received: "applications",
  application_updated: "applications",
  application_withdrawn: "applications",
  application_shortlisted: "applications",
  application_passed: "applications",
  hire_cancelled: "applications",
  work_started: "applications",
  kickoff_done: "applications",
  checkpoint_done: "applications",
  checkpoint_late: "applications",
  rating_requested: "applications",
  rating_revealed: "applications",
  rating_reply: "applications",

  campaign_approved: "campaigns",
  campaign_sent_back: "campaigns",

  new_message: "messages",

  hype_received: "hypes",

  application_hired: "always",
  checkpoint_reminder: "always",
  checkpoint_overdue: "always",
  checkpoint_warning: "always",
  checkpoint_dispute_available: "always",
  hire_lapsed: "always",
  hire_funded: "always",
  funded_hire_cancelled: "always",
  work_submitted: "always",
  submission_denied: "always",
  review_reminder: "always",
  dispute_opened: "always",
  dispute_statement: "always",
  dispute_withdrawn: "always",
  engagement_settled: "always",
  payout_paid: "always",
  payout_failed: "always",
  payout_rejected: "always",
  payout_reversed: "always",
  wallet_paid_out: "always",
  payment_stranded: "always",
  click_cap_reached: "always",
  click_hold_started: "always",
  clicks_stopped: "always",
  campaign_taken_down: "always",
  verification_approved: "always",
  verification_rejected: "always",
  profile_hidden: "always",
  portfolio_sample_hidden: "always",
  cover_removed: "always",
  hub_background_removed: "always",
  campaign_attachment_removed: "always",
  // A file is about to go: the one chance to keep a copy.
  media_expiring: "always",
  media_removed: "always",
  profile_restored: "always",
  appeal_answered: "always",
  identity_verified: "always",
  identity_failed: "always",
  identity_needs_review: "always",
  // A views flag changes which campaigns a creator can apply to.
  audience_flagged: "always",
  audience_cleared: "always",
  audience_recheck_done: "always",
  // Their figures stop updating until they act.
  social_needs_reconnect: "always",
  // The person asked to be told by sending the request, and it's rare.
  feedback_shipped: "always",
  hype_reversed: "always",
  hype_debt_cleared: "always",
  // Someone is waiting on an answer, or on being told the answer.
  rate_request_received: "always",
  rate_request_accepted: "always",
  rate_request_declined: "always",
  rate_request_lapsed: "always",
  // The same, for an offer to someone the brand has already worked with.
  rehire_offer_received: "always",
  rehire_offer_accepted: "always",
  rehire_offer_declined: "always",
  rehire_offer_lapsed: "always",
  // The business has 3 days to answer a draft, and the creator waits on the answer.
  draft_submitted: "always",
  draft_reminder: "always",
  draft_approved: "always",
  draft_changes_requested: "always",
  draft_auto_approved: "always",
  // An admin removed something about you or that you wrote, like a hidden sample.
  rating_hidden: "always",
};

export function wantsEmail(
  kind: string,
  preferences: EmailPreferences,
): boolean {
  // Object.hasOwn: a kind like "constructor" must not find an inherited entry.
  if (!Object.hasOwn(EMAIL_POLICY, kind)) return false;
  const policy = EMAIL_POLICY[kind];
  return policy === "always" || preferences[policy];
}

/** An unchecked checkbox is absent from a form, so absent means off. */
export function parseEmailPreferences(form: FormData): EmailPreferences {
  return {
    applications: form.has("applications"),
    campaigns: form.has("campaigns"),
    messages: form.has("messages"),
    hypes: form.has("hypes"),
  };
}
