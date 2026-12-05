"use client";

import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

type Status = "idle" | "error" | "success";

/**
 * A form's overall result. Each new result pops up as a toast (sonner.tsx),
 * which screen readers announce; an error also stays here, above the submit
 * button, so the words are still there while the person fixes the form.
 * Always rendered so `id` can be pointed at.
 *
 * A result is new when its words change, or when the surrounding <form>
 * finishes submitting: saving twice in a row says "Saved." both times.
 */
export function FormMessage({
  id,
  status,
  message,
}: {
  id?: string;
  status: Status;
  message?: string;
}) {
  // Outside a <form> (a button with startTransition) this is never pending,
  // and the caller clears its result before each try, so the words change.
  const { pending } = useFormStatus();
  const last = useRef<{ status: Status; message: string; pending: boolean }>({
    status: "idle",
    message: "",
    pending: false,
  });

  useEffect(() => {
    const before = last.current;
    last.current = { status, message: message ?? "", pending };
    if (pending || status === "idle" || !message) return;
    const changed = status !== before.status || message !== before.message;
    if (!changed && !before.pending) return;
    if (status === "error") toast.error(message);
    else toast.success(message);
  }, [status, message, pending]);

  const visible = status === "error" && Boolean(message);
  return (
    <p
      id={id}
      className={cn("text-sm font-medium text-danger", !visible && "sr-only")}
    >
      {visible ? message : ""}
    </p>
  );
}
