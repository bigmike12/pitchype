"use client";

import { Film, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { FieldMessages } from "@/components/ui/field";
import { formatFileSize } from "@/lib/campaign";
import { checkVideoUpload } from "@/lib/media";
import { cn } from "@/lib/utils";

type Started =
  { ok: true; id: string; url: string } | { ok: false; message: string };
type Finished =
  { ok: true; id: string; bytes: number } | { ok: false; message: string };

type Video =
  | { state: "uploading"; name: string; percent: number }
  | { state: "checking"; name: string }
  | { state: "ready"; id: string; name: string; bytes: number };

const NOT_FINISHED =
  "Your video didn’t finish uploading. Please choose it again.";

/**
 * Picks one video (MP4 or MOV, 20 MB at most), sends it from the browser
 * straight to storage on a one-time link, then asks the server to check it.
 * The finished video's id goes with the surrounding form in a hidden field
 * named `name`; the form holds off saving while `onStateChange` says busy.
 * Over 20 MB the person is pointed to sharing a link instead.
 */
export function VideoUpload({
  id,
  name,
  label,
  hint,
  start,
  finish,
  initial,
  onStateChange,
}: {
  /** Distinguishes this field's hint and error ids on a page. */
  id: string;
  /** The hidden field that carries the finished video's id. */
  name: string;
  label: string;
  hint: string;
  start: (declaredBytes: number) => Promise<Started>;
  finish: (id: string) => Promise<Finished>;
  /** A video already attached (a saved draft). */
  initial?: { id: string; bytes: number } | null;
  /** Whether an upload is still on its way, and whether a finished video is attached. */
  onStateChange?: (state: { busy: boolean; ready: boolean }) => void;
}) {
  const [video, setVideo] = useState<Video | null>(
    initial
      ? { state: "ready", id: initial.id, name: "Video", bytes: initial.bytes }
      : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const upload = useRef(0);
  const request = useRef<XMLHttpRequest | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const busy = video !== null && video.state !== "ready";
  const ready = video?.state === "ready";
  useEffect(
    () => onStateChange?.({ busy, ready }),
    [busy, ready, onStateChange],
  );
  // Stop an upload still running if the page goes.
  useEffect(() => () => request.current?.abort(), []);

  async function choose(file: File) {
    setError(null);
    const size = checkVideoUpload({ bytes: file.size });
    if (!size.ok) {
      const message =
        file.size > 0
          ? "Over 20 MB? Share it as a link instead."
          : size.message;
      setError(message);
      setAnnouncement(message);
      return;
    }
    const mine = ++upload.current;
    const current = () => upload.current === mine;
    setVideo({ state: "uploading", name: file.name, percent: 0 });
    setAnnouncement(`Uploading ${file.name}.`);
    const fail = (message: string) => {
      if (!current()) return;
      setVideo(null);
      setError(message);
      setAnnouncement(message);
    };

    const started = await start(file.size).catch(() => null);
    if (!current()) return;
    if (!started) return fail(NOT_FINISHED);
    if (!started.ok) return fail(started.message);

    await put(started.url, file, (percent) => {
      if (current()) setVideo({ state: "uploading", name: file.name, percent });
    });
    if (!current()) return;

    // Asked even when the upload failed: if the file did arrive it is
    // finished, and if not the server clears the attempt and says so.
    setVideo({ state: "checking", name: file.name });
    const finished = await finish(started.id).catch(() => null);
    if (!current()) return;
    if (!finished) return fail(NOT_FINISHED);
    if (!finished.ok) return fail(finished.message);
    setVideo({
      state: "ready",
      id: finished.id,
      name: file.name,
      bytes: finished.bytes,
    });
    setAnnouncement(`${file.name} is ready.`);
  }

  /** PUTs the file to its one-time link, reporting progress; false if it failed. */
  function put(
    url: string,
    file: File,
    onProgress: (percent: number) => void,
  ): Promise<boolean> {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      request.current = xhr;
      xhr.open("PUT", url);
      // The link signs this type whatever the file is; the server judges the
      // real kind from the file's own bytes afterwards.
      xhr.setRequestHeader("content-type", "video/mp4");
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      };
      const done = (ok: boolean) => {
        if (request.current === xhr) request.current = null;
        resolve(ok);
      };
      xhr.onload = () => done(xhr.status >= 200 && xhr.status < 300);
      xhr.onerror = () => done(false);
      xhr.onabort = () => done(false);
      xhr.send(file);
    });
  }

  function remove() {
    // A late answer for this upload is now ignored; a file that arrived
    // anyway is never attached, and the daily sweep deletes it.
    upload.current++;
    request.current?.abort();
    setVideo(null);
    setError(null);
    setAnnouncement("Video removed.");
    picker.current?.focus();
  }

  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  return (
    <fieldset>
      <legend className="text-sm font-medium text-ink">{label}</legend>
      {video?.state === "ready" && (
        <input type="hidden" name={name} value={video.id} />
      )}
      {video === null ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <label
            className={cn(
              buttonVariants({ variant: "secondary" }),
              "cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink",
            )}
          >
            <Film aria-hidden="true" />
            Choose video
            <input
              type="file"
              ref={picker}
              accept="video/mp4,video/quicktime,.mp4,.mov"
              aria-describedby={error ? `${hintId} ${errorId}` : hintId}
              onChange={(e) => {
                const file = e.target.files?.[0];
                // Cleared, so choosing the same file again still counts.
                e.target.value = "";
                if (file) void choose(file);
              }}
              className="sr-only"
            />
          </label>
          <span id={hintId} className="text-sm text-muted">
            {hint}
          </span>
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-3 rounded-card bg-canvas p-3 ring-1 ring-hairline">
          <Film className="size-5 shrink-0 text-muted" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-ink">
              {video.name}
            </p>
            <p className="text-sm text-muted">
              {video.state === "uploading"
                ? `Uploading… ${video.percent}%`
                : video.state === "checking"
                  ? "Checking your video…"
                  : formatFileSize(video.bytes)}
            </p>
            {video.state === "uploading" && (
              <div
                aria-hidden="true"
                className="mt-2 h-1 overflow-hidden rounded-full bg-surface-soft"
              >
                <div
                  className="h-full origin-left rounded-full bg-brand-violet motion-safe:transition-transform"
                  style={{ transform: `scaleX(${video.percent / 100})` }}
                />
              </div>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            onClick={remove}
            className="text-danger"
          >
            <Trash2 aria-hidden="true" />
            Remove<span className="sr-only"> video</span>
          </Button>
        </div>
      )}
      <FieldMessages id={id} error={error ?? undefined} />
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </fieldset>
  );
}
