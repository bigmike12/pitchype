"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { TextAreaField, TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import {
  DRAFT_CAPTION_MAX,
  DRAFT_CREATOR_TERM,
  MAX_DRAFT_LINKS,
  draftWordsForPieces,
} from "@/lib/drafts";
import { splitRepeated } from "@/lib/form-data";

import { submitDraftAction, type DraftFormState } from "./draft-actions";

/**
 * Sends the business a draft to approve before posting: one to five links to
 * the file (on Drive, Dropbox, OneDrive, iCloud, WeTransfer, YouTube or
 * Vimeo) and an optional caption. Used for the first draft and for each one
 * after the business sends a draft back. The links come back typed when a send
 * is refused, so nothing needs typing again.
 */
export function DraftForm({
  engagementId,
  businessName,
  roundsLeft,
  resend,
  pieces,
}: {
  engagementId: string;
  businessName: string;
  roundsLeft: number;
  /** The business sent the last draft back: this one carries the changes. */
  resend: boolean;
  /** Set for a UGC job that also asks for live posts: how many pieces it asks for. */
  pieces?: number;
}) {
  const [state, formAction, pending] = useActionState<DraftFormState, FormData>(
    submitDraftAction,
    { status: "idle" },
  );
  const typed = splitRepeated(state.values?.draftLink);
  const [added, setAdded] = useState(1);
  const rows = Math.min(MAX_DRAFT_LINKS, Math.max(added, typed.length, 1));

  return (
    <form
      action={formAction}
      className="space-y-5 rounded-card panel p-5 sm:p-6"
    >
      <input type="hidden" name="engagementId" value={engagementId} />
      <div>
        <h2 className="text-display-md">
          {resend ? "Send a new draft" : "Send your draft for approval"}
        </h2>
        <p className="mt-1">
          {DRAFT_CREATOR_TERM}. {businessName} has 3 days to answer. If they
          don’t, it’s approved automatically and you can post.
        </p>
        <p className="mt-1 text-sm text-muted">
          {roundsLeft === 1
            ? "This is your last draft, and the business can only approve it."
            : `You can send up to ${roundsLeft} more drafts.`}
        </p>
        {pieces !== undefined && (
          <p className="mt-1 text-sm text-muted">
            {draftWordsForPieces(pieces)}
          </p>
        )}
      </div>

      <fieldset
        aria-describedby={
          state.errors?.links ? "draft-links-error draft-hint" : "draft-hint"
        }
        className="space-y-4"
      >
        <legend className="font-semibold text-ink">
          {rows === 1 ? "Link to your draft" : "Links to your draft"}
        </legend>
        <p id="draft-hint" className="-mt-2 text-sm text-muted">
          Upload the draft to Google Drive, Dropbox, OneDrive, iCloud,
          WeTransfer, YouTube or Vimeo and paste its link. Set it so anyone with
          the link can view it. Pitchype doesn’t store the video, so keep the
          file there until the business has answered.
        </p>
        {Array.from({ length: rows }, (_, row) => (
          <TextField
            key={row}
            id={`draftLink-${row}`}
            name="draftLink"
            label={rows === 1 ? "Link" : `Link ${row + 1}`}
            inputMode="url"
            autoComplete="off"
            placeholder="https://"
            maxLength={500}
            defaultValue={typed[row] ?? ""}
          />
        ))}
        {rows < MAX_DRAFT_LINKS && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => setAdded(rows + 1)}
          >
            Add another link
          </Button>
        )}
        {state.errors?.links && (
          <p id="draft-links-error" className="text-sm font-medium text-danger">
            {state.errors.links}
          </p>
        )}
      </fieldset>

      <TextAreaField
        id="draft-caption"
        name="caption"
        label="Caption"
        optional
        rows={3}
        maxLength={DRAFT_CAPTION_MAX}
        defaultValue={state.values?.caption ?? ""}
        hint={`The words you plan to post with it. Up to ${DRAFT_CAPTION_MAX.toLocaleString("en-NG")} characters. No contact details.`}
        error={state.errors?.caption}
      />

      <FormMessage status={state.status} message={state.message} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Sending…" : "Send draft for approval"}
      </Button>
    </form>
  );
}
