"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import { resolveAdminAlert } from "@/lib/db/admin-alerts";
import { isUuid, text, type FormState } from "@/lib/form-data";
import { refusalText } from "@/lib/refusals";

// Sign-in and the admin role first, then the inputs, then the database
// function, which checks the role and that the alert is still open.

export type ResolveAlertState = FormState<"note">;

export async function resolveAlertAction(
  _previous: ResolveAlertState,
  form: FormData,
): Promise<ResolveAlertState> {
  await requireRole("admin");
  const id = text(form, "alertId");
  const note = text(form, "note").trim();
  if (!isUuid(id)) {
    return { status: "error", message: refusalText("no_such_alert") };
  }
  if (note.length < 3 || note.length > 500) {
    return {
      status: "error",
      errors: { note: refusalText("alert_note_required") },
      values: { note },
    };
  }
  const result = await resolveAdminAlert(id, note);
  if (!result.ok) {
    return {
      status: "error",
      message: refusalText(result.reason),
      values: { note },
    };
  }
  refresh();
  return { status: "success", message: "Resolved." };
}
