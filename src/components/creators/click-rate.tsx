import {
  clickRateLabel,
  clickRateNamed,
  clickRateNote,
  clickRateText,
  type ClickRate as Rate,
} from "@/lib/click-rate";

/**
 * Clicks per 1,000 followers for businesses and admins; nothing without a
 * row. Where the page has no heading for it, `name` puts the figure's name in
 * the text ("Clicks per 1,000 followers: 14.0").
 */
export function ClickRate({
  rate,
  name,
  className,
}: {
  rate?: Rate | null;
  name?: string;
  className?: string;
}) {
  if (!rate) return null;
  const text = name ? clickRateNamed(rate, name) : clickRateText(rate);
  const label = name ? text : clickRateLabel(rate);
  return (
    <p className={className}>
      <span role="img" aria-label={label} className="font-semibold text-ink">
        <span aria-hidden="true">{text}</span>
      </span>
      <span className="block text-sm text-muted">{clickRateNote(rate)}</span>
    </p>
  );
}
