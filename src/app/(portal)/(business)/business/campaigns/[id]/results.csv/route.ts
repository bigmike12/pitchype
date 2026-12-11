import { getSignedInUser } from "@/lib/auth";
import { campaignResults, resultsToCsv } from "@/lib/campaign-results";
import { listPaidHires } from "@/lib/db/campaign-results";
import { getOwnCampaign } from "@/lib/db/campaigns";
import { lagosDateStamp } from "@/lib/ledger-filter";

// A fixed-price campaign's results as a CSV, for the business that owns it.
// Anyone else's campaign, and a pay-per-click one (see clicks.csv), is a 404.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSignedInUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  if (user.role !== "business") {
    return new Response("Not allowed.", { status: 403 });
  }
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found.", { status: 404 });

  const campaign = await getOwnCampaign(user.id, id);
  if (!campaign || campaign.paymentModel === "per_click") {
    return new Response("Not found.", { status: 404 });
  }
  const hires = await listPaidHires(id);
  if (!hires) return new Response("Not found.", { status: 404 });

  return new Response(resultsToCsv(campaignResults(hires).rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="pitchype-results-${id}-${lagosDateStamp(new Date())}.csv"`,
      "cache-control": "no-store",
    },
  });
}
