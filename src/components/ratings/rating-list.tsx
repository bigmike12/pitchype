"use client";

import { useEffect, useRef, useState } from "react";

import { Stars } from "@/components/ratings/stars";
import { Button } from "@/components/ui/button";
import type { ListedRating } from "@/lib/db/ratings";
import { RATINGS_SHOWN_FIRST, ratedMonthText } from "@/lib/ratings";

/**
 * Ratings someone received, newest first, one per rater (the database
 * already chose which and leaves the list empty under 3 raters): stars,
 * the comment, "{rater} · {month}" and the rated person's reply. The first
 * few show; "Show all" opens the rest in place.
 */
export function RatingList({
  ratings,
  ratedName,
}: {
  ratings: ListedRating[];
  /** Who was rated, for "Reply from …". */
  ratedName: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const firstHidden = useRef<HTMLLIElement>(null);
  const shown = expanded ? ratings : ratings.slice(0, RATINGS_SHOWN_FIRST);

  // The button goes away when pressed, so focus moves to the first rating
  // it opened.
  useEffect(() => {
    if (expanded) firstHidden.current?.focus();
  }, [expanded]);

  if (ratings.length === 0) return null;

  return (
    <div>
      <ul className="divide-y divide-hairline">
        {shown.map((rating, index) => (
          <li
            key={rating.ratingId}
            ref={index === RATINGS_SHOWN_FIRST ? firstHidden : undefined}
            tabIndex={index === RATINGS_SHOWN_FIRST ? -1 : undefined}
            className="space-y-1.5 py-4 outline-offset-2 first:pt-0 last:pb-0 focus-visible:outline-2 focus-visible:outline-ink"
          >
            <Stars value={rating.stars} />
            {rating.comment && (
              <p className="whitespace-pre-line break-words text-ink">
                {rating.comment}
              </p>
            )}
            <p className="text-sm text-muted">
              {rating.raterName ?? "A Pitchype member"} ·{" "}
              {ratedMonthText(rating.ratedMonth)}
            </p>
            {rating.reply && (
              <div className="ml-4 border-l-2 border-hairline pl-3 text-sm">
                <p className="font-semibold text-ink">Reply from {ratedName}</p>
                <p className="mt-0.5 whitespace-pre-line break-words text-body">
                  {rating.reply}
                </p>
              </div>
            )}
          </li>
        ))}
      </ul>
      {!expanded && ratings.length > RATINGS_SHOWN_FIRST && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="mt-4"
          onClick={() => setExpanded(true)}
        >
          Show all {ratings.length.toLocaleString("en-NG")} ratings
        </Button>
      )}
    </div>
  );
}
