"use client";

// Crops a chosen picture to the shape it's shown in, before upload (design
// docs/superpowers/specs/2026-12-05-hub-background-and-crop-design.md). The
// creator drags to move it, zooms with the slider or a pinch, or uses the
// arrow keys and + and −; the picture always covers the frame. "Use this"
// draws the framed part onto a canvas at the output size and hands back a
// JPEG. The server still checks, strips and re-encodes whatever arrives, so
// if the browser can't read or draw the picture, the original file is handed
// back instead and the server crops it.

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import {
  CENTRED,
  cropRect,
  MAX_ZOOM,
  MIN_ZOOM,
  panCrop,
  zoomCrop,
  type Crop,
} from "./image-crop-math";

/** What's drawn over the frame to show how the picture will be used. */
export type CropGuide = "circle" | "hub";

type Loaded =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "ready"; bitmap: ImageBitmap; url: string };

const KEY_STEP = 12;
const ZOOM_STEP = 0.1;

export function ImageCrop({
  file,
  aspect,
  output,
  guide,
  guideColour,
  label,
  busy = false,
  frameClassName,
  onCrop,
  onChooseAnother,
  onCancel,
}: {
  file: File;
  /** Width over height, as shown. */
  aspect: number;
  /** The largest picture handed back; a smaller crop isn't enlarged. */
  output: { width: number; height: number };
  guide?: CropGuide;
  /** The page colour the "hub" guide fades into; porcelain by default. */
  guideColour?: string;
  /** Names the frame for screen readers, e.g. "Your photo". */
  label: string;
  busy?: boolean;
  /** Sizes the frame, e.g. a narrower one for a square photo. */
  frameClassName?: string;
  onCrop: (picture: Blob) => void;
  onChooseAnother: () => void;
  onCancel: () => void;
}) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [crop, setCrop] = useState<Crop>(CENTRED);
  const [drawing, setDrawing] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  // Pointers on the frame, for dragging (one) and pinching (two).
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let opened: { bitmap: ImageBitmap; url: string } | null = null;
    // createImageBitmap applies the photo's EXIF rotation, like the <img>.
    createImageBitmap(file).then(
      (bitmap) => {
        if (cancelled) return bitmap.close();
        opened = { bitmap, url: URL.createObjectURL(file) };
        setLoaded({ state: "ready", ...opened });
      },
      () => {
        if (!cancelled) setLoaded({ state: "failed" });
      },
    );
    return () => {
      cancelled = true;
      if (opened) {
        opened.bitmap.close();
        URL.revokeObjectURL(opened.url);
      }
    };
  }, [file]);

  const image =
    loaded.state === "ready"
      ? { width: loaded.bitmap.width, height: loaded.bitmap.height }
      : null;
  const rect = image ? cropRect(image, aspect, crop) : null;

  function moveBy(dx: number, dy: number) {
    const width = frame.current?.getBoundingClientRect().width;
    if (!image || !width) return;
    setCrop((current) => panCrop(image, aspect, current, dx, dy, width));
  }

  function zoomTo(zoom: number) {
    if (!image) return;
    setCrop((current) => zoomCrop(image, aspect, current, zoom));
  }

  function pinchDistance() {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    if (pointers.current.size === 2) {
      pinch.current = { distance: pinchDistance(), zoom: crop.zoom };
    }
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const last = pointers.current.get(event.pointerId);
    if (!last) return;
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    if (pointers.current.size === 1) {
      moveBy(event.clientX - last.x, event.clientY - last.y);
    } else if (pinch.current && pinch.current.distance > 0) {
      zoomTo((pinch.current.zoom * pinchDistance()) / pinch.current.distance);
    }
  }

  function onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
    pinch.current = null;
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? KEY_STEP * 4 : KEY_STEP;
    // The arrow says which way the view goes: the picture moves the other way.
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    if (event.key in moves) {
      event.preventDefault();
      moveBy(...moves[event.key]);
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      zoomTo(crop.zoom + ZOOM_STEP);
    } else if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      zoomTo(crop.zoom - ZOOM_STEP);
    }
  }

  async function finish() {
    if (loaded.state !== "ready" || !rect) return onCrop(file);
    setDrawing(true);
    const picture = await drawCrop(loaded.bitmap, rect, aspect, output).catch(
      () => file,
    );
    setDrawing(false);
    onCrop(picture);
  }

  const hintId = `${label.replace(/\W+/g, "-").toLowerCase()}-crop-hint`;
  return (
    <div className="space-y-4">
      <div
        ref={frame}
        role="group"
        aria-roledescription="crop area"
        aria-label={label}
        aria-describedby={hintId}
        tabIndex={loaded.state === "ready" ? 0 : -1}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        style={{ aspectRatio: aspect }}
        className={cn(
          "relative w-full cursor-grab touch-none overflow-hidden rounded-card bg-surface-soft ring-1 ring-hairline outline-none select-none focus-visible:ring-2 focus-visible:ring-brand-violet active:cursor-grabbing",
          frameClassName,
        )}
      >
        {loaded.state === "ready" && image && rect && (
          // A blob URL of the creator's own file, never fetched: next/image
          // has nothing to optimise.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={loaded.url}
            alt=""
            draggable={false}
            className="absolute max-w-none"
            style={{
              width: `${(image.width / rect.width) * 100}%`,
              height: `${(image.height / rect.height) * 100}%`,
              left: `${(-rect.x / rect.width) * 100}%`,
              top: `${(-rect.y / rect.height) * 100}%`,
            }}
          />
        )}
        {loaded.state === "failed" && (
          <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-muted">
            We can’t show this picture here. Upload it as it is and we’ll crop
            it from the middle.
          </p>
        )}
        {guide === "circle" && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_100vmax_color-mix(in_oklab,var(--color-ink)_45%,transparent)]"
          />
        )}
        {guide === "hub" && (
          <>
            {/* Where the hero fades into the page (hub-page.tsx, Hero). */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{
                background: `linear-gradient(to top, ${guideColour ?? "var(--color-canvas)"} 20%, transparent 52%)`,
              }}
            />
            <p
              aria-hidden
              className="pointer-events-none absolute inset-x-4 bottom-[7%] rounded-control border border-dashed border-ink/30 bg-surface/85 py-3 text-center text-sm font-semibold text-ink"
            >
              Your name and bio go here
            </p>
          </>
        )}
      </div>

      <p id={hintId} className="text-sm text-muted">
        {guide === "hub"
          ? "Drag to move, pinch or use the slider to zoom. The bottom fades into your page under your name."
          : "Drag to move, pinch or use the slider to zoom."}{" "}
        With a keyboard, the arrow keys move and + and − zoom.
      </p>

      <label className="flex items-center gap-3 text-sm font-semibold text-ink">
        Zoom
        <input
          type="range"
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={0.01}
          value={crop.zoom}
          onChange={(event) => zoomTo(Number(event.target.value))}
          disabled={loaded.state !== "ready"}
          className="w-full max-w-64 accent-brand-violet"
        />
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          onClick={finish}
          disabled={busy || drawing || loaded.state === "loading"}
        >
          {busy || drawing ? "Uploading…" : "Use this"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={onChooseAnother}
          disabled={busy || drawing}
        >
          Choose another
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={onCancel}
          disabled={busy || drawing}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** The framed part of the picture as a JPEG, at most `output` in size. */
function drawCrop(
  bitmap: ImageBitmap,
  rect: { x: number; y: number; width: number; height: number },
  aspect: number,
  output: { width: number; height: number },
): Promise<Blob> {
  const width = Math.max(1, Math.round(Math.min(output.width, rect.width)));
  const height = Math.max(1, Math.round(width / aspect));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return Promise.reject(new Error("no canvas"));
  // JPEG has no transparency: put see-through PNGs on white, not black.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(
    bitmap,
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    0,
    0,
    width,
    height,
  );
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("no blob"))),
      "image/jpeg",
      0.9,
    ),
  );
}
