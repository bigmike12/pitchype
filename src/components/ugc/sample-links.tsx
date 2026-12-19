import type { SampleLink } from "@/lib/ugc";

/** "tiktok.com" for a link, or null when it is not an https link. */
function hostOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:"
      ? parsed.hostname.replace(/^www\./, "")
      : null;
  } catch {
    return null;
  }
}

/**
 * The sample links an applicant sent, as text: the site and the caption. A
 * link opens in a new tab and never passes on where it came from. Only an
 * https address is made a link.
 */
export function SampleLinks({
  links,
  label = "Sample links",
}: {
  links: SampleLink[];
  label?: string;
}) {
  if (links.length === 0) return null;
  return (
    <ul aria-label={label} className="space-y-1.5">
      {links.map((link) => {
        const host = hostOf(link.url);
        return (
          <li key={link.url} className="min-w-0 break-words">
            {host ? (
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="link"
              >
                {host}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : (
              <span className="text-muted">{link.url}</span>
            )}
            {link.caption && (
              <span className="text-ink"> · {link.caption}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
