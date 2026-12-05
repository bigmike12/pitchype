import { Star } from "lucide-react";

import {
  ratingSummaryLabel,
  ratingSummaryText,
  type RatingSummary as Summary,
} from "@/lib/ratings";
import { cn } from "@/lib/utils";

/**
 * "★ 4.6 · 12 ratings", with the star drawn as an icon, or "Not enough
 * ratings yet" under 3 raters. Read as one phrase by screen readers.
 */
export function RatingSummary({
  summary,
  className,
}: {
  summary: Summary;
  className?: string;
}) {
  if (summary.average === null) {
    return (
      <span className={cn("text-muted", className)}>
        {ratingSummaryText(summary)}
      </span>
    );
  }
  // The text's own "★" is drawn as the icon instead.
  const text = ratingSummaryText(summary).replace(/^★ /, "");
  return (
    <span
      role="img"
      aria-label={ratingSummaryLabel(summary)}
      className={cn(
        "inline-flex items-center gap-1 text-ink tabular-nums",
        className,
      )}
    >
      <Star aria-hidden="true" className="size-[1em] shrink-0 fill-ink" />
      <span aria-hidden="true">{text}</span>
    </span>
  );
}
