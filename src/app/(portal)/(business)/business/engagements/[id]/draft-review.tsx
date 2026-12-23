"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { MAX_CHANGE_REASONS } from "@/lib/drafts";

import {
  approveDraftAction,
  requestDraftChangesAction,
  type DraftAnswerState,
} from "./draft-actions";

/**
 * The business's two ways to answer the draft that is waiting: approve it, so
 * the creator can post, or ask for changes (one thing per line, which the
 * creator reads). The fourth and last draft a job allows can only be approved,
 * and the words say why. The server checks the draft is still waiting and
 * tells the business, in words, when the time ran out first.
 */
export function DraftReview({
  engagementId,
  draftId,
  creatorName,
  canSendBack,
}: {
  engagementId: string;
  draftId: string;
  creatorName: string;
  /** False on the last draft a job allows. */
  canSendBack: boolean;
}) {
  const [changesOpen, setChangesOpen] = useState(false);
  // Kept here so a refused send (say, a reason that is too short) doesn't
  // empty the box: a submitted form resets its uncontrolled fields.
  const [reasons, setReasons] = useState("");
  const [approved, approve, approving] = useActionState<
    DraftAnswerState,
    FormData
  >(approveDraftAction, { status: "idle" });
  const [sentBack, sendBack, sending] = useActionState<
    DraftAnswerState,
    FormData
  >(requestDraftChangesAction, { status: "idle" });

  return (
    <div className="space-y-4 rounded-xl bg-surface-soft p-4">
      {!canSendBack && (
        <p className="text-ink">
          This is the fourth and last draft a job allows, so you can approve it
          but not send it back. If something needs fixing, tell {creatorName} in
          chat before you approve. You still review the final work after they
          post.
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <form action={approve}>
          <input type="hidden" name="engagementId" value={engagementId} />
          <input type="hidden" name="draftId" value={draftId} />
          <Button type="submit" disabled={approving || sending}>
            {approving ? "Approving…" : "Approve draft"}
          </Button>
        </form>
        {canSendBack && (
          <Button
            type="button"
            variant="secondary"
            aria-expanded={changesOpen}
            onClick={() => setChangesOpen(!changesOpen)}
          >
            Ask for changes
          </Button>
        )}
      </div>
      <FormMessage status={approved.status} message={approved.message} />

      {canSendBack && changesOpen && (
        <form action={sendBack} className="max-w-xl space-y-4">
          <input type="hidden" name="engagementId" value={engagementId} />
          <input type="hidden" name="draftId" value={draftId} />
          <TextAreaField
            id={`draft-reasons-${draftId}`}
            name="reasons"
            label="What should change?"
            rows={4}
            value={reasons}
            onChange={(event) => setReasons(event.target.value)}
            required
            hint={`One thing per line, up to ${MAX_CHANGE_REASONS}. ${creatorName} sees every line, then sends a new draft.`}
            error={sentBack.errors?.reasons}
          />
          <FormMessage status={sentBack.status} message={sentBack.message} />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={approving || sending}>
              {sending ? "Sending…" : "Send it back"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setChangesOpen(false)}
            >
              Not yet
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
