// Data access for a campaign's results: what the creators sent in, per hire,
// from checkpoint evidence and final submissions, and what was read from their
// connected accounts. Read through the session, so row level security and
// hire_post_figures() give a business only its own hires.

import { parseMetrics, reportedWork } from "@/lib/checkpoints";
import type { PaidHire } from "@/lib/campaign-results";
import { getFixedPriceClicks } from "@/lib/db/clicks";
import { createSessionClient } from "@/lib/supabase/server";

import { listCampaignApplications } from "./applications";
import { hirePostFigures } from "./social-posts";

/**
 * A campaign's paid hires with everything their creators reported and what was
 * read of their posts, or null for a campaign this person can't see.
 */
export async function listPaidHires(
  campaignId: string,
): Promise<PaidHire[] | null> {
  const applications = await listCampaignApplications(campaignId);
  if (!applications) return null;
  const paid = applications.flatMap((a) =>
    a.engagement?.fundedAt
      ? [{ ...a.engagement, creatorName: a.creator.displayName }]
      : [],
  );
  if (paid.length === 0) return [];

  // Nested under the hire, so the API's row cap can't cut a big campaign short.
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("engagements")
    .select(
      "id, submissions (metrics, captured_on, report, links, created_at), checkpoint_evidence (metrics, captured_on, links, created_at)",
    )
    .in(
      "id",
      paid.map((hire) => hire.id),
    );
  if (error) throw new Error(`campaign results lookup failed (${error.code})`);
  const connected = await hirePostFigures(paid.map((hire) => hire.id));
  // Null for a per-click campaign, which has its own counts (clicks.csv).
  const tracked = await getFixedPriceClicks(campaignId);
  const trackedByHire = new Map(
    (tracked?.creators ?? []).map((c) => [c.engagementId, c]),
  );

  const reports = new Map(
    data.map((row) => [
      row.id,
      [
        ...row.submissions.map((s) => ({
          ...reportedWork(s),
          createdAt: s.created_at,
          links: s.links,
        })),
        ...row.checkpoint_evidence.map((e) => {
          const parsed = parseMetrics(e.metrics);
          return {
            metrics: parsed.ok ? parsed.metrics : null,
            capturedOn: e.captured_on,
            createdAt: e.created_at,
            links: e.links,
          };
        }),
      ],
    ]),
  );

  return paid.map((hire) => ({
    engagementId: hire.id,
    creatorName: hire.creatorName,
    status: hire.status,
    agreedPriceKobo: hire.agreedPriceKobo,
    businessFeeKobo: hire.businessFeeKobo,
    releasedKobo: hire.releasedKobo,
    reports: reports.get(hire.id) ?? [],
    connected: connected.get(hire.id) ?? [],
    trackedClicks: trackedByHire.has(hire.id)
      ? {
          counted: trackedByHire.get(hire.id)!.counted,
          sources: trackedByHire.get(hire.id)!.sources,
        }
      : null,
  }));
}
