"use client";

import { startTransition, useActionState, useState } from "react";

import { DeliverableList } from "@/components/campaigns/campaign-facts";
import {
  formDataWithShrunkScreenshots,
  ProofFields,
} from "@/components/engagement/proof-fields";
import { VideoUpload } from "@/components/media/video-upload";
import { Button } from "@/components/ui/button";
import { TextAreaField, TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import type { Deliverable } from "@/lib/campaign";
import { Callout } from "@/components/ui/callout";
import { MetricsFields } from "@/components/checkpoints/metrics-fields";
import {
  FINAL_REQUIREMENT_LABELS,
  REPORT_MAX,
  REPORT_MIN,
  type FinalRequirement,
} from "@/lib/checkpoints";
import type { Platform } from "@/lib/creator-profile";
import { MAX_PROOF_NOTE_LENGTH, finalNeedsScreenshot } from "@/lib/proof";
import {
  platformWords,
  ugcContentLine,
  type UgcSubmissionPlan,
  type UgcTerms,
} from "@/lib/ugc";
import { CalendarClock } from "lucide-react";

import { submitWorkAction, type SubmitState } from "./actions";
import {
  finishSubmissionVideoAction,
  startSubmissionVideoAction,
} from "./video-actions";

const NO_VIDEO = { busy: false, ready: false };

/**
 * Sends in proof of work: links and screenshots that show the deliverables,
 * and a note. Used for the first submission and for every resubmission after
 * a denial (the database allows up to three more).
 */
export function SubmitForm({
  engagementId,
  deliverables,
  deliverBy,
  resubmit,
  roundsLeft,
  finalRequirements = [],
  platforms = [],
  outstanding = [],
}: {
  engagementId: string;
  deliverables: Deliverable[];
  deliverBy: string;
  resubmit: boolean;
  roundsLeft: number;
  /** What the campaign says the final submission must contain; empty means a link or a screenshot. */
  finalRequirements?: FinalRequirement[];
  /** The platforms the job posts on, for the analytics fields. */
  platforms?: Platform[];
  /** Kickoff and checkpoints whose time has passed with no evidence: they come first. */
  outstanding?: string[];
}) {
  const [state, formAction, pending] = useActionState<SubmitState, FormData>(
    submitWorkAction,
    { status: "idle" },
  );
  const [preparing, setPreparing] = useState(false);
  const [video, setVideo] = useState(NO_VIDEO);
  // Pictures too big to send in one request: caught here, before any upload.
  const [pictureError, setPictureError] = useState<string>();

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setPictureError(undefined);
    setPreparing(true);
    const prepared = await formDataWithShrunkScreenshots(form);
    setPreparing(false);
    if (!prepared.ok) {
      setPictureError(prepared.message);
      return;
    }
    startTransition(() => formAction(prepared.data));
  }

  return (
    <form
      action={formAction}
      onSubmit={send}
      className="space-y-5 rounded-card panel p-5 sm:p-6"
    >
      <input type="hidden" name="engagementId" value={engagementId} />
      <div>
        <h2 className="text-display-md">
          {resubmit ? "Send it again" : "Send in your work"}
        </h2>
        <p className="mt-1">
          {resubmit
            ? `Fix what the business asked for, then send it in again. ${roundsLeft} ${roundsLeft === 1 ? "resubmission" : "resubmissions"} left.`
            : "Show the business what you made. They have 7 days to review it; after that the money is released to you."}
        </p>
      </div>

      {outstanding.length > 0 && (
        <Callout
          tone="attention"
          icon={CalendarClock}
          title="Send these first, then your final work"
        >
          {outstanding.join(", ")} still need evidence. Late is fine, and no
          money is held back because of it.
        </Callout>
      )}
      {finalRequirements.length > 0 && (
        <div>
          <h3 className="mb-2 font-semibold text-ink">
            The final submission needs
          </h3>
          <ul className="list-disc space-y-1 pl-5 text-body">
            {finalRequirements.map((r) => (
              <li key={r}>{FINAL_REQUIREMENT_LABELS[r]}</li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h3 className="mb-2 font-semibold text-ink">What the job asked for</h3>
        <DeliverableList
          deliverables={deliverables}
          postFrom={null}
          deliverBy={deliverBy}
        />
      </div>

      <ProofFields
        idPrefix="submit"
        linksOptional={
          finalRequirements.length > 0 &&
          !finalRequirements.includes("content_links")
        }
        screenshotsRequired={finalNeedsScreenshot(finalRequirements)}
        onScreenshotsChange={() => setPictureError(undefined)}
        errors={{
          ...state.errors,
          screenshots: pictureError ?? state.errors?.screenshots,
        }}
      />
      <VideoUpload
        id="submit-video"
        name="videoFileId"
        label="Video (optional)"
        hint="One MP4 or MOV, up to 20 MB. For a longer video, add a link above. We keep it for 90 days after the job ends."
        start={startSubmissionVideoAction}
        finish={finishSubmissionVideoAction}
        onStateChange={setVideo}
      />
      {finalRequirements.includes("analytics") && (
        <MetricsFields
          idPrefix="submit"
          platforms={platforms}
          capturedOnRequired
          errors={state.errors}
        />
      )}
      {finalRequirements.includes("final_report") && (
        <TextAreaField
          id="submit-report"
          name="report"
          label="Final report"
          rows={5}
          maxLength={REPORT_MAX}
          hint={`How it went, in ${REPORT_MIN} to ${REPORT_MAX.toLocaleString("en-NG")} characters. No contact details.`}
          error={state.errors?.report}
        />
      )}
      <TextAreaField
        id="submit-note"
        name="note"
        label="Note"
        optional
        rows={3}
        maxLength={MAX_PROOF_NOTE_LENGTH}
        hint={`Anything the business should know. Up to ${MAX_PROOF_NOTE_LENGTH.toLocaleString("en-NG")} characters.`}
        error={state.errors?.note}
      />

      <FormMessage status={state.status} message={state.message} />
      <Button
        type="submit"
        size="lg"
        disabled={pending || preparing || video.busy || outstanding.length > 0}
      >
        {preparing
          ? "Preparing…"
          : video.busy
            ? "Uploading video…"
            : pending
              ? "Sending…"
              : resubmit
                ? "Send it again"
                : "Send in your work"}
      </Button>
    </form>
  );
}

/** One typed value of a repeated field, from the joined values an error sends back. */
const rowValue = (joined: string | undefined, row: number) =>
  (joined ?? "").split("\n")[row] ?? "";

/**
 * Delivers a UGC job: one link for each piece of content, and a note. No
 * screenshots or files: the creator uploads each piece to a file or video site
 * and pastes the link. Used for the first delivery and for every resubmission
 * after the business sends it back (the database allows up to three more).
 */
export function UgcSubmitForm({
  engagementId,
  terms,
  plan,
  resubmit,
  roundsLeft,
}: {
  engagementId: string;
  terms: Pick<
    UgcTerms,
    | "content_format"
    | "deliverables_per_creator"
    | "max_video_seconds"
    | "post_on"
  >;
  /** Which links this job's final submission carries (ugcSubmissionPlan()). */
  plan: UgcSubmissionPlan;
  resubmit: boolean;
  roundsLeft: number;
}) {
  const [state, formAction, pending] = useActionState<SubmitState, FormData>(
    submitWorkAction,
    { status: "idle" },
  );
  const [video, setVideo] = useState(NO_VIDEO);
  const count = terms.deliverables_per_creator;
  // An uploaded video counts as one of the pieces, so one link fewer.
  const linkCount = video.ready ? Math.max(count - 1, 0) : count;
  const rows = Array.from({ length: linkCount }, (_, i) => i);
  const liveRows = Array.from(
    { length: Math.max(terms.post_on.length, 1) },
    (_, i) => i,
  );
  const platforms = platformWords(terms.post_on);
  const values = state.values ?? {};
  const asksForPieces = plan.fileLinks === "required";
  const asksForPosts = plan.liveLinks === "required";

  return (
    <form
      action={formAction}
      className="space-y-5 rounded-card panel p-5 sm:p-6"
    >
      <input type="hidden" name="engagementId" value={engagementId} />
      <div>
        <h2 className="text-display-md">
          {resubmit ? "Send it again" : "Send in your work"}
        </h2>
        <p className="mt-1">
          {resubmit
            ? `Fix what the business asked for, then send ${asksForPieces ? "your links" : "your post links"} again. ${roundsLeft} ${roundsLeft === 1 ? "resubmission" : "resubmissions"} left.`
            : asksForPieces && asksForPosts
              ? `Add a link for each piece, and the link to your live post on ${platforms}. The business has 7 days to review it; after that the money is released to you.`
              : asksForPosts
                ? `Your pieces are the draft the business approved. Add the link to your live post on ${platforms}. The business has 7 days to review it; after that the money is released to you.`
                : "Add a link for each piece. The business has 7 days to review it; after that the money is released to you."}
        </p>
        <p className="mt-1 text-sm text-muted">
          The job asks for {ugcContentLine(terms)}.
        </p>
      </div>

      {asksForPieces && linkCount > 0 && (
        <fieldset
          aria-describedby={
            state.errors?.links
              ? "deliver-links-error deliver-hint"
              : "deliver-hint"
          }
          className="space-y-4"
        >
          <legend className="font-semibold text-ink">
            {linkCount === 1 ? "Your link" : `Your ${linkCount} links`}
          </legend>
          <p id="deliver-hint" className="-mt-2 text-sm text-muted">
            Upload each piece to Google Drive, Dropbox, OneDrive, iCloud,
            WeTransfer, YouTube or Vimeo and paste its link. Set it so anyone
            with the link can view it, and keep each file there until the
            business has reviewed it. A piece that is a video up to 20 MB can be
            uploaded below instead.
          </p>
          {rows.map((row) => (
            <TextField
              key={row}
              id={`deliverableLink-${row}`}
              name="deliverableLink"
              label={linkCount === 1 ? "Link" : `Piece ${row + 1}`}
              inputMode="url"
              autoComplete="off"
              placeholder="https://"
              maxLength={500}
              defaultValue={rowValue(values.deliverableLink, row)}
            />
          ))}
          {state.errors?.links && (
            <p
              id="deliver-links-error"
              className="text-sm font-medium text-danger"
            >
              {state.errors.links}
            </p>
          )}
        </fieldset>
      )}
      {plan.fileLinks === "required" && (
        <VideoUpload
          id="deliver-video"
          name="videoFileId"
          label="Upload a video (optional)"
          hint="One MP4 or MOV, up to 20 MB, counts as one piece. We keep it for 90 days after the job ends."
          start={startSubmissionVideoAction}
          finish={finishSubmissionVideoAction}
          onStateChange={setVideo}
        />
      )}
      {plan.fileLinks === "from_draft" && (
        <p className="rounded-xl bg-surface-soft p-3 text-body">
          Your pieces are the draft the business approved, so you don’t send
          them again.
        </p>
      )}
      {asksForPosts && (
        <fieldset
          aria-describedby={
            state.errors?.liveLinks ? "live-links-error live-hint" : "live-hint"
          }
          className="space-y-4"
        >
          <legend className="font-semibold text-ink">Your live post</legend>
          <p id="live-hint" className="-mt-2 text-sm text-muted">
            Post the content on {platforms}, then paste the public link to the
            post. Add at least one; leave any extra box empty.
          </p>
          {liveRows.map((row) => (
            <TextField
              key={row}
              id={`liveLink-${row}`}
              name="liveLink"
              label={
                liveRows.length === 1 ? "Post link" : `Post link ${row + 1}`
              }
              inputMode="url"
              autoComplete="off"
              placeholder="https://"
              maxLength={500}
              defaultValue={rowValue(values.liveLink, row)}
            />
          ))}
          {state.errors?.liveLinks && (
            <p
              id="live-links-error"
              className="text-sm font-medium text-danger"
            >
              {state.errors.liveLinks}
            </p>
          )}
        </fieldset>
      )}

      <TextAreaField
        id="submit-note"
        name="note"
        label="Note"
        optional
        rows={3}
        maxLength={MAX_PROOF_NOTE_LENGTH}
        defaultValue={values.note ?? ""}
        hint={`Anything the business should know. Up to ${MAX_PROOF_NOTE_LENGTH.toLocaleString("en-NG")} characters.`}
        error={state.errors?.note}
      />

      <FormMessage status={state.status} message={state.message} />
      <Button type="submit" size="lg" disabled={pending || video.busy}>
        {video.busy
          ? "Uploading video…"
          : pending
            ? "Sending…"
            : resubmit
              ? "Send it again"
              : "Send in your work"}
      </Button>
    </form>
  );
}
