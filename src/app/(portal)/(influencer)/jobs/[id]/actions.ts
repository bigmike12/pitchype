"use server";

import { refresh } from "next/cache";
import { after } from "next/server";

import { requireRole } from "@/lib/auth";
import { getEngagementDetails } from "@/lib/db/applications";
import { applyDraftDeadline, getHireDrafts } from "@/lib/db/drafts";
import {
  approvedDraftLinkCount,
  draftDeadlineVerdict,
  shouldApplyDraftDeadline,
} from "@/lib/drafts";
import { cancelFundedEngagement, startEngagement } from "@/lib/db/money";
import {
  parseMetricsForm,
  parseOptionalDay,
  type EvidenceFormState,
} from "@/lib/checkpoint-form";
import {
  checkpointEngagementId,
  submitCheckpoint,
  submitKickoff,
} from "@/lib/db/checkpoints";
import { recordClickProof } from "@/lib/db/click-proofs";
import { findOwnProofVideo } from "@/lib/db/proof-files";
import { scanSubmittedLinks } from "@/lib/db/link-scans";
import { submitWork, withdrawFromEngagement } from "@/lib/db/submissions";
import { readHireAgreement } from "@/lib/db/ugc";
import { sendEmailsAfterResponse } from "@/lib/email-after";
import { text, typedValues, type FormState } from "@/lib/form-data";
import { isSubmitLimited, SUBMIT_LIMITED_MESSAGE } from "@/lib/money-limits";
import { openDisputeFromForm, type DisputeState } from "@/lib/open-dispute";
import {
  finalNeedsScreenshot,
  MAX_PROOF_FILES,
  parseOptionalProofLinks,
  parseProofLinks,
  parseProofNote,
} from "@/lib/proof";
import {
  screenshotFiles,
  storeScreenshots,
  TOO_MANY_SCREENSHOTS,
} from "@/lib/proof-upload";
import {
  deleteHireRatingFromForm,
  rateHireFromForm,
  type DeleteHireRatingState,
  type RateHireState,
} from "@/lib/rate-hire";
import { refusalText } from "@/lib/refusals";
import { readHirePostsQuietly } from "@/lib/social-posts";
import {
  checkUgcFinalLinks,
  ugcSubmissionPlan,
  type UgcTerms,
} from "@/lib/ugc";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type JobActionState = FormState<never>;
export type SubmitState = EvidenceFormState;

const AGREEMENT_UNREADABLE =
  "We couldn’t read this job’s usage agreement, so your work can’t be sent in just now. Try again later, and contact us if it keeps happening.";

const VIDEO_WITH_DRAFT =
  "Your pieces are the draft the business approved, so a video can’t go with them. Send the links instead.";

const PLAN_UNREADABLE =
  "We couldn’t check this job’s drafts just now, so we can’t tell which links to ask for. Try again in a moment, and contact us if it keeps happening.";

const SAVE_FAILED =
  "We couldn’t save your pictures just now. Try again in a moment.";

const VIDEO_UNAVAILABLE =
  "Your video isn’t ready. Please choose it again, or send your work without it.";

const VIDEO_NEEDS_SCREENSHOT =
  "This campaign asks for a screenshot, and a video can’t stand in for one. Add a screenshot too.";

/**
 * The video the form carries, if any: the id the browser got back from
 * finishSubmissionVideoAction. It must be this person's own, finished and not
 * yet attached to anything (the database checks again when the work is sent).
 */
async function readSubmissionVideo(
  userId: string,
  form: FormData,
): Promise<{ ok: true; id: string | null } | { ok: false; message: string }> {
  const id = text(form, "videoFileId");
  if (id === "") return { ok: true, id: null };
  if (!UUID.test(id)) return { ok: false, message: VIDEO_UNAVAILABLE };
  const video = await findOwnProofVideo(id, userId);
  if (!video || video.state !== "ready") {
    return { ok: false, message: VIDEO_UNAVAILABLE };
  }
  return { ok: true, id };
}

/**
 * Before final work goes in on a campaign that asks for drafts: a draft the
 * business never answered and whose 3 days have passed counts as approved, but
 * the database only writes that down when something applies the rule, and the
 * gate on submissions reads what is written. A campaign without drafts is
 * left alone. Returns a message only when applying the rule was refused; if
 * the read or the call fails, the work goes on to submitWork and the gate in
 * the database decides (`draft_not_approved`). This is a plain helper, not an
 * exported action: exports from this file are callable from the browser.
 */
async function applyDraftRuleFirst(
  engagementId: string,
): Promise<string | null> {
  const read = await getHireDrafts(engagementId).catch((error: unknown) => {
    console.error("draft rule read failed", errorClass(error));
    return "failed" as const;
  });
  if (!shouldApplyDraftDeadline(read)) return null;
  const applied = await applyDraftDeadline(engagementId).catch(
    (error: unknown) => {
      console.error("draft rule apply failed", errorClass(error));
      return "failed" as const;
    },
  );
  const verdict = draftDeadlineVerdict(applied);
  return verdict.proceed ? null : refusalText(verdict.reason);
}

/** What kind of error, never its message. */
function errorClass(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/**
 * The creator starts work on a paid job. After this they can't cancel on
 * their own (CLAUDE.md §5, §6.2), so the tick box is checked here as well as
 * in the browser. The database checks it's this creator's job and `funded`.
 */
export async function startWorkAction(
  _previous: JobActionState,
  form: FormData,
): Promise<JobActionState> {
  await requireRole("influencer");
  const engagementId = text(form, "engagementId");
  if (!UUID.test(engagementId)) {
    return { status: "error", message: refusalText("no_such_engagement") };
  }
  if (form.get("startConfirmed") !== "on") {
    return {
      status: "error",
      message: "Tick the box to confirm you want to start.",
    };
  }
  const result = await startEngagement(engagementId);
  // Refresh on a refusal too: the job may have changed under the creator.
  refresh();
  if (!result.ok) {
    return { status: "error", message: refusalText(result.reason) };
  }
  sendEmailsAfterResponse();
  return { status: "success", message: "Work has started." };
}

/**
 * The creator withdraws from a paid job. Before starting, the database takes
 * the creator-at-fault refund path of `cancel_funded_engagement`; after
 * starting (working or sent back) it is `withdraw_from_engagement`, which
 * settles the same way: the business gets its money back and the creator
 * isn't paid. Nothing here decides the money; this only picks the function
 * the job's status calls for.
 */
export async function withdrawAction(
  _previous: JobActionState,
  form: FormData,
): Promise<JobActionState> {
  const user = await requireRole("influencer");
  const engagementId = text(form, "engagementId");
  if (!UUID.test(engagementId)) {
    return { status: "error", message: refusalText("no_such_engagement") };
  }
  if (form.get("withdrawConfirmed") !== "on") {
    return {
      status: "error",
      message: "Tick the box to confirm you want to withdraw.",
    };
  }
  const engagement = await getEngagementDetails(engagementId);
  if (!engagement || engagement.creator.id !== user.id) {
    return { status: "error", message: refusalText("no_such_engagement") };
  }
  // The database checks the status again under its locks; this only chooses
  // the path.
  const result =
    engagement.status === "funded"
      ? // The fee-notice flag only applies to business callers; a creator's
        // call takes the withdraw path whatever it is.
        await cancelFundedEngagement(engagementId, true)
      : engagement.status === "in_progress" || engagement.status === "denied"
        ? await withdrawFromEngagement(engagementId)
        : ({ ok: false, reason: "engagement_locked" } as const);
  refresh();
  if (!result.ok) {
    return { status: "error", message: refusalText(result.reason) };
  }
  sendEmailsAfterResponse();
  return { status: "success", message: "You’ve withdrawn from this job." };
}

/**
 * The creator sends in proof of work (the first time or after a denial; the
 * database decides which rounds are open). Order: authenticate, validate,
 * rate limit, then process and save the pictures, then submit. If the
 * database refuses after the pictures were saved they are left for the daily
 * orphan sweep.
 */
export async function submitWorkAction(
  _previous: SubmitState,
  form: FormData,
): Promise<SubmitState> {
  const user = await requireRole("influencer");
  const engagementId = text(form, "engagementId");
  if (!UUID.test(engagementId)) {
    return { status: "error", message: refusalText("no_such_engagement") };
  }

  // A UGC hire has a usage agreement and delivers links, not proof. This is
  // decided here from the database, never from the form. An agreement that is
  // there but can't be read stops the submission: it must not fall back to the
  // influencer rules, which skip the link checks.
  const agreement = await readHireAgreement(engagementId);
  if (agreement.kind === "malformed") {
    return { status: "error", message: AGREEMENT_UNREADABLE };
  }
  const video = await readSubmissionVideo(user.id, form);
  if (!video.ok) return { status: "error", message: video.message };
  if (agreement.kind === "ok") {
    return submitUgcWork(
      user.id,
      engagementId,
      form,
      agreement.agreement.terms,
      video.id,
    );
  }

  const files = screenshotFiles(form);
  if (files.length > MAX_PROOF_FILES) {
    return { status: "error", errors: { screenshots: TOO_MANY_SCREENSHOTS } };
  }
  // The database counts a video as a file, so a campaign that asks for a
  // screenshot or analytics must get a real screenshot with it.
  if (video.id !== null && files.length === 0) {
    const hire = await getEngagementDetails(engagementId);
    if (hire && finalNeedsScreenshot(hire.campaign.finalRequirements)) {
      return {
        status: "error",
        errors: { screenshots: VIDEO_NEEDS_SCREENSHOT },
      };
    }
  }
  const proofCount = files.length + (video.id === null ? 0 : 1);
  // A campaign's final requirements can ask for a report and analytics. They
  // are only sent when typed, so a campaign without any is submitted exactly
  // as before.
  const reportRaw = text(form, "report").trim();
  const metrics = parseMetricsForm(form);
  const capturedOn = parseOptionalDay(text(form, "capturedOn"));
  const hasFinalFields =
    reportRaw !== "" ||
    (metrics.ok && metrics.metrics !== null) ||
    (capturedOn.ok && capturedOn.day !== null);
  // Without the extra fields this is the plain rule: a link or a screenshot.
  const links = hasFinalFields
    ? parseOptionalFinalLinks(text(form, "links"), proofCount)
    : parseProofLinks(text(form, "links"), proofCount);
  const note = parseProofNote(text(form, "note"));
  if (!links.ok || !note.ok || !metrics.ok || !capturedOn.ok) {
    return {
      status: "error",
      errors: {
        links: links.ok ? undefined : links.message,
        note: note.ok ? undefined : note.message,
        metrics: metrics.ok ? undefined : metrics.message,
        capturedOn: capturedOn.ok ? undefined : "Choose a valid day.",
      },
    };
  }
  if (await isSubmitLimited(user.id)) {
    return { status: "error", message: SUBMIT_LIMITED_MESSAGE };
  }
  const draftProblem = await applyDraftRuleFirst(engagementId);
  if (draftProblem) return { status: "error", message: draftProblem };

  let fileIds: string[] = [];
  if (files.length > 0) {
    try {
      const stored = await storeScreenshots(user.id, files);
      if (!stored.ok) {
        return { status: "error", errors: { screenshots: stored.message } };
      }
      fileIds = stored.fileIds;
    } catch (error) {
      console.error("proof upload failed", error);
      return { status: "error", message: SAVE_FAILED };
    }
  }

  const result = await submitWork(
    engagementId,
    note.note,
    links.links,
    video.id === null ? fileIds : [...fileIds, video.id],
    hasFinalFields
      ? {
          metrics: metrics.metrics,
          capturedOn: capturedOn.day,
          report: reportRaw === "" ? null : reportRaw,
        }
      : undefined,
  );
  // Refresh on a refusal too: the job may have changed under the creator.
  refresh();
  if (!result.ok) {
    return { status: "error", message: refusalText(result.reason) };
  }
  sendEmailsAfterResponse();
  // The database has just checked the job is this creator's.
  after(() => readHirePostsQuietly(() => engagementId, new Date()));
  return { status: "success", message: "Your work has been sent in." };
}

/**
 * A UGC creator delivers one link per piece of content and a note, no files.
 * When the campaign also asks them to post, the final submission carries the
 * link to each live post too (`ugcSubmissionPlan()` says which links this job
 * asks for; the live links are stored after the pieces). Order: work out the
 * plan, validate the links (count, hosts, no repeats), the note, rate limit,
 * scan every link, then submit. A flagged link is refused without repeating
 * it; a link the scanners couldn't answer for goes through and the business
 * sees "not scanned". The count rule lives here, not in submit_work() (spec
 * §7). Typed links are sent back with any error so they needn't be typed again.
 */
async function submitUgcWork(
  userId: string,
  engagementId: string,
  form: FormData,
  terms: Pick<UgcTerms, "deliverables_per_creator" | "post_on">,
  videoId: string | null,
): Promise<SubmitState> {
  const values = typedValues(form);
  const typedList = (name: string) =>
    form.getAll(name).filter((v): v is string => typeof v === "string");

  // Whether drafts are on decides the plan, but only when the campaign asks
  // for live posts. If that can't be read there, refuse: guessing "off" would
  // drop the live-post duty. With no live posting nothing here depends on it
  // (and the existing rule for an unreadable draft read stands).
  let draftsRequired = false;
  let approvedCount: number | null = null;
  if (terms.post_on.length > 0) {
    const read = await getHireDrafts(engagementId).catch((error: unknown) => {
      console.error("draft plan read failed", errorClass(error));
      return null;
    });
    if (!read || !read.ok) {
      return { status: "error", message: PLAN_UNREADABLE, values };
    }
    draftsRequired = read.required;
    approvedCount = approvedDraftLinkCount(read.drafts);
  }
  const plan = ugcSubmissionPlan(terms, draftsRequired, approvedCount);
  // An approved draft that stands is the whole delivery, so a video can't go
  // with it: the creator form hides the upload for this plan too.
  if (plan.fileLinks === "from_draft" && videoId !== null) {
    return { status: "error", message: VIDEO_WITH_DRAFT, values };
  }
  // A video uploaded here counts as one of the pieces, so one link fewer.
  const pieceLinks =
    videoId === null
      ? terms.deliverables_per_creator
      : Math.max(terms.deliverables_per_creator - 1, 0);

  const links = checkUgcFinalLinks({
    plan,
    fileRaw: typedList("deliverableLink"),
    liveRaw: typedList("liveLink"),
    deliverables: pieceLinks,
    postOn: terms.post_on,
  });
  const note = parseProofNote(text(form, "note"));
  if (!links.ok || !note.ok) {
    return {
      status: "error",
      errors: {
        links: links.ok ? undefined : links.errors.links,
        liveLinks: links.ok ? undefined : links.errors.liveLinks,
        note: note.ok ? undefined : note.message,
      },
      values,
    };
  }
  if (await isSubmitLimited(userId)) {
    return { status: "error", message: SUBMIT_LIMITED_MESSAGE, values };
  }
  const draftProblem = await applyDraftRuleFirst(engagementId);
  if (draftProblem) return { status: "error", message: draftProblem, values };

  // Pieces first, then live posts: the order they are stored and read in.
  const all = [...links.files, ...links.live];
  const scanned = await scanSubmittedLinks(all);
  if (scanned.unsafe.length > 0) {
    const flagged = (list: string[]) =>
      list
        .map((url, index) => (scanned.unsafe.includes(url) ? index + 1 : 0))
        .filter((n) => n > 0);
    const message = (which: number[]) =>
      `Our link check flagged ${
        which.length === 1 ? `link ${which[0]}` : `links ${which.join(", ")}`
      }, so we can’t take ${which.length === 1 ? "it" : "them"}. Check the file and send a clean copy.`;
    const pieces = flagged(links.files);
    const posts = flagged(links.live);
    return {
      status: "error",
      errors: {
        links: pieces.length > 0 ? message(pieces) : undefined,
        liveLinks: posts.length > 0 ? message(posts) : undefined,
      },
      values,
    };
  }

  const result = await submitWork(
    engagementId,
    note.note,
    all,
    videoId === null ? [] : [videoId],
  );
  // Refresh on a refusal too: the job may have changed under the creator.
  refresh();
  if (!result.ok) {
    return { status: "error", message: refusalText(result.reason), values };
  }
  sendEmailsAfterResponse();
  return { status: "success", message: "Your work has been sent in." };
}

/**
 * Links for a final submission: with no links and no screenshots the plain
 * "add a link or a screenshot" message stands only when the campaign asks for
 * nothing else, which the database decides, so an empty list is allowed here
 * when a report or figures come with it.
 */
function parseOptionalFinalLinks(raw: string, fileCount: number) {
  return raw.trim() === "" && fileCount === 0
    ? ({ ok: true, links: [] as string[] } as const)
    : parseProofLinks(raw, fileCount);
}

/**
 * A per-click creator records where they posted their link: links and
 * screenshots for the record, no review. Same order as submitWorkAction:
 * authenticate, validate, rate limit, save the pictures, then record.
 */
export async function recordClickProofAction(
  _previous: SubmitState,
  form: FormData,
): Promise<SubmitState> {
  const user = await requireRole("influencer");
  const engagementId = text(form, "engagementId");
  if (!UUID.test(engagementId)) {
    return { status: "error", message: refusalText("no_such_engagement") };
  }

  const files = screenshotFiles(form);
  if (files.length > MAX_PROOF_FILES) {
    return { status: "error", errors: { screenshots: TOO_MANY_SCREENSHOTS } };
  }
  const links = parseProofLinks(text(form, "links"), files.length);
  const note = parseProofNote(text(form, "note"));
  if (!links.ok || !note.ok) {
    return {
      status: "error",
      errors: {
        links: links.ok ? undefined : links.message,
        note: note.ok ? undefined : note.message,
      },
    };
  }
  if (await isSubmitLimited(user.id)) {
    return { status: "error", message: SUBMIT_LIMITED_MESSAGE };
  }

  let fileIds: string[] = [];
  if (files.length > 0) {
    try {
      const stored = await storeScreenshots(user.id, files);
      if (!stored.ok) {
        return { status: "error", errors: { screenshots: stored.message } };
      }
      fileIds = stored.fileIds;
    } catch (error) {
      console.error("proof upload failed", error);
      return { status: "error", message: SAVE_FAILED };
    }
  }

  const result = await recordClickProof(
    engagementId,
    note.note,
    links.links,
    fileIds,
  );
  refresh();
  if (!result.ok) {
    return { status: "error", message: refusalText(result.reason) };
  }
  return { status: "success", message: "Saved. The business can see it." };
}

/** The creator opens a dispute on work the business sent back. */
export async function openDisputeAction(
  _previous: DisputeState,
  form: FormData,
): Promise<DisputeState> {
  const user = await requireRole("influencer");
  const state = await openDisputeFromForm(user.id, form);
  if (state.status === "success") sendEmailsAfterResponse();
  return state;
}

/**
 * The creator rates the business on a finished job, or changes their rating
 * while it is still hidden. The database checks it's this creator's job and
 * that rating is open.
 */
export async function rateHireAction(
  _previous: RateHireState,
  form: FormData,
): Promise<RateHireState> {
  await requireRole("influencer");
  return rateHireFromForm(form);
}

/** The creator removes their rating while it is still hidden. */
export async function deleteHireRatingAction(
  _previous: DeleteHireRatingState,
  form: FormData,
): Promise<DeleteHireRatingState> {
  await requireRole("influencer");
  return deleteHireRatingFromForm(form);
}

/** What a kickoff or checkpoint action returns: errors per field, or a message. */
const EVIDENCE_SAVED =
  "Saved. The business can see it, and it’s in your job’s trail.";

/**
 * The creator confirms the kickoff. Order: authenticate, validate, rate
 * limit, save the pictures, then record. Nothing here touches the job's
 * status or money; the database checks it's this creator's running job.
 */
export async function submitKickoffAction(
  _previous: EvidenceFormState,
  form: FormData,
): Promise<EvidenceFormState> {
  const user = await requireRole("influencer");
  const engagementId = text(form, "engagementId");
  if (!UUID.test(engagementId)) {
    return { status: "error", message: refusalText("no_such_engagement") };
  }
  if (
    form.get("confirmedBrief") !== "on" ||
    form.get("confirmedStarted") !== "on"
  ) {
    return {
      status: "error",
      errors: { confirm: refusalText("kickoff_confirmations_required") },
    };
  }
  const files = screenshotFiles(form);
  if (files.length > 3) {
    return {
      status: "error",
      errors: { screenshots: "Add up to 3 screenshots." },
    };
  }
  const note = parseProofNote(text(form, "note"));
  if (!note.ok || (note.note !== null && note.note.length > 500)) {
    return {
      status: "error",
      errors: { note: "Keep the note to 500 characters or fewer." },
    };
  }
  if (await isSubmitLimited(user.id)) {
    return { status: "error", message: SUBMIT_LIMITED_MESSAGE };
  }
  const stored = await saveEvidenceFiles(user.id, files);
  if (!stored.ok) return stored.state;

  const result = await submitKickoff(engagementId, {
    confirmedBrief: true,
    confirmedStarted: true,
    note: note.note,
    fileIds: stored.fileIds,
  });
  refresh();
  if (!result.ok) {
    return evidenceRefusal(result.reason);
  }
  sendEmailsAfterResponse();
  return { status: "success", message: EVIDENCE_SAVED };
}

/** The creator sends evidence for one progress checkpoint. Same order as the kickoff. */
export async function submitCheckpointAction(
  _previous: EvidenceFormState,
  form: FormData,
): Promise<EvidenceFormState> {
  const user = await requireRole("influencer");
  const hireCheckpointId = text(form, "hireCheckpointId");
  if (!UUID.test(hireCheckpointId)) {
    return { status: "error", message: refusalText("checkpoint_not_yours") };
  }
  const files = screenshotFiles(form);
  if (files.length > MAX_PROOF_FILES) {
    return { status: "error", errors: { screenshots: TOO_MANY_SCREENSHOTS } };
  }
  const links = parseOptionalProofLinks(text(form, "links"));
  const note = parseProofNote(text(form, "note"));
  const metrics = parseMetricsForm(form);
  const capturedOn = parseOptionalDay(text(form, "capturedOn"));
  const periodFrom = parseOptionalDay(text(form, "periodFrom"));
  const periodTo = parseOptionalDay(text(form, "periodTo"));
  if (
    !links.ok ||
    !note.ok ||
    !metrics.ok ||
    !capturedOn.ok ||
    !periodFrom.ok ||
    !periodTo.ok
  ) {
    const invalidDay = "Choose a valid day.";
    return {
      status: "error",
      errors: {
        links: links.ok ? undefined : links.message,
        note: note.ok ? undefined : note.message,
        metrics: metrics.ok ? undefined : metrics.message,
        capturedOn: capturedOn.ok ? undefined : invalidDay,
        periodFrom: periodFrom.ok ? undefined : invalidDay,
        periodTo: periodTo.ok ? undefined : invalidDay,
      },
    };
  }
  if (await isSubmitLimited(user.id)) {
    return { status: "error", message: SUBMIT_LIMITED_MESSAGE };
  }
  const stored = await saveEvidenceFiles(user.id, files);
  if (!stored.ok) return stored.state;

  const result = await submitCheckpoint(hireCheckpointId, {
    note: note.note,
    links: links.links,
    metrics: metrics.metrics,
    capturedOn: capturedOn.day,
    periodFrom: periodFrom.day,
    periodTo: periodTo.day,
    fileIds: stored.fileIds,
  });
  refresh();
  if (!result.ok) {
    return evidenceRefusal(result.reason);
  }
  sendEmailsAfterResponse();
  after(() =>
    readHirePostsQuietly(
      () => checkpointEngagementId(hireCheckpointId),
      new Date(),
    ),
  );
  return { status: "success", message: EVIDENCE_SAVED };
}

/** Saves the screenshots; a failure is worded for the form, and nothing else runs. */
async function saveEvidenceFiles(
  userId: string,
  files: File[],
): Promise<
  { ok: true; fileIds: string[] } | { ok: false; state: EvidenceFormState }
> {
  if (files.length === 0) return { ok: true, fileIds: [] };
  try {
    const stored = await storeScreenshots(userId, files);
    if (!stored.ok) {
      return {
        ok: false,
        state: { status: "error", errors: { screenshots: stored.message } },
      };
    }
    return { ok: true, fileIds: stored.fileIds };
  } catch (error) {
    console.error("proof upload failed", error);
    return { ok: false, state: { status: "error", message: SAVE_FAILED } };
  }
}

function evidenceRefusal(
  reason: Parameters<typeof refusalText>[0],
): EvidenceFormState {
  return reason === "kickoff_confirmations_required"
    ? { status: "error", errors: { confirm: refusalText(reason) } }
    : { status: "error", message: refusalText(reason) };
}
