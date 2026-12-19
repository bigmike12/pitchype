"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import {
  addPlatformDomain,
  removePlatformDomain,
} from "@/lib/db/platform-domains";
import { normalizeDomain } from "@/lib/domain-verify";
import { text } from "@/lib/form-data";

export type PlatformState = { status: "idle" | "error"; message?: string };

export async function addPlatformAction(
  _previous: PlatformState,
  form: FormData,
): Promise<PlatformState> {
  await requireRole("admin");
  const domain = normalizeDomain(text(form, "domain"));
  if (!domain) {
    return { status: "error", message: "Enter a domain such as example.com." };
  }
  const note = text(form, "note").trim();
  if (note !== "" && (note.length < 2 || note.length > 200)) {
    return { status: "error", message: "Keep the note to 2–200 characters." };
  }
  if (!(await addPlatformDomain(domain, note))) {
    return { status: "error", message: "That domain isn’t accepted." };
  }
  refresh();
  return { status: "idle" };
}

export async function removePlatformAction(form: FormData): Promise<void> {
  await requireRole("admin");
  await removePlatformDomain(text(form, "domain"));
  refresh();
}
