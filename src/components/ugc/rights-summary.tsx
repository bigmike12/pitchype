import { rightsSummary, type RightsTerms } from "@/lib/ugc";
import { cn } from "@/lib/utils";

/**
 * What a UGC campaign's business asked for: the ticked uses, how long and
 * where, as a list. The words come from rightsSummary(), the one place that
 * words the permission, so the form, the campaign page, the apply screen and
 * the hire page say the same thing.
 */
export function RightsSummary({
  terms,
  className,
}: {
  terms: RightsTerms;
  className?: string;
}) {
  return (
    <ul className={cn("flex flex-wrap gap-2", className)}>
      {rightsSummary(terms).map((word) => (
        <li
          key={word}
          className="rounded-full bg-surface-soft px-3 py-1 text-sm text-ink"
        >
          {word}
        </li>
      ))}
    </ul>
  );
}
