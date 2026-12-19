"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";

import { addPlatformAction, type PlatformState } from "./actions";

export function AddPlatformForm() {
  const [state, formAction] = useActionState<PlatformState, FormData>(
    addPlatformAction,
    { status: "idle" },
  );
  return (
    <form action={formAction} className="max-w-md space-y-3">
      <TextField
        label="Domain"
        name="domain"
        placeholder="jumia.com.ng"
        autoComplete="off"
        hint="Subdomains are included."
      />
      <TextField label="Note (optional)" name="note" autoComplete="off" />
      <Button type="submit">Add to the list</Button>
      <FormMessage status={state.status} message={state.message} />
    </form>
  );
}
