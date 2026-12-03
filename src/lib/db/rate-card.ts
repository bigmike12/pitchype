// Rate cards and their requests: the only code that talks to the database
// about them (CLAUDE.md §2a). Rules and sums are in src/lib/rate-card.ts.

import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The daily job's step: marks requests nobody answered in 5 days as lapsed and
 * tells their brands, once each. Returns how many it lapsed. Safe to run twice
 * or late (lapse_rate_requests()).
 */
export async function lapseRateRequests(): Promise<number> {
  const { data, error } = await createAdminClient().rpc("lapse_rate_requests");
  if (error) throw new Error(`rate request lapse failed (${error.code})`);
  return typeof data === "number" ? data : 0;
}
