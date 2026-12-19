import type { LinkScanState } from "@/lib/db/link-scans";
import { deliverablePreview } from "@/lib/ugc";

/** "drive.google.com" for an https link, or null for anything else. */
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
 * The links a creator delivered on a UGC hire, one per piece of content.
 * A YouTube, Vimeo or Google Drive file link plays in the page; any other link
 * is "Open link" with the real site named. The player's address is built by
 * deliverablePreview() from an id, never from the link itself. Every link also
 * opens on its own in a new tab that is told nothing about this page. A link
 * the scanners didn't answer for says so; a flagged one is never played.
 *
 * The iframe is sandboxed to what playback needs: scripts and its own origin
 * (the players don't run without them) and presentation (full screen). It is
 * not given forms, popups, top-level navigation or downloads. It is sent only
 * this site's address as the referrer, never the page's path: YouTube refuses
 * to play (error 153) when it gets no referrer at all, which was seen with
 * `no-referrer`. It loads only when scrolled near.
 */
export function DeliverableLinks({
  links,
  scans,
  reminder = true,
}: {
  links: string[];
  /** What the scanners said, by link; a link missing from it counts as not scanned. */
  scans: Record<string, LinkScanState>;
  /** The line about downloading a copy; a list of older rounds shows it once. */
  reminder?: boolean;
}) {
  if (links.length === 0) return null;
  return (
    <div className="space-y-3">
      <ol aria-label="Delivered links" className="space-y-4">
        {links.map((link, index) => {
          const host = hostOf(link);
          const state = scans[link] ?? "not scanned";
          const preview =
            host && state !== "unsafe"
              ? deliverablePreview(link)
              : ({ kind: "link" } as const);
          return (
            <li key={link} className="min-w-0 space-y-2">
              <p className="font-semibold text-ink">
                Piece {index + 1}
                {host && (
                  <span className="font-normal text-muted"> · {host}</span>
                )}
              </p>
              {preview.kind === "embed" && (
                <div className="aspect-video w-full max-w-xl overflow-hidden rounded-lg border border-hairline bg-surface-soft">
                  <iframe
                    src={preview.src}
                    title={`Preview of piece ${index + 1}, from ${host}`}
                    loading="lazy"
                    sandbox="allow-scripts allow-same-origin allow-presentation"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allow="fullscreen"
                    className="size-full"
                  />
                </div>
              )}
              {host ? (
                <a
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="link break-all"
                >
                  Open link
                  <span className="sr-only">
                    {" "}
                    to piece {index + 1} on {host} (opens in a new tab)
                  </span>
                </a>
              ) : (
                <span className="break-all text-muted">{link}</span>
              )}
              {state === "unsafe" && (
                <p className="text-sm font-medium text-danger">
                  Our link check flagged this link, so it isn’t shown here.
                  Don’t open it; ask the creator for a clean copy.
                </p>
              )}
              {state === "not scanned" && (
                <p className="text-sm text-muted">
                  Not scanned: we couldn’t check this link, so open it with
                  care.
                </p>
              )}
            </li>
          );
        })}
      </ol>
      {reminder && (
        <p className="text-sm text-ink">
          Download your copy now; Pitchype doesn’t store the video.
        </p>
      )}
    </div>
  );
}
