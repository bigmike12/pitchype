// Scans of the links on a campaign (migration 20261219100100). The server
// scans just before a campaign is sent (src/lib/url-scan.ts) and records clean
// or unsafe answers with the secret-key client; admins read them under RLS to
// see what each link in the review queue was told.

import "server-only";

import { scanUrl } from "@/lib/url-scan";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";

async function attachedLinkUrls(campaignIds: string[]) {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("campaign_links")
    .select("campaign_id, url")
    .in("campaign_id", campaignIds);
  if (error) throw new Error(`campaign links read failed (${error.code})`);
  return data;
}

/** Scans every link on a draft campaign and records what was found. */
export async function scanCampaignLinks(
  campaignId: string,
  destinationUrl: string | null,
): Promise<void> {
  const attached = await attachedLinkUrls([campaignId]);
  const urls = [
    ...new Set([
      ...(destinationUrl ? [destinationUrl] : []),
      ...attached.map((l) => l.url),
    ]),
  ];
  const admin = createAdminClient();
  await Promise.all(
    urls.map(async (url) => {
      const result = await scanUrl(url);
      if (result.verdict === "unscanned") return;
      const { error } = await admin.rpc("record_link_scan", {
        scanned_url: url,
        answer: result.verdict,
        found: result.verdict === "unsafe" ? result.threats : [],
        by_provider: result.providers.join("+"),
      });
      if (error) throw new Error(`link scan record failed (${error.code})`);
    }),
  );
}

export type LinkCheck = {
  url: string;
  state: "clean" | "unsafe" | "not scanned";
  threats: string[];
};

/** For the admin queue: each campaign's links and what the scanner said. */
export async function linkChecksFor(
  campaigns: { id: string; destinationUrl: string | null }[],
): Promise<Map<string, LinkCheck[]>> {
  const result = new Map<string, LinkCheck[]>();
  if (campaigns.length === 0) return result;
  const attached = await attachedLinkUrls(campaigns.map((c) => c.id));
  const urlsOf = new Map<string, string[]>();
  for (const c of campaigns) {
    urlsOf.set(c.id, c.destinationUrl ? [c.destinationUrl] : []);
  }
  for (const l of attached) urlsOf.get(l.campaign_id)?.push(l.url);

  const all = [...new Set([...urlsOf.values()].flat())];
  if (all.length === 0) return result;
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("link_scans")
    .select("url, verdict, threats")
    .in("url", all);
  if (error) throw new Error(`link scans read failed (${error.code})`);
  const scanned = new Map(data.map((s) => [s.url, s]));

  for (const [id, urls] of urlsOf) {
    if (urls.length === 0) continue;
    result.set(
      id,
      [...new Set(urls)].map((url) => {
        const s = scanned.get(url);
        return {
          url,
          state:
            s?.verdict === "clean" || s?.verdict === "unsafe"
              ? s.verdict
              : "not scanned",
          threats: s?.threats ?? [],
        };
      }),
    );
  }
  return result;
}
