"use client";

import Image from "next/image";
import { startTransition, useActionState, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { FieldMessages } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { ImageCrop } from "@/components/ui/image-crop";

import {
  removeCoverAction,
  uploadCoverAction,
  type CoverState,
} from "./actions";

// 16:9 like the stored cover, a little above the server's 1600px width.
const OUTPUT = { width: 2000, height: 1125 };

/** The wide picture across the top of a creator's public page. */
export function CoverForm({ coverUrl }: { coverUrl: string | null }) {
  const [state, formAction, pending] = useActionState<CoverState, FormData>(
    uploadCoverAction,
    { status: "idle" },
  );
  const [file, setFile] = useState<File | null>(null);
  const [seen, setSeen] = useState(state);
  const input = useRef<HTMLInputElement>(null);

  // A saved cover closes the cropper; an error keeps it open to try again.
  if (state !== seen) {
    setSeen(state);
    if (state.status === "success") setFile(null);
  }

  function upload(picture: Blob) {
    const data = new FormData();
    data.set("cover", picture, "cover.jpg");
    startTransition(() => formAction(data));
  }

  const error = state.errors?.cover;
  return (
    <div className="space-y-5">
      {file ? (
        <ImageCrop
          key={`${file.name}:${file.size}:${file.lastModified}`}
          file={file}
          aspect={16 / 9}
          output={OUTPUT}
          label="Your cover"
          busy={pending}
          onCrop={upload}
          onChooseAnother={() => input.current?.click()}
          onCancel={() => setFile(null)}
        />
      ) : (
        <div className="relative aspect-video overflow-hidden rounded-card bg-surface-soft ring-1 ring-hairline">
          {coverUrl ? (
            <Image
              src={coverUrl}
              alt=""
              fill
              unoptimized
              sizes="(min-width: 1024px) 44rem, 90vw"
              className="object-cover"
            />
          ) : (
            <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-muted">
              No cover yet. Your page shows a plain colour band with your name
              instead.
            </p>
          )}
        </div>
      )}
      <div className="space-y-3">
        <label
          htmlFor="cover-file"
          className={file ? "sr-only" : "font-semibold text-ink"}
        >
          {coverUrl ? "Change your cover" : "Add a cover"}
        </label>
        <input
          ref={input}
          id="cover-file"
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
            error ? "cover-file-hint cover-file-error" : "cover-file-hint"
          }
          className={
            file
              ? "hidden"
              : "block w-full text-sm text-body file:mr-4 file:h-11 file:cursor-pointer file:rounded-control file:border file:border-field file:bg-canvas file:px-4 file:font-semibold file:text-ink hover:file:bg-surface-soft"
          }
        />
        <FieldMessages
          id="cover-file"
          hint="A wide picture of you or your work. JPEG, PNG or WebP, up to 5MB. You choose the 16:9 part to show; we remove location data."
          error={error}
        />
        <FormMessage status={state.status} message={state.message} />
      </div>
      {coverUrl && !file && (
        <form action={removeCoverAction}>
          <Button type="submit" variant="ghost" className="-ml-3">
            Remove cover
          </Button>
        </form>
      )}
    </div>
  );
}
