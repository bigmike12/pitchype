"use client";

import { useRouter } from "next/navigation";
import {
  useRef,
  useTransition,
  type ComponentPropsWithoutRef,
  type FormEvent,
} from "react";

// Filter forms apply themselves: a choice applies at once, and typing in a
// search box applies after a short pause. Navigation replaces the page's
// query string in place, so the field being typed in keeps its focus. The
// form stays a plain GET form, so each filtered view is still a URL.

const SEARCH_PAUSE_MS = 400;

const TEXT_INPUT_TYPES = new Set(["text", "search", "tel", "url", "email"]);

export function AutoFilterForm({
  action,
  ...props
}: ComponentPropsWithoutRef<"form"> & { action: string }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);

  function apply() {
    clearTimeout(pause.current);
    const current = form.current;
    if (!current) return;
    const query = new URLSearchParams();
    for (const [key, value] of new FormData(current)) {
      if (typeof value === "string" && value.trim() !== "") {
        query.append(key, value.trim());
      }
    }
    const text = query.toString();
    startTransition(() => {
      router.replace(text ? `${action}?${text}` : action, { scroll: false });
    });
  }

  function onChange(event: FormEvent<HTMLFormElement>) {
    const target = event.target;
    if (target instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(target.type)) {
      clearTimeout(pause.current);
      pause.current = setTimeout(apply, SEARCH_PAUSE_MS);
    } else {
      apply();
    }
  }

  return (
    <form
      {...props}
      ref={form}
      method="get"
      action={action}
      onChange={onChange}
      onSubmit={(event) => {
        // Enter in a field: apply now rather than wait for the pause.
        event.preventDefault();
        apply();
      }}
    />
  );
}
