"use client";

import { Star } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";

import { Stars } from "@/components/ratings/stars";
import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SectionCard } from "@/components/ui/section-card";
import {
  RATING_COMMENT_MAX,
  ratingFormNotice,
  type RatingFormNotice,
} from "@/lib/ratings";
import { cn } from "@/lib/utils";

import type { PartyHireRatings } from "@/lib/db/ratings";
import type { DeleteHireRatingState, RateHireState } from "@/lib/rate-hire";

type RateAction = (
  previous: RateHireState,
  form: FormData,
) => Promise<RateHireState>;
type DeleteAction = (
  previous: DeleteHireRatingState,
  form: FormData,
) => Promise<DeleteHireRatingState>;

/**
 * Rating the other side of a finished hire, the same for both sides: the
 * page passes its own Server Actions. While rating is open the person can
 * rate, change or remove their rating; it stays hidden from the other side
 * until both have rated or 14 days have passed (the database decides). Once
 * revealed, both ratings show here, read-only; replying to or reporting the
 * rating received happens on the Ratings page, linked under it. The page
 * shows this only when there is something to rate or read.
 */
export function RateHirePanel({
  engagementId,
  ratings,
  ratee,
  name,
  closesAtText,
  rateAction,
  deleteAction,
}: {
  engagementId: string;
  ratings: PartyHireRatings;
  /** Who is being rated: the business rates the creator, and the other way round. */
  ratee: "creator" | "business";
  /** The other side's name. */
  name: string;
  /** When rating closes, already formatted (Lagos time); null once closed. */
  closesAtText: string | null;
  rateAction: RateAction;
  deleteAction: DeleteAction;
}) {
  const [editing, setEditing] = useState(false);
  // What the last save or removal said, success or refusal: the page
  // refreshes after each, and the form that said it may be gone by then
  // (saved, or rating closed under the person).
  const [notice, setNotice] = useState<RatingFormNotice>();
  const { mine, theirs, revealed } = ratings;
  const canChange = ratings.rateable && !revealed;

  const title = revealed
    ? "Ratings"
    : mine
      ? "Your rating"
      : `Rate this ${ratee}`;

  return (
    <SectionCard id="rating-title" anchor="rating" title={title} padded>
      <div className="space-y-4">
        <FormMessage
          status={notice?.status ?? "idle"}
          message={notice?.message}
        />
        {canChange && (!mine || editing) ? (
          <RatingForm
            engagementId={engagementId}
            action={rateAction}
            initial={mine}
            onAnswer={(answer) => {
              if (answer.status === "success") setEditing(false);
              setNotice(ratingFormNotice(answer));
            }}
            onCancel={mine ? () => setEditing(false) : undefined}
          />
        ) : revealed ? (
          <dl className="divide-y divide-hairline">
            <div className="pb-4">
              <dt className="font-semibold text-ink">From you</dt>
              <dd className="mt-2 space-y-2">
                {mine ? (
                  <>
                    <RatingBody stars={mine.stars} comment={mine.comment} />
                    {mine.hidden && (
                      <p className="text-sm text-muted">
                        Pitchype removed this rating, so only you can see it.
                      </p>
                    )}
                    {mine.reply && (
                      <Reply label={`${name} replied`} text={mine.reply} />
                    )}
                  </>
                ) : (
                  <p className="text-muted">
                    You didn’t rate this {ratee === "business" ? "job" : "hire"}
                    .
                  </p>
                )}
              </dd>
            </div>
            <div className="pt-4">
              <dt className="font-semibold text-ink">From {name}</dt>
              <dd className="mt-2 space-y-2">
                {theirs ? (
                  <>
                    <RatingBody stars={theirs.stars} comment={theirs.comment} />
                    {theirs.reply && (
                      <Reply label="Your reply" text={theirs.reply} />
                    )}
                    <p>
                      <Link
                        href="/ratings"
                        className="link inline-flex min-h-11 items-center text-sm lg:min-h-9"
                      >
                        Reply or report on your Ratings page
                      </Link>
                    </p>
                  </>
                ) : (
                  <p className="text-muted">No rating from {name}.</p>
                )}
              </dd>
            </div>
          </dl>
        ) : (
          mine && (
            <>
              <RatingBody stars={mine.stars} comment={mine.comment} />
              {closesAtText && (
                <p className="text-sm text-muted">
                  Hidden until {closesAtText} (Lagos time), or until {name}{" "}
                  rates too.
                </p>
              )}
              {canChange && (
                <div className="flex flex-wrap items-start gap-3">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setNotice(undefined);
                      setEditing(true);
                    }}
                  >
                    Edit
                  </Button>
                  <RemoveRating
                    engagementId={engagementId}
                    action={deleteAction}
                    onAnswer={(answer) => setNotice(ratingFormNotice(answer))}
                  />
                </div>
              )}
            </>
          )
        )}
      </div>
    </SectionCard>
  );
}

function RatingBody({
  stars,
  comment,
}: {
  stars: number;
  comment: string | null;
}) {
  return (
    <div className="space-y-1.5">
      <Stars value={stars} />
      {comment && (
        <p className="whitespace-pre-line text-ink break-words">{comment}</p>
      )}
    </div>
  );
}

function Reply({ label, text }: { label: string; text: string }) {
  return (
    <div className="rounded-card bg-surface-soft p-3 text-sm">
      <p className="font-semibold text-ink">{label}</p>
      <p className="mt-1 whitespace-pre-line text-body break-words">{text}</p>
    </div>
  );
}

const starLabel = (n: number) => (n === 1 ? "1 star" : `${n} stars`);

function RatingForm({
  engagementId,
  action,
  initial,
  onAnswer,
  onCancel,
}: {
  engagementId: string;
  action: RateAction;
  initial: { stars: number; comment: string | null } | null;
  /** Every answer; the panel shows its message (ratingFormNotice). */
  onAnswer: (answer: RateHireState) => void;
  /** Only when changing a rating already given. */
  onCancel?: () => void;
}) {
  const [state, formAction, pending] = useActionState<RateHireState, FormData>(
    async (previous, form) => {
      const next = await action(previous, form);
      onAnswer(next);
      return next;
    },
    { status: "idle" },
  );
  const [stars, setStars] = useState(initial?.stars ?? 0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState(initial?.comment ?? "");
  const shown = hover || stars;
  const starsError = state.errors?.stars;

  // Sent from here rather than by the form's action, which resets the form
  // afterwards: the chosen star would come unticked while still drawn
  // filled, so a refusal (contact details) would lose it.
  function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  }

  return (
    <form action={formAction} onSubmit={send} className="max-w-xl space-y-5">
      <input type="hidden" name="engagementId" value={engagementId} />
      <fieldset
        aria-describedby={starsError ? "rating-stars-error" : undefined}
      >
        <legend className="font-semibold text-ink">Stars</legend>
        <div className="mt-1 flex" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <label
              key={n}
              onMouseEnter={() => setHover(n)}
              className="grid size-11 cursor-pointer place-items-center rounded-control outline-offset-2 has-focus-visible:outline-2 has-focus-visible:outline-ink"
            >
              <input
                type="radio"
                name="stars"
                value={n}
                checked={stars === n}
                onChange={() => setStars(n)}
                required
                className="sr-only"
              />
              <Star
                aria-hidden="true"
                className={cn(
                  "size-7 motion-safe:transition-colors",
                  n <= shown ? "fill-ink text-ink" : "text-field",
                )}
              />
              <span className="sr-only">{starLabel(n)}</span>
            </label>
          ))}
        </div>
        {starsError && (
          <p
            id="rating-stars-error"
            className="mt-1.5 text-sm font-medium text-danger"
          >
            {starsError}
          </p>
        )}
      </fieldset>
      <TextAreaField
        id="rating-comment"
        name="comment"
        label="Comment"
        optional
        rows={4}
        maxLength={RATING_COMMENT_MAX}
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        labelAside={
          <span className="text-muted tabular-nums">
            {comment.length}/{RATING_COMMENT_MAX}
          </span>
        }
        hint="How the job went. Keep contact details out."
        error={state.errors?.comment}
      />
      <p className="text-sm text-muted">
        Ratings stay hidden until you both rate or 14 days pass.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : onCancel ? "Save changes" : "Send rating"}
        </Button>
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

function RemoveRating({
  engagementId,
  action,
  onAnswer,
}: {
  engagementId: string;
  action: DeleteAction;
  /** Every answer; the panel shows its message (ratingFormNotice). */
  onAnswer: (answer: DeleteHireRatingState) => void;
}) {
  const [, formAction, pending] = useActionState<
    DeleteHireRatingState,
    FormData
  >(
    async (previous, form) => {
      const next = await action(previous, form);
      onAnswer(next);
      return next;
    },
    { status: "idle" },
  );
  return (
    <form action={formAction}>
      <input type="hidden" name="engagementId" value={engagementId} />
      <Button type="submit" variant="ghost" size="sm" disabled={pending}>
        {pending ? "Removing…" : "Remove"}
      </Button>
    </form>
  );
}
