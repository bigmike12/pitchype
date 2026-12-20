import { UgcResults } from "@/components/ugc/ugc-results";
import { SectionCard } from "@/components/ui/section-card";
import { getUgcSummary, listUgcHireRows } from "@/lib/db/ugc";

/**
 * A UGC campaign's results, loaded on its own so the rest of the page doesn't
 * wait for it. Nothing is drawn until a hire has been paid for.
 */
export async function UgcResultsSection({
  campaignId,
  deliverablesPerCreator,
}: {
  campaignId: string;
  deliverablesPerCreator: number;
}) {
  const [summary, rows] = await Promise.all([
    getUgcSummary(campaignId),
    listUgcHireRows(campaignId),
  ]);
  if (!summary || summary.paid === 0) return null;
  return (
    <SectionCard
      id="ugc-results-title"
      title="How your creators are doing"
      className="mt-6"
    >
      <UgcResults
        summary={summary}
        rows={rows}
        deliverablesPerCreator={deliverablesPerCreator}
      />
    </SectionCard>
  );
}
