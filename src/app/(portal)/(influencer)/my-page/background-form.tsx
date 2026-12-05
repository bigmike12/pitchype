"use client";

import Image from "next/image";
import { startTransition, useActionState, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { FieldMessages } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { ImageCrop } from "@/components/ui/image-crop";

import {
  removeHubBackgroundAction,
  uploadHubBackgroundAction,
  type BackgroundState,
} from "./actions";

// 4:5, the hero's shape, and the size the server stores.
const OUTPUT = { width: 1200, height: 1500 };

/**
 * The tall picture at the top of the creator's Hub. Uploaded on its own, not
 * with the editor's Save, like the photo and cover on Your profile.
 */
export function BackgroundForm({
  backgroundUrl,
  hasCover,
  hasPhoto,
  pageColour,
}: {
  backgroundUrl: string | null;
  hasCover: boolean;
  hasPhoto: boolean;
  /** The page's background colour, which the hero fades into. */
  pageColour: string;
}) {
  const [state, formAction, pending] = useActionState<
    BackgroundState,
    FormData
  >(uploadHubBackgroundAction, { status: "idle" });
  const [file, setFile] = useState<File | null>(null);
  const [seen, setSeen] = useState(state);
  const input = useRef<HTMLInputElement>(null);

  // A saved background closes the cropper; an error keeps it open.
  if (state !== seen) {
    setSeen(state);
    if (state.status === "success") setFile(null);
  }

  function upload(picture: Blob) {
    const data = new FormData();
    data.set("background", picture, "background.jpg");
    startTransition(() => formAction(data));
  }

  const fallback = hasCover
    ? "None: your page uses your cover."
    : hasPhoto
      ? "None: your page uses your photo."
      : "None: your page uses a soft glow in your accent colour.";
  const error = state.errors?.background;
  return (
    <div className="space-y-3">
      <p className="font-semibold text-ink">Background</p>
      {file ? (
        <ImageCrop
          key={`${file.name}:${file.size}:${file.lastModified}`}
          file={file}
          aspect={4 / 5}
          output={OUTPUT}
          guide="hub"
          guideColour={pageColour}
          label="Your page background"
          busy={pending}
          frameClassName="max-w-72"
          onCrop={upload}
          onChooseAnother={() => input.current?.click()}
          onCancel={() => setFile(null)}
        />
      ) : (
        <div className="flex items-start gap-4">
          <div className="relative aspect-[4/5] w-24 shrink-0 overflow-hidden rounded-control bg-surface-soft ring-1 ring-hairline">
            {backgroundUrl && (
              <Image
                src={backgroundUrl}
                alt=""
                fill
                unoptimized
                sizes="6rem"
                className="object-cover"
              />
            )}
          </div>
          <div className="min-w-0 space-y-2">
            <p className="text-sm text-muted">
              {backgroundUrl
                ? "The tall picture at the top of your page."
                : fallback}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => input.current?.click()}
              >
                {backgroundUrl ? "Change" : "Add a background"}
              </Button>
              {backgroundUrl && (
                <form action={removeHubBackgroundAction}>
                  <Button type="submit" variant="ghost" size="sm">
                    Remove
                  </Button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
      <label htmlFor="background-file" className="sr-only">
        Choose a background picture
      </label>
      <input
        ref={input}
        id="background-file"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          if (chosen) setFile(chosen);
          // Choosing the same file again still opens the cropper.
          event.target.value = "";
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={
          error
            ? "background-file-hint background-file-error"
            : "background-file-hint"
        }
        className="hidden"
      />
      <FieldMessages
        id="background-file"
        hint="A tall picture, shown 4:5 at the top of your page. JPEG, PNG or WebP, up to 5MB. You choose the part to show; we remove location data."
        error={error}
      />
      <FormMessage status={state.status} message={state.message} />
    </div>
  );
}
