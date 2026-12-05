import { getSignedInUser } from "@/lib/auth";
import { ADMIN_HYPES_PAGE_SIZE, listAdminHypes } from "@/lib/db/hypes";
import {
  hypePeriod,
  hypesToCsv,
  parseHypeFilter,
  type AdminHypeRow,
} from "@/lib/hype-admin";
import { lagosDateStamp } from "@/lib/ledger-filter";

// The filtered Hypes as a CSV file, with the same filters as the page.
// Admins only: the check is here, and admin_list_hypes refuses anyone else
// again. Never the fan's email.

const MAX_PAGES = 100; // 5,000 Hypes

export async function GET(request: Request) {
  const user = await getSignedInUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  if (user.role !== "admin")
    return new Response("Not allowed.", { status: 403 });

  const now = new Date();
  const filter = parseHypeFilter(
    Object.fromEntries(new URL(request.url).searchParams),
    now,
  );
  const period = hypePeriod(filter);

  const rows: AdminHypeRow[] = [];
  let truncated = false;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const result = await listAdminHypes(filter, period, page);
    rows.push(...result.rows);
    if (
      rows.length >= result.total ||
      result.rows.length < ADMIN_HYPES_PAGE_SIZE
    )
      break;
    if (page === MAX_PAGES) truncated = true;
  }

  const headers: Record<string, string> = {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="pitchype-hypes-${lagosDateStamp(now)}.csv"`,
    "cache-control": "no-store",
  };
  if (truncated) headers["x-export-truncated"] = "true";
  return new Response(hypesToCsv(rows), { headers });
}
