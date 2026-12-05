"use client";

import { useActionState, useRef, useState, startTransition } from "react";

import { CreatorPhoto } from "@/components/creators/creator-photo";
import { Button } from "@/components/ui/button";
import { FieldMessages } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { ImageCrop } from "@/components/ui/image-crop";

import {
  removePhotoAction,
  uploadPhotoAction,
  type PhotoState,
} from "./actions";

// Square, with room to spare over the server's 512px crop.
const OUTPUT = { width: 1024, height: 1024 };

export function PhotoForm({
  name,
  photoUrl,
}: {
  name: string;
  photoUrl: string | null;
}) {
  const [state, formAction, pending] = useActionState<PhotoState, FormData>(
    uploadPhotoAction,
    { status: "idle" },
  );
  const [file, setFile] = useState<File | null>(null);
  const [seen, setSeen] = useState(state);
  const input = useRef<HTMLInputElement>(null);

  // A saved photo closes the cropper; an error keeps it open to try again.
  if (state !== seen) {
    setSeen(state);
    if (state.status === "success") setFile(null);
  }

  function upload(picture: Blob) {
    const data = new FormData();
    data.set("photo", picture, "photo.jpg");
    startTransition(() => formAction(data));
  }

  const error = state.errors?.photo;
  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
      {!file && (
        <CreatorPhoto
          name={name}
          url={photoUrl}
          sizes="8rem"
          className="size-32 shrink-0"
        />
      )}
      <div className="min-w-0 flex-1 space-y-3">
        {file && (
          <ImageCrop
            key={`${file.name}:${file.size}:${file.lastModified}`}
            file={file}
            aspect={1}
            output={OUTPUT}
            guide="circle"
            label="Your photo"
            busy={pending}
            frameClassName="max-w-80"
            onCrop={upload}
            onChooseAnother={() => input.current?.click()}
            onCancel={() => setFile(null)}
          />
        )}
        <label
          htmlFor="photo-file"
          className={file ? "sr-only" : "font-semibold text-ink"}
        >
          {photoUrl ? "Change your photo" : "Add a photo"}
        </label>
        <input
          ref={input}
          id="photo-file"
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
            error ? "photo-file-hint photo-file-error" : "photo-file-hint"
          }
          className={
            file
              ? "hidden"
              : "block w-full text-sm text-body file:mr-4 file:h-11 file:cursor-pointer file:rounded-control file:border file:border-field file:bg-canvas file:px-4 file:font-semibold file:text-ink hover:file:bg-surface-card"
          }
        />
        <FieldMessages
          id="photo-file"
          hint="A clear, recent photo of you. JPEG, PNG or WebP, up to 5MB. You choose the square to show; we remove location data."
          error={error}
        />
        <FormMessage status={state.status} message={state.message} />
        {photoUrl && !file && (
          <form action={removePhotoAction}>
            <Button type="submit" variant="ghost" className="-ml-3">
              Remove photo
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
