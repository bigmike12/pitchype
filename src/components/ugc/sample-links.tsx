import { ATTACHMENT_LINK_HOSTS, hostOnList } from "@/lib/campaign";
import type { SampleLink } from "@/lib/ugc";

/**
 * "tiktok.com" for an https link, or null otherwise. `listed` says whether the
 * host is one the apply form accepts; the database takes any https address
 * from a hand-made call, so only a listed one is made a clickable link.
 */
function hostOf(url: string): { host: string; listed: boolean } | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return null;
    return {
      host: parsed.hostname.replace(/^www\./, ""),
      listed: hostOnList(parsed.hostname, ATTACHMENT_LINK_HOSTS),
    };
  } catch {
    return null;
  }
}

/**
 * The sample links an applicant sent, as text: the site and the caption. A
 * link opens in a new tab and never passes on where it came from. Only an
 * https address on a listed site is made a link; any other shows as its host.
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
        const parsed = hostOf(link.url);
        const host = parsed?.host ?? null;
        return (
          <li key={link.url} className="min-w-0 break-words">
            {parsed?.listed ? (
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
              <span className="text-muted">{host ?? link.url}</span>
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
