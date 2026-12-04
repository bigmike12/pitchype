"use client";

import { useActionState } from "react";

import { HandleField } from "@/components/hub/handle-field";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";

import { saveHandleAction, type HandleState } from "./actions";

// A creator with no handle picks one; an existing creator may change theirs
// once, and their old address keeps working (slug_redirects).
export function HandleForm({ mode }: { mode: "first" | "change" }) {
  const [state, formAction, pending] = useActionState<HandleState, FormData>(
    saveHandleAction,
    { status: "idle" },
  );
  if (state.status === "success") {
    return (
      <FormMessage
        status="success"
        message={`Your page is now at /${state.values?.handle}.`}
      />
    );
  }
  return (
    <form action={formAction} className="space-y-3">
      <HandleField
        label={mode === "first" ? "Choose your handle" : "New handle"}
        hint={
          mode === "first"
            ? "Your page’s address. Letters, numbers and single hyphens."
            : "You can change your handle once. Your old address will keep working."
        }
        required
        defaultValue={state.values?.handle ?? ""}
        error={state.errors?.handle}
      />
      <FormMessage status={state.status} message={state.message} />
      <Button type="submit" disabled={pending}>
        {pending
          ? "Saving…"
          : mode === "first"
            ? "Use this handle"
            : "Change my handle"}
      </Button>
    </form>
  );
}
