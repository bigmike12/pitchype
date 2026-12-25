// Data access for the price per click by niche (migration 20261225100000).
// Businesses and admins read the rows under RLS; only admins change them, and
// the database checks that itself.

import "server-only";

import type { ClickPrice } from "@/lib/campaign";
import { createSessionClient } from "@/lib/supabase/server";

export async function listClickPrices(): Promise<ClickPrice[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("click_prices")
    .select("niche_slug, min_kobo, suggested_kobo");
  if (error) throw new Error(`click prices read failed (${error.code})`);
  return data.map((row) => ({
    niche: row.niche_slug,
    minKobo: row.min_kobo,
    suggestedKobo: row.suggested_kobo,
  }));
}

/** False when the database doesn't accept the amounts or the niche. */
export async function setClickPrice(price: ClickPrice): Promise<boolean> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("set_click_price", {
    // Null is the general price; the generated type doesn't say so.
    niche: price.niche as string,
    new_min_kobo: price.minKobo,
    new_suggested_kobo: price.suggestedKobo,
  });
  if (!error) return true;
  if (error.code === "23514" || error.code === "23503") return false;
  throw new Error(`click price save failed (${error.code})`);
}

/** Puts a niche back on the general price. */
export async function removeClickPrice(niche: string): Promise<void> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("remove_click_price", { niche });
  if (error) throw new Error(`click price remove failed (${error.code})`);
}
