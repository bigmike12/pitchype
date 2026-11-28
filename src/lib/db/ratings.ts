// Data access for hire ratings (migrations 20261205100000 to 20261205100500).
// Every write goes through a database function that checks the caller and the
// hire; nobody reads the ratings tables directly.

import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The daily job's reveal step: tells each rated person once that a rating
 * they received is visible, for hires revealed by time (one side never
 * rated). Safe to run twice or late (run_rating_reveals()). Returns how many
 * people were told.
 */
export async function runRatingReveals(): Promise<number> {
  const { data, error } = await createAdminClient().rpc("run_rating_reveals");
  if (error) throw new Error(`rating reveals failed (${error.code})`);
  return typeof data === "number" ? data : 0;
}
