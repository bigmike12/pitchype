"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import { refreshHubOf } from "@/lib/db/hub";
import { setHypeHidden } from "@/lib/db/hypes";
import { isUuid, text } from "@/lib/form-data";

/**
 * Hides one of the creator's Hypes from the supporters list on their page, or
 * shows it again. The database checks the Hype is theirs; the cached page is
 * dropped so the change shows at once.
 */
export async function setHypeHiddenAction(form: FormData): Promise<void> {
  const user = await requireRole("influencer");
  const hypeId = text(form, "hypeId");
  if (!isUuid(hypeId)) return;
  const result = await setHypeHidden(hypeId, text(form, "hidden") === "true");
  if (result.ok) await refreshHubOf(user.id);
  refresh();
}
