// Every refusal the Stage 5 to 7 database functions raise (errcode P0001, the
// code as the message), with the words people see. One list for
// applications, payments, reviewing work, disputes, chat and account
// standing, because several codes (not_allowed, activity_paused,
// account_suspended) are shared.
// No framework imports, so it can be unit-tested.

const REFUSAL_TEXT = {
  // Applying and hiring
  campaign_full: "All places on this campaign are taken.",
  campaign_closed: "This campaign isn’t taking applications any more.",
  not_eligible: "You don’t meet this campaign’s requirements yet.",
  already_applied: "You’ve already applied to this campaign.",
  profile_not_listed:
    "Publish your profile first, so the business can see who’s applying.",
  price_invalid: "Enter a whole number of naira, ₦5,000 or more.",
  per_click_no_review:
    "This job is paid by its clicks, so there’s no work to send for review.",
  price_fixed_per_click:
    "The budget per creator is fixed on this campaign. You can propose a different price per click instead.",
  rate_invalid:
    "Enter a price per click that isn’t under the campaign’s lowest and fits the budget in whole clicks.",
  rate_below_minimum:
    "That is under this campaign’s lowest price per click. Propose a higher one.",
  rate_per_click_only: "Only pay-per-click campaigns have a price per click.",
  click_price_invalid:
    "Enter whole naira: a minimum of ₦50 or more, and a suggested price of at least the minimum.",
  general_price_required:
    "The general price can’t be removed. Change it instead.",
  rate_changed:
    "The creator changed their price per click since you opened this page. Check the new rate and approve again.",
  note_too_long: "Keep your note to 500 characters or fewer.",
  application_locked: "This application has already been decided.",
  no_such_application: "We couldn’t find that application.",
  price_changed:
    "The creator changed their price since you opened this page. Check the new price and approve again.",
  creator_unavailable: "This creator can’t be hired right now.",
  engagement_locked: "This hire can’t be changed any more.",
  no_such_engagement: "We couldn’t find that hire.",
  no_such_campaign: "We couldn’t find that campaign.",
  places_below_held:
    "You’ve already hired more creators than that. Keep at least that many places.",
  // Paying for a hire
  payment_in_progress:
    "A payment for this hire is still going through. Try again in 30 minutes.",
  payment_mismatch:
    "The amount paid didn’t match this hire, so the hire isn’t paid yet. If your card was charged, contact us and we’ll sort it out.",
  not_enough_balance:
    "Your wallet doesn’t cover this hire. Pay the rest by card.",
  wallet_covers_total:
    "Your wallet covers this hire. Pay from your wallet instead.",
  batch_size:
    "Choose between 2 and 20 hires to pay together. To pay one hire, open it and pay there.",
  wallet_has_balance:
    "You have money in your wallet, which is used first. Pay each hire from its own page so the wallet is applied.",
  fee_notice_required:
    "Tick the box to confirm you’ve read that our fee isn’t refundable.",
  // Settling a hire (admins)
  release_invalid:
    "Release a whole number of naira, from ₦0 up to the hire’s price.",
  settle_reason_required: "Write a reason of up to 500 characters.",
  escrow_mismatch:
    "This hire’s escrow doesn’t match its price. Open its money trail to see why.",
  // Admin alerts
  alert_note_required: "Write a note of 3 to 500 characters on what you found.",
  no_such_alert: "We couldn’t find that alert.",
  alert_resolved: "Someone has already resolved this alert.",
  // Submitting and reviewing work
  no_rounds_left:
    "You’ve used all 3 resubmissions. You can open a dispute or withdraw from the job.",
  review_closed:
    "The review time for this work has ended, so the money has been released to the creator.",
  proof_required: "Add at least one link or one screenshot.",
  proof_invalid:
    "Check your proof: up to 10 links starting with http:// or https://, each up to 500 characters, up to 5 different screenshots, and a note of up to 1,000 characters.",
  reasons_required: "Give 1 to 5 reasons, each 3 to 500 characters.",
  dispute_open:
    "There’s an open dispute on this hire. An admin will decide it.",
  not_your_file: "One of those screenshots can’t be used. Upload it again.",
  // Disputes
  dispute_not_allowed_yet:
    "You can open a dispute about missing work once the deliver-by date has passed and the creator has had a week since starting.",
  dispute_reason_invalid: "Explain the problem in 20 to 2,000 characters.",
  statement_invalid: "Write a statement of up to 2,000 characters.",
  no_such_dispute: "We couldn’t find that dispute.",
  dispute_closed: "This dispute has already been closed.",
  contact_details:
    "Keep contact details, such as phone numbers and emails, out of what you write here.",
  // Checkpoints
  kickoff_confirmations_required:
    "Tick both boxes to confirm the kickoff: you’ve read the brief and started the work.",
  checkpoint_evidence_missing:
    "This checkpoint needs the evidence the campaign asks for. Check what’s listed above the form.",
  checkpoint_not_yours: "You can’t send evidence for this checkpoint.",
  checkpoint_closed:
    "This checkpoint doesn’t take evidence any more, or doesn’t apply to this job.",
  checkpoint_not_open:
    "This checkpoint opens for evidence the day before it’s due. Send it then.",
  checkpoints_outstanding:
    "Send the kickoff and any checkpoint that’s due before you submit your final work. Late is fine.",
  final_requirements_missing:
    "Your final submission is missing something the campaign asks for. Check the list above the form.",
  hire_not_running:
    "This job has ended, so it doesn’t take any more kickoffs or checkpoints.",
  // Payouts
  no_bank_account: "Add a bank account before asking for a payout.",
  payout_too_small: "The smallest payout is ₦1,000.",
  payout_fee_too_high:
    "The transfer fee would take the whole payout. Ask for a larger amount.",
  payout_not_enough_balance:
    "Your wallet doesn’t hold that much. Ask for your balance or less.",
  no_such_payout: "We couldn’t find that payout.",
  payout_not_pending: "This payout has already been decided.",
  payout_reason_required: "Write a reason of up to 500 characters.",
  // Money corrections
  payout_not_paid: "Only a payout that was marked paid can be reversed.",
  payout_already_reversed: "This payout has already been reversed.",
  correction_reason_invalid: "Write a reason of 10 to 500 characters.",
  correction_reference_invalid:
    "Enter the outside reference, 3 to 100 characters.",
  correction_reference_used:
    "That reference is already recorded against another correction.",
  correction_amount_invalid:
    "That amount doesn’t fit. A reversal returns between what the bank was sent and the amount taken from the wallet.",
  correction_not_enough_balance:
    "That’s more than the business’s wallet holds.",
  no_such_business: "We couldn’t find that business.",
  // Shared
  not_allowed: "You can’t do this with this person.",
  activity_paused:
    "New activity is paused on your account for now. See your account standing.",
  account_suspended:
    "Your account is suspended while we review it. See your account standing.",
  // Chat
  message_length: "Write a message of up to 2,000 characters.",
  // Standing and appeals
  nothing_to_appeal: "There’s nothing on your account to appeal.",
  appeal_open: "You already have an appeal waiting for an answer.",
  appeal_too_soon: "You can send one appeal a day. Try again tomorrow.",
  reason_required: "Give a reason of 2 to 200 characters.",
  answer_required: "Write an answer of 2 to 1,000 characters.",
  appeal_not_open: "This appeal has already been answered.",
  no_such_strike: "We couldn’t find that strike.",
  // Identity checks and screening
  identity_required:
    "Confirm your identity first. You can do it from your account page.",
  already_verified: "Your identity is already confirmed.",
  check_in_review:
    "Your last check is still being looked at. This usually takes 1–2 working days.",
  attempt_limit:
    "You’ve used all your tries for now. Contact us and we’ll help you through it.",
  screening_hold:
    "We need to review your account before you can hire. This usually takes 1–2 working days.",
  invalid_legal_name: "Enter your full legal name, 3 to 200 characters.",
  invalid_kind: "That kind of check isn’t available for your account.",
  invalid_review_outcome: "Choose one of the listed outcomes.",
  identity_reason_required: "Write a reason of 3 to 500 characters.",
  no_such_check: "We couldn’t find that identity check.",
  check_not_in_review: "This check isn’t waiting for a decision.",
  no_such_screening: "We couldn’t find that screening.",
  screening_not_pending: "This screening has already been decided.",
  // Connected accounts
  handle_not_verified:
    "Connect the account whose handle we’ve verified on your profile.",
  account_connected_elsewhere:
    "That account can’t be connected here. Contact us if it’s yours.",
  no_connection: "Connect your TikTok account first.",
  handle_changed:
    "Your TikTok handle doesn’t match the one on your profile. Check both match, then try again.",
  // Audience checks
  too_few_to_clear:
    "TikTok shows too few recent videos to recheck your views. Request a recheck and we’ll look.",
  not_verified: "Verify this account first.",
  not_checked: "We haven’t checked this account’s views yet.",
  recheck_open:
    "You’ve already asked for a recheck. We’ll let you know when it’s done.",
  recheck_too_soon:
    "You can ask for another recheck a week after the last one.",
  // Hire ratings
  not_party: "This isn’t your hire.",
  not_rateable: "This hire can’t be rated.",
  rating_closed: "Ratings for this hire are closed.",
  rating_contact_details: "Keep contact details out of ratings.",
  reply_closed: "Replies can be changed for 7 days.",
  report_open: "You’ve already reported this rating.",
  rating_not_revealed:
    "This rating isn’t visible yet. Only a revealed rating can be removed.",
  // Not raised as P0001: replying to, reporting, hiding or unhiding a rating
  // the caller can't act on answers P0002, which db/ratings.ts maps here.
  no_such_rating: "We couldn’t find that rating.",
  // Also P0002: dismissing a rating report that isn't open any more.
  no_such_report: "That report is already closed.",
  // Feedback requests
  feedback_invalid:
    "Check the request: a title of 3 to 120 characters and details of 10 to 2,000.",
  no_such_feedback: "We couldn’t find that request.",
  is_duplicate:
    "This request is merged into another. Change the main request instead.",
  main_is_duplicate:
    "That request is itself merged into another. Use the main request’s number.",
  has_duplicates:
    "Other requests are merged into this one. Merge them into the new main request first.",
  // Hypes (the wallet)
  debt_outstanding:
    "You owe money from a reversed Hype. Clear it from your balance first.",
  early_release_blocked:
    "Releasing Hypes early is turned off for your account. They’ll be available when their hold ends.",
  nothing_held: "There are no Hypes on hold to release.",
  amount_changed:
    "What’s on hold changed since you opened this page. Check the new amounts and try again.",
  no_debt: "You don’t owe anything.",
  block_reason_required: "Write a reason of 3 to 500 characters.",
  no_such_creator: "We couldn’t find that creator.",
  no_such_hype: "We couldn’t find that Hype.",
  nothing_to_pay:
    "Your balance is empty, so there’s nothing to pay with yet. A Hype that clears pays it off first.",
  // Rate card requests
  line_unavailable:
    "That service isn’t available to request right now. Check the creator’s page for what they offer.",
  request_open: "You already have a request waiting for this creator.",
  too_many_requests:
    "You have 5 requests waiting for an answer. Wait for some to be answered, or withdraw one.",
  request_limit_reached:
    "You’ve sent a lot of requests today. Wait until tomorrow before asking this creator again, or someone new.",
  quantity_invalid: "Ask for 1 to 5.",
  brief_invalid:
    "Write a brief of 20 to 2,000 characters, with no phone numbers, emails or links to other apps.",
  reason_invalid:
    "Keep the reason to 2 to 200 characters, with no phone numbers, emails or links to other apps.",
  no_such_request: "We couldn’t find that request.",
  request_closed:
    "This request has already been answered, withdrawn or has run out of time.",
  // Rehire offers
  offer_closed:
    "This offer has already been answered, withdrawn or has run out of time.",
  offer_limit_reached:
    "You’ve sent a lot of offers today. Wait until tomorrow before offering this creator again, or someone new.",
  offer_dates_passed:
    "The delivery date is too close now. Ask the business to send a new offer with a later date.",
  offer_not_allowed:
    "You can’t send this person an offer right now. Check your account standing, or that you haven’t blocked each other.",
  hire_not_rehireable:
    "You can offer a creator more work after a job that finished with the full payment released to them. Pick one of those jobs.",
  offer_terms_invalid:
    "Check the work and usage terms in the offer: a field is empty, too long or not one of the choices.",
  open_offer_exists:
    "You already have an offer waiting for this creator. Withdraw it, or wait for their answer, before sending another.",
  no_such_offer: "We couldn’t find that offer.",
  // UGC campaigns
  wrong_campaign_type:
    "This isn’t the right kind of campaign for that. Open it from your campaigns list.",
  ugc_terms_invalid:
    "Check the brief and usage terms: a field is empty, too long or not one of the choices.",
  ugc_terms_incomplete:
    "Finish the brief and usage terms before you send this campaign for listing.",
  campaign_not_draft:
    "This campaign has been submitted, so its brief and usage terms can’t change any more.",
  usage_terms_not_accepted:
    "Tick the box to accept the usage terms before you apply.",
  samples_required:
    "This campaign asks for links to samples of your work. Add at least one.",
  samples_invalid:
    "Check your sample links: they must start with https:// and come from a site this campaign accepts.",
  // Post drafts (approval before posting)
  draft_not_approved:
    "This campaign asks for an approved draft before you send your final work. Send a draft first, and send the final work once the business has approved it, or the 3 days to answer have passed.",
  drafts_not_required:
    "This campaign doesn’t ask for drafts. You can send your work in when it’s ready.",
  draft_pending:
    "Your last draft is still waiting for the business to answer. If they send it back, you can send another.",
  no_drafts_left:
    "You’ve sent the most drafts a job allows. Send your final work, or talk to the business in chat.",
  draft_invalid:
    "Check your draft: 1 to 5 different links starting with https://, each up to 500 characters, and a caption of up to 1,000 characters.",
  approval_only:
    "This was the last draft a job allows, so it can only be approved. It can’t be sent back.",
  draft_decided:
    "This draft has already been answered, or its time to answer has run out.",
  no_such_draft: "We couldn’t find that draft.",
  drafts_not_available:
    "Drafts aren’t available on pay-per-click campaigns, because a creator there only posts their tracked link.",
  draft_already_approved:
    "Your draft is already approved. Post it, then send your final work.",
} as const;

export type Refusal = keyof typeof REFUSAL_TEXT;

export const REFUSALS = Object.keys(REFUSAL_TEXT) as Refusal[];

export function isRefusal(value: string): value is Refusal {
  return Object.hasOwn(REFUSAL_TEXT, value);
}

export function refusalText(reason: Refusal): string {
  return REFUSAL_TEXT[reason];
}
