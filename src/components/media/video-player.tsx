"use client";

import { Download } from "lucide-react";
import { useState } from "react";

/**
 * A stored video with controls and a Download link. The links are 10-minute
 * signed ones. A browser that can't decode the file (an iPhone's HEVC .mov in
 * desktop Chrome, say) fires `error`: then only the download stays, with the
 * words saying why.
 */
export function VideoPlayer({
  view,
  download,
  name,
}: {
  view: string;
  download: string;
  name: string;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="max-w-xl">
      {failed ? (
        <p className="rounded-card bg-surface-soft p-3 text-sm text-ink">
          This video can’t be played here; download it to watch.
        </p>
      ) : (
        <video
          controls
          preload="metadata"
          playsInline
          src={view}
          aria-label={name}
          onError={() => setFailed(true)}
          className="aspect-video w-full rounded-card bg-ink"
        />
      )}
      <a
        href={download}
        className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink underline-offset-4 hover:underline lg:min-h-8"
      >
        <Download className="size-3.5" aria-hidden="true" />
        Download
        <span className="sr-only"> {name}</span>
      </a>
    </div>
  );
}
