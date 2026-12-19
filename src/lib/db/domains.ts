// Data access for a business's verified websites (migration 20261219100000).
// Reads go through the signed-in session under RLS; the result of a DNS check
// is written with the secret-key client, since only the server may say a
// domain is verified.

import "server-only";

import { txtRecordsContain } from "@/lib/dns";
import {
  hostMatches,
  linkHost,
  verificationRecord,
  type DestinationState,
} from "@/lib/domain-verify";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";

export type BusinessDomain = {
  domain: string;
  token: string;
  verified: boolean;
  checkedAt: string | null;
};

export async function listMyDomains(): Promise<BusinessDomain[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("business_domains")
    .select("domain, token, verified_at, checked_at")
    .order("created_at");
  if (error) throw new Error(`domains read failed (${error.code})`);
  return data.map((row) => ({
    domain: row.domain,
    token: row.token,
    verified: row.verified_at !== null,
    checkedAt: row.checked_at,
  }));
}

/** Adds a domain to check; false when the database doesn't accept the name. */
export async function addMyDomain(domain: string): Promise<boolean> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("add_business_domain", {
    new_domain: domain,
  });
  if (!error) return true;
  if (error.code === "23514") return false;
  throw new Error(`domain add failed (${error.code})`);
}

export async function removeMyDomain(domain: string): Promise<void> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("remove_business_domain", {
    dom: domain,
  });
  if (error) throw new Error(`domain remove failed (${error.code})`);
}

/** Looks up the TXT record and records what was found. */
export async function checkDomain(
  ownerId: string,
  domain: BusinessDomain,
): Promise<boolean> {
  const found = await txtRecordsContain(
    domain.domain,
    verificationRecord(domain.token),
  );
  const { error } = await createAdminClient().rpc(
    "mark_business_domain_checked",
    { owner: ownerId, dom: domain.domain, found },
  );
  if (error) throw new Error(`domain check failed (${error.code})`);
  return found;
}

/**
 * Re-checks the verified domain a campaign's link sits on, so a record that
 * has since been removed stops counting before the campaign is submitted.
 */
export async function recheckDomainForLink(
  ownerId: string,
  destinationUrl: string,
): Promise<void> {
  const host = linkHost(destinationUrl);
  if (!host) return;
  const mine = await listMyDomains();
  for (const domain of mine) {
    if (domain.verified && hostMatches(host, domain.domain)) {
      await checkDomain(ownerId, domain);
    }
  }
}

/** For the admin queue: is a campaign's link on a verified site or a platform page? */
export async function destinationState(
  ownerId: string,
  url: string,
): Promise<DestinationState> {
  const { data, error } = await createAdminClient().rpc("destination_state", {
    owner: ownerId,
    url,
  });
  if (error) throw new Error(`destination state failed (${error.code})`);
  return data === "verified" || data === "platform" ? data : "unverified";
}

/**
 * For the page a creator reads: is the campaign's link on a site the business
 * verified? Null when it has no link. Call it only after getCampaign() has
 * shown the viewer the campaign.
 */
export async function campaignDestinationState(
  campaignId: string,
): Promise<DestinationState | null> {
  const { data, error } = await createAdminClient().rpc(
    "campaign_destination_state",
    { campaign: campaignId },
  );
  if (error) throw new Error(`destination state failed (${error.code})`);
  if (data === null) return null;
  return data === "verified" || data === "platform" ? data : "unverified";
}
