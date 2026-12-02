"use client";

// The handle box: "pitchype.me/" then the handle, with a live answer under it
// 400 ms after typing stops. Used on sign-up, the hub's claim page and the
// editor's handle change. The server checks again when the form is sent.

import { useEffect, useState } from "react";

import { checkHandleAction } from "@/app/(auth)/signup/actions";
import { describedBy, FieldLabel } from "@/components/ui/field";
import {
  checkHandleShape,
  HANDLE_MESSAGES,
  normaliseHandle,
  type HandleAvailability,
} from "@/lib/handles";
import { cn } from "@/lib/utils";

const HUB_DOMAIN = (
  process.env.NEXT_PUBLIC_HUB_URL ?? "https://pitchype.me"
).replace(/^https?:\/\//, "");

type Answer = HandleAvailability | "checking" | null;

export function HandleField({
  name = "handle",
  label = "Your handle",
  defaultValue = "",
  error,
  hint = "Your page’s address. Letters, numbers and single hyphens.",
  required,
}: {
  name?: string;
  label?: string;
  defaultValue?: string;
  /** The server's answer after the form was sent; wins until they type. */
  error?: string;
  hint?: string;
  required?: boolean;
}) {
  const [value, setValue] = useState(defaultValue);
  // The database's answer, kept with the handle it was for.
  const [checked, setChecked] = useState<{
    handle: string;
    answer: HandleAvailability | null;
  } | null>(null);
  // Once they type, the live answer replaces the server's error.
  const [edited, setEdited] = useState(false);

  const handle = normaliseHandle(value);
  const shape = handle === "" ? null : checkHandleShape(handle);
  const needsCheck = handle !== "" && shape === null;
  const answer: Answer =
    handle === ""
      ? null
      : shape
        ? shape
        : checked?.handle === handle
          ? checked.answer
          : "checking";

  useEffect(() => {
    if (!needsCheck) return;
    let current = true;
    const timer = setTimeout(() => {
      checkHandleAction(handle).then(
        (result) => {
          if (current) setChecked({ handle, answer: result });
        },
        () => {
          // The check is a convenience; the form still checks on submit.
          if (current) setChecked({ handle, answer: null });
        },
      );
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [handle, needsCheck]);

  const shownError =
    !edited && error
      ? error
      : answer && answer !== "available" && answer !== "checking"
        ? HANDLE_MESSAGES[answer]
        : undefined;
  const id = name;

  return (
    <div>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div
        className={cn(
          "mt-2 flex h-12 items-center rounded-control border bg-surface shadow-[0_1px_2px_rgb(14_14_16/0.04)] focus-within:border-ink focus-within:shadow-[0_0_0_4px_rgb(91_61_245/0.12)] motion-safe:transition-[border-color,box-shadow]",
          shownError ? "border-danger" : "border-field",
        )}
      >
        <span aria-hidden="true" className="pl-4 text-base text-muted">
          {HUB_DOMAIN}/
        </span>
        <input
          id={id}
          name={name}
          value={value}
          onChange={(event) => {
            setEdited(true);
            setValue(event.target.value);
          }}
          required={required}
          maxLength={31}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={shownError ? true : undefined}
          aria-describedby={describedBy(id, hint, shownError)}
          className="h-full min-w-0 flex-1 rounded-r-control bg-transparent pr-4 text-base text-ink placeholder:text-muted focus-visible:outline-none"
        />
      </div>
      <p id={`${id}-hint`} className="mt-1.5 text-sm text-muted">
        {hint}
      </p>
      {/* One live region for the answer, so a screen reader hears it once. */}
      <p aria-live="polite" className="mt-1 min-h-5 text-sm">
        {shownError ? (
          <span id={`${id}-error`} className="font-medium text-danger">
            {shownError}
          </span>
        ) : answer === "checking" ? (
          <span className="text-muted">Checking…</span>
        ) : answer === "available" ? (
          <span className="font-medium text-brand-green">
            {HUB_DOMAIN}/{normaliseHandle(value)} is yours if you want it.
          </span>
        ) : null}
      </p>
    </div>
  );
}
