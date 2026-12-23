import type { LinkScanState } from "@/lib/db/link-scans";
import { deliverableLinkView } from "@/lib/ugc";

/**
 * The links a creator delivered on a UGC hire, one per piece of content (or,
 * with `kind="post"`, the links to their live posts).
 * A YouTube, Vimeo or Google Drive file link plays in the page; any other link
 * is "Open link" with the real site named. The player's address is built by
 * deliverablePreview() from an id, never from the link itself. Every link also
 * opens on its own in a new tab that is told nothing about this page. A link
 * the scanners didn't answer for says so; a flagged one is never played and
 * has no link at all (deliverableLinkView() decides).
 *
 * The iframe is sandboxed to what playback needs: scripts and its own origin
 * (the players don't run without them). Full screen comes from
 * allow="fullscreen", not from the sandbox. It is not given forms, popups,
 * top-level navigation, downloads or the Presentation API. It is sent only
 * this site's address as the referrer, never the page's path: YouTube refuses
 * to play (error 153) when it gets no referrer at all, which was seen with
 * `no-referrer`. It loads only when scrolled near.
 */
export function DeliverableLinks({
  links,
  scans,
  reminder = true,
  kind = "piece",
}: {
  links: string[];
  /** What the scanners said, by link; a link missing from it counts as not scanned. */
  scans: Record<string, LinkScanState>;
  /** The line about downloading a copy; a list of older rounds shows it once. */
  reminder?: boolean;
  /** A piece of content, or the public link to a live post the creator made. */
  kind?: "piece" | "post";
}) {
  if (links.length === 0) return null;
  const noun = kind === "post" ? "Live post" : "Piece";
  return (
    <div className="space-y-3">
      <ol aria-label={kind === "post" ? "Live post links" : "Delivered links"} className="space-y-4">
        {links.map((link, index) => {
          const view = deliverableLinkView(link, scans[link] ?? "not scanned");
          const { host } = view;
          return (
            <li key={link} className="min-w-0 space-y-2">
              <p className="font-semibold text-ink">
                {noun} {index + 1}
                {host && (
                  <span className="font-normal text-muted"> · {host}</span>
                )}
              </p>
              {view.embed && (
                <div className="aspect-video w-full max-w-xl overflow-hidden rounded-lg border border-hairline bg-surface-soft">
                  <iframe
                    src={view.embed}
                    title={`Preview of ${noun.toLowerCase()} ${index + 1}, from ${host}`}
                    loading="lazy"
                    sandbox="allow-scripts allow-same-origin"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allow="fullscreen"
                    className="size-full"
                  />
                </div>
              )}
              {view.openable ? (
                <a
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="link break-all"
                >
                  Open link
                  <span className="sr-only">
                    {" "}
                    to {noun.toLowerCase()} {index + 1} on {host} (opens in a new tab)
                  </span>
                </a>
              ) : host === null ? (
                <span className="break-all text-muted">{link}</span>
              ) : null}
              {view.note === "flagged" && (
                <p className="text-sm font-medium text-danger">
                  Our link check flagged this link, so it isn’t shown here.
                  Don’t open it; ask the creator for a clean copy.
                </p>
              )}
              {view.note === "not scanned" && (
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
