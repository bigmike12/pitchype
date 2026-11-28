import { Star } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * A rating drawn as five stars, filled up to `value`, read as one image
 * ("4 out of 5 stars"). Ink on white; the empty stars use the field grey so
 * they still read as stars (3:1).
 */
export function Stars({
  value,
  className,
}: {
  /** Whole stars, 1 to 5. */
  value: number;
  className?: string;
}) {
  return (
    <span
      role="img"
      aria-label={`${value} out of 5 stars`}
      className={cn("inline-flex items-center gap-0.5", className)}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden="true"
          className={cn(
            "size-4",
            n <= value ? "fill-ink text-ink" : "text-field",
          )}
        />
      ))}
    </span>
  );
}
