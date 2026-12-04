"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import { setEarlyReleaseBlock } from "@/lib/db/hypes";
import { isUuid, text, type FormState } from "@/lib/form-data";
import { refusalText } from "@/lib/refusals";

export type EarlyReleaseState = FormState<never>;

/**
 * Turns a creator's early release off, with a reason, or back on. The
 * database checks the caller is an admin and the reason's length.
 */
export async function setEarlyReleaseBlockAction(
  _previous: EarlyReleaseState,
  form: FormData,
): Promise<EarlyReleaseState> {
  await requireRole("admin");
  const creatorId = text(form, "creatorId");
  if (!isUuid(creatorId)) {
    return { status: "error", message: refusalText("no_such_creator") };
  }
  const blocked = text(form, "blocked") === "true";
  const result = await setEarlyReleaseBlock(
    creatorId,
    blocked,
    blocked ? text(form, "reason") : null,
  );
  refresh();
  if (!result.ok) {
    return { status: "error", message: refusalText(result.reason) };
  }
  return {
    status: "success",
    message: blocked ? "Early release is off." : "Early release is back on.",
  };
}
