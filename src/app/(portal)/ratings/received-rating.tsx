"use client";

import { Flag } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";

import { Stars } from "@/components/ratings/stars";
import { Button } from "@/components/ui/button";
import { ChoiceGroup } from "@/components/ui/choice-group";
import { TextAreaField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { formatDateTime } from "@/lib/creator-profile";
import type { ReceivedRating } from "@/lib/db/ratings";
import {
  RATING_COMMENT_MAX,
  RATING_REPORT_REASONS,
  ratedMonthText,
  ratingFormNotice,
  replyEditableUntil,
  type RatingFormNotice,
} from "@/lib/ratings";

import {
  replyToRatingAction,
  reportRatingAction,
  type ReplyState,
  type ReportRatingState,
} from "./actions";

/**
 * One revealed rating the signed-in person received: the stars, the comment,
 * who and when, a link to the hire, their reply (one, changeable for 7 days
 * from the first) and a way to report it. A rating Pitchype removed shows
 * only that it was removed.
 */
export function ReceivedRatingItem({
  rating,
  hireHref,
  hireWord,
}: {
  rating: ReceivedRating;
  hireHref: string;
  /** What the person calls the work: "hire" for a business, "job" for a creator. */
  hireWord: "hire" | "job";
}) {
  const rater = rating.raterName ?? "A Pitchype member";
  return (
    <li className="space-y-3 px-4 py-4 sm:px-5">
      {rating.hidden ? (
        <div>
          <p className="font-semibold text-ink">Removed by Pitchype</p>
          <p className="mt-0.5 text-sm text-muted">
            It doesn’t count towards your rating, and nobody else sees it.
          </p>
        </div>
      ) : (
        <div className="space-y-1.5">
          <Stars value={rating.stars} />
          {rating.comment && (
            <p className="whitespace-pre-line break-words text-ink">
              {rating.comment}
            </p>
          )}
        </div>
      )}
      <p className="text-sm text-muted">
        {rater} · {ratedMonthText(rating.ratedMonth)} ·{" "}
        <Link href={hireHref} className="link">
          View the {hireWord}
        </Link>
      </p>
      {!rating.hidden && (
        <>
          <ReplyArea rating={rating} />
          <ReportArea ratingId={rating.ratingId} />
        </>
      )}
    </li>
  );
}

function ReplyArea({ rating }: { rating: ReceivedRating }) {
  const [editing, setEditing] = useState(false);
  // Kept here rather than in the form: a saved reply closes the form, and
  // the page refreshes after every answer.
  const [notice, setNotice] = useState<RatingFormNotice>();
  const until = rating.repliedAt
    ? formatDateTime(replyEditableUntil(rating.repliedAt).toISOString())
    : null;

  return (
    <div className="space-y-3">
      <FormMessage
        status={notice?.status ?? "idle"}
        message={notice?.message}
      />
      {editing ? (
        <ReplyForm
          ratingId={rating.ratingId}
          initial={rating.reply ?? ""}
          onAnswer={(answer) => {
            if (answer.status === "success") setEditing(false);
            setNotice(ratingFormNotice(answer));
          }}
          onCancel={() => setEditing(false)}
        />
      ) : rating.reply ? (
        <div className="rounded-card bg-surface-soft p-3 text-sm">
          <p className="font-semibold text-ink">Your reply</p>
          <p className="mt-1 whitespace-pre-line break-words text-body">
            {rating.reply}
          </p>
          {rating.replyEditable && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              {until && (
                <p className="text-muted">
                  You can change this until {until} (Lagos time).
                </p>
              )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setNotice(undefined);
                  setEditing(true);
                }}
              >
                Change reply
              </Button>
            </div>
          )}
        </div>
      ) : (
        rating.replyEditable && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              setNotice(undefined);
              setEditing(true);
            }}
          >
            Reply
          </Button>
        )
      )}
    </div>
  );
}

function ReplyForm({
  ratingId,
  initial,
  onAnswer,
  onCancel,
}: {
  ratingId: string;
  initial: string;
  onAnswer: (answer: ReplyState) => void;
  onCancel: () => void;
}) {
  const [state, formAction, pending] = useActionState<ReplyState, FormData>(
    async (previous, form) => {
      const next = await replyToRatingAction(previous, form);
      onAnswer(next);
      return next;
    },
    { status: "idle" },
  );
  const [reply, setReply] = useState(initial);
  const id = `reply-${ratingId}`;

  return (
    <form action={formAction} className="max-w-xl space-y-4">
      <input type="hidden" name="ratingId" value={ratingId} />
      <TextAreaField
        id={id}
        name="reply"
        label="Your reply"
        rows={3}
        required
        maxLength={RATING_COMMENT_MAX}
        value={reply}
        onChange={(event) => setReply(event.target.value)}
        labelAside={
          <span className="text-muted tabular-nums">
            {reply.length}/{RATING_COMMENT_MAX}
          </span>
        }
        hint={
          initial
            ? "Shown under the rating to everyone who can see it."
            : "Shown under the rating to everyone who can see it. You can change it for 7 days after you send it."
        }
        error={state.errors?.reply}
      />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : initial ? "Save reply" : "Send reply"}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * "Report this rating", in a disclosure so it's there for the few who need
 * it. <details> opens without JavaScript.
 */
function ReportArea({ ratingId }: { ratingId: string }) {
  const [state, formAction, pending] = useActionState<
    ReportRatingState,
    FormData
  >(reportRatingAction, { status: "idle" });
  const values = state.values ?? {};
  const errors = state.errors ?? {};

  return (
    <details className="group rounded-card bg-surface-soft">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-card px-3 text-sm font-medium text-ink lg:min-h-9 [&::-webkit-details-marker]:hidden">
        <Flag className="size-4" aria-hidden="true" />
        Report this rating
      </summary>
      <div className="px-3 pb-4">
        {state.status === "success" ? (
          <FormMessage status="success" message={state.message} />
        ) : (
          <form action={formAction} className="space-y-4 pt-2">
            <input type="hidden" name="ratingId" value={ratingId} />
            <ChoiceGroup
              legend="What’s wrong with it?"
              name="reason"
              options={RATING_REPORT_REASONS}
              defaultValue={values.reason}
              required
              error={errors.reason}
            />
            <TextAreaField
              id={`report-note-${ratingId}`}
              name="note"
              label="Anything else we should know?"
              optional
              rows={3}
              maxLength={RATING_COMMENT_MAX}
              defaultValue={values.note}
              error={errors.note}
            />
            <FormMessage status={state.status} message={state.message} />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              disabled={pending}
            >
              {pending ? "Sending…" : "Send report"}
            </Button>
          </form>
        )}
      </div>
    </details>
  );
}
