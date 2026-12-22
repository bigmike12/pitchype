import { logoInitial } from "./business-logo-initial";

const BOX = "shrink-0 rounded-control border border-hairline";

/**
 * A business's logo as a small square beside its name. With no logo it draws
 * the first letter of the name in the same square, so a row of businesses
 * lines up whether or not each has uploaded one. The logo link is a
 * short-lived signed one, so a plain <img>: there is nothing for next/image to
 * optimise or cache.
 */
export function BusinessLogo({
  name,
  url,
  className = "size-8",
}: {
  name: string;
  url: string | null;
  className?: string;
}) {
  if (!url) {
    return (
      // The name sits beside it, so the letter adds nothing for a screen reader.
      <span
        aria-hidden="true"
        className={`${className} ${BOX} flex items-center justify-center bg-surface-card font-display text-sm font-semibold text-ink`}
      >
        {logoInitial(name)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- signed link
    <img
      src={url}
      alt={`${name} logo`}
      width={64}
      height={64}
      className={`${className} ${BOX} bg-canvas object-cover`}
    />
  );
}
