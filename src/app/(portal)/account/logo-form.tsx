"use client";

import { useActionState, useRef, useState, startTransition } from "react";

import { Button } from "@/components/ui/button";
import { FieldMessages } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { ImageCrop } from "@/components/ui/image-crop";

import {
  removeLogoAction,
  uploadLogoAction,
  type LogoState,
} from "./logo-actions";

// Square, with room to spare over the server's 512px square.
const OUTPUT = { width: 1024, height: 1024 };

/** A business's logo: a square crop, shown on its campaigns and hires to creators. */
export function LogoForm({
  name,
  logoUrl,
}: {
  name: string;
  logoUrl: string | null;
}) {
  const [state, formAction, pending] = useActionState<LogoState, FormData>(
    uploadLogoAction,
    { status: "idle" },
  );
  const [file, setFile] = useState<File | null>(null);
  const [seen, setSeen] = useState(state);
  const input = useRef<HTMLInputElement>(null);

  // A saved logo closes the cropper; an error keeps it open to try again.
  if (state !== seen) {
    setSeen(state);
    if (state.status === "success") setFile(null);
  }

  function upload(picture: Blob) {
    const data = new FormData();
    data.set("logo", picture, "logo.jpg");
    startTransition(() => formAction(data));
  }

  const error = state.errors?.logo;
  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
      {!file && (
        <div
          className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-card border border-hairline bg-canvas"
          aria-hidden={logoUrl ? undefined : true}
        >
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not an optimisable asset
            <img
              src={logoUrl}
              alt={`${name} logo`}
              className="size-full object-cover"
            />
          ) : (
            <span className="font-display text-3xl text-muted">
              {name.trim().charAt(0).toUpperCase()}
            </span>
          )}
        </div>
      )}
      <div className="min-w-0 flex-1 space-y-3">
        {file && (
          <ImageCrop
            key={`${file.name}:${file.size}:${file.lastModified}`}
            file={file}
            aspect={1}
            output={OUTPUT}
            label="Your logo"
            busy={pending}
            frameClassName="max-w-80"
            onCrop={upload}
            onChooseAnother={() => input.current?.click()}
            onCancel={() => setFile(null)}
          />
        )}
        <label
          htmlFor="logo-file"
          className={file ? "sr-only" : "font-semibold text-ink"}
        >
          {logoUrl ? "Change your logo" : "Add your logo"}
        </label>
        <input
          ref={input}
          id="logo-file"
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
            error ? "logo-file-hint logo-file-error" : "logo-file-hint"
          }
          className={
            file
              ? "hidden"
              : "block w-full text-sm text-body file:mr-4 file:h-11 file:cursor-pointer file:rounded-control file:border file:border-field file:bg-canvas file:px-4 file:font-semibold file:text-ink hover:file:bg-surface-card"
          }
        />
        <FieldMessages
          id="logo-file"
          hint="Creators see it beside your business name. JPEG, PNG or WebP, up to 5MB. You choose the square to show."
          error={error}
        />
        <FormMessage status={state.status} message={state.message} />
        {logoUrl && !file && (
          <form action={removeLogoAction}>
            <Button type="submit" variant="ghost" className="-ml-3">
              Remove logo
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
