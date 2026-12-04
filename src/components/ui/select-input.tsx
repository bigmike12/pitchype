"use client";

import { useEffect, useRef, useState } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// The Radix select behind every dropdown in a form. It is a client component
// because it remembers what was picked. It also covers what Radix leaves to
// the caller:
// - Radix allows no empty item value, so "no choice" (the placeholder) is a
//   stand-in value that is written back as "". The form then submits "" as the
//   native select's empty first option did.
// - `name` goes to Radix, which renders a hidden native select inside the form.
//   Its change event is what a SubmitOnChange filter listens for.

const NO_CHOICE = "__no_choice__";

export function SelectInput({
  id,
  name,
  options,
  placeholder,
  value,
  defaultValue,
  onValueChange,
  required,
  className,
  ...aria
}: {
  id?: string;
  name?: string;
  options: { value: string; label: string }[];
  /** Shown while nothing is chosen; choosing it clears the field. Leave it out for a select that always has a value. */
  placeholder?: string;
  /** Controlled, with `onValueChange`. Without `value`, `defaultValue` starts the select and it keeps its own choice. */
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  required?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const [picked, setPicked] = useState(defaultValue ?? "");
  const [portal, setPortal] = useState<HTMLElement>();
  const trigger = useRef<HTMLButtonElement>(null);

  // Only a listed value counts as chosen. Anything else shows the placeholder,
  // as the native select did, so the form never sends a value nobody can see.
  const raw = value ?? picked;
  const current = options.some((option) => option.value === raw) ? raw : "";

  // A missing required choice: the browser would focus Radix's hidden select,
  // which nobody can see. Cancel that report and focus the visible trigger; the
  // form is still blocked, because a cancelled report doesn't submit.
  useEffect(() => {
    const form = trigger.current?.form;
    if (!form || !required) return;
    const onInvalid = (event: Event) => {
      if (
        event.target instanceof HTMLSelectElement &&
        event.target.name === name
      ) {
        event.preventDefault();
        trigger.current?.focus();
      }
    };
    form.addEventListener("invalid", onInvalid, true);
    return () => form.removeEventListener("invalid", onInvalid, true);
  }, [name, required]);

  return (
    <Select
      name={name}
      value={current}
      required={required}
      onOpenChange={(open) => {
        // Inside the directory's filter sheet, a native <dialog>, the list has
        // to be drawn inside that dialog to be seen above it.
        if (open) setPortal(trigger.current?.closest("dialog") ?? undefined);
      }}
      onValueChange={(next) => {
        const chosen = next === NO_CHOICE ? "" : next;
        if (value === undefined) setPicked(chosen);
        onValueChange?.(chosen);
      }}
    >
      <SelectTrigger ref={trigger} id={id} className={className} {...aria}>
        <SelectValue placeholder={placeholder}>
          {options.find((option) => option.value === current)?.label}
        </SelectValue>
      </SelectTrigger>
      <SelectContent container={portal}>
        {placeholder !== undefined && (
          <SelectItem value={NO_CHOICE}>{placeholder}</SelectItem>
        )}
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
