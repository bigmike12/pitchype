// The list of platform domains (Instagram, a Shopify store...) whose links an
// admin may approve without the business verifying them (migration
// 20261219100100). Admins read and change it through the signed-in session.

import "server-only";

import { createSessionClient } from "@/lib/supabase/server";

export type PlatformDomain = { domain: string; note: string | null };

export async function listPlatformDomains(): Promise<PlatformDomain[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("platform_domains")
    .select("domain, note")
    .order("domain");
  if (error) throw new Error(`platform list failed (${error.code})`);
  return data;
}

/** False when the database doesn't accept the name. */
export async function addPlatformDomain(
  domain: string,
  note: string,
): Promise<boolean> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("add_platform_domain", {
    new_domain: domain,
    why: note,
  });
  if (!error) return true;
  if (error.code === "23514") return false;
  throw new Error(`platform add failed (${error.code})`);
}

export async function removePlatformDomain(domain: string): Promise<void> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("remove_platform_domain", {
    dom: domain,
  });
  if (error) throw new Error(`platform remove failed (${error.code})`);
}
