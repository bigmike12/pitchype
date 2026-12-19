"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import {
  addMyDomain,
  checkDomain,
  listMyDomains,
  removeMyDomain,
} from "@/lib/db/domains";
import { normalizeDomain } from "@/lib/domain-verify";
import { text } from "@/lib/form-data";

export type DomainState = { status: "idle" | "error"; message?: string };

export async function addDomainAction(
  _previous: DomainState,
  form: FormData,
): Promise<DomainState> {
  await requireRole("business");
  const domain = normalizeDomain(text(form, "domain"));
  if (!domain) {
    return {
      status: "error",
      message: "Enter a website address such as example.com.",
    };
  }
  if (!(await addMyDomain(domain))) {
    return { status: "error", message: "We can’t use that address." };
  }
  refresh();
  return { status: "idle" };
}

export async function checkDomainAction(form: FormData): Promise<void> {
  const user = await requireRole("business");
  const wanted = text(form, "domain");
  const domain = (await listMyDomains()).find((d) => d.domain === wanted);
  if (domain && !domain.verified) await checkDomain(user.id, domain);
  refresh();
}

export async function removeDomainAction(form: FormData): Promise<void> {
  await requireRole("business");
  await removeMyDomain(text(form, "domain"));
  refresh();
}
