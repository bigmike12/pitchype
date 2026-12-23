"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import { setBusinessLogo } from "@/lib/db/media";
import type { FormState } from "@/lib/form-data";
import { processLogo } from "@/lib/logo-image";
import { createRateLimiter } from "@/lib/rate-limit";
import { deleteLogoObject, saveLogoObject } from "@/lib/storage";

export type LogoState = FormState<"logo">;

const SAVE_FAILED =
  "We couldn’t save your logo just now. Please try again in a minute.";
const TOO_MANY_UPLOADS =
  "That’s a lot of uploads. Wait a few minutes, then try again.";

const isUploadRateLimited = createRateLimiter({
  name: "logo-upload",
  maxAttempts: 20,
  windowMs: 10 * 60 * 1000,
});

function logFailure(step: string, error: unknown) {
  // The error class only: storage errors can name paths.
  console.error(
    `logo ${step} failed`,
    error instanceof Error ? error.name : "NonError",
  );
}

async function deleteQuietly(path: string) {
  try {
    await deleteLogoObject(path);
  } catch (error) {
    logFailure("clean-up", error);
  }
}

/**
 * A business sets its logo: the picture is checked and re-saved by the server
 * (a centred square, 512 px, WebP, no metadata), stored under a random path,
 * and only then pointed at; the logo it replaces is deleted last. The owner is
 * the session's business, never anything from the form.
 */
export async function uploadLogoAction(
  _previous: LogoState,
  form: FormData,
): Promise<LogoState> {
  const user = await requireRole("business");
  const file = form.get("logo");
  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", errors: { logo: "Choose a logo first." } };
  }
  if (await isUploadRateLimited(user.id)) {
    return { status: "error", errors: { logo: TOO_MANY_UPLOADS } };
  }
  const processed = await processLogo(file);
  if (!processed.ok) {
    return { status: "error", errors: { logo: processed.message } };
  }

  const path = `logos/${crypto.randomUUID()}.webp`;
  let stored = false;
  try {
    await saveLogoObject(path, processed.webp);
    stored = true;
    const old = await setBusinessLogo(user.id, path);
    if (old) await deleteQuietly(old);
  } catch (error) {
    logFailure("save", error);
    // The new picture is not referenced by anything yet when saving it or
    // pointing at it failed: take it back.
    if (stored) await deleteQuietly(path);
    return { status: "error", message: SAVE_FAILED };
  }
  refresh();
  return { status: "success", message: "Your logo is saved." };
}

/** A business removes its logo. */
export async function removeLogoAction(): Promise<void> {
  const user = await requireRole("business");
  try {
    const old = await setBusinessLogo(user.id, null);
    if (old) await deleteQuietly(old);
  } catch (error) {
    logFailure("remove", error);
  }
  refresh();
}
