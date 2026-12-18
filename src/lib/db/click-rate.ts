// Data access for clicks per 1,000 followers. The database function gates
// the answer: businesses and admins only, anyone else gets no rows. This is
// the only caller of creator_click_rates() (CLAUDE.md §2a).

import "server-only";

import type { ClickRate } from "@/lib/click-rate";
import { createSessionClient } from "@/lib/supabase/server";

/**
 * Each creator's click rate, by user id, for a directory page or a
 * campaign's applicants. Creators with no settled pay-per-click hires are
 * absent from the map.
 */
export async function creatorClickRates(
  creatorIds: string[],
): Promise<Map<string, ClickRate>> {
  const rates = new Map<string, ClickRate>();
  if (creatorIds.length === 0) return rates;
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("creator_click_rates", {
    creators: creatorIds,
  });
  if (error) throw new Error(`creator click rates failed (${error.code})`);
  for (const row of data) {
    rates.set(row.user_id, {
      clicks: Number(row.clicks),
      hires: Number(row.hires),
      followers: Number(row.followers),
      rateTenths: row.rate_tenths === null ? null : Number(row.rate_tenths),
    });
  }
  return rates;
}
