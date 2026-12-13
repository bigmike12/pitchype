import {
  clickRateLabel,
  clickRateNote,
  clickRateText,
  type ClickRate as Rate,
} from "@/lib/click-rate";

/** Clicks per 1,000 followers for businesses and admins; nothing without a row. */
export function ClickRate({
  rate,
  className,
}: {
  rate?: Rate | null;
  className?: string;
}) {
  if (!rate) return null;
  return (
    <p className={className}>
      <span className="font-semibold text-ink" aria-label={clickRateLabel(rate)}>
        {clickRateText(rate)}
      </span>
      <span className="block text-sm text-muted">{clickRateNote(rate)}</span>
    </p>
  );
}
