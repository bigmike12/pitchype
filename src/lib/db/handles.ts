// Handle availability and reservations (migration 20261207100000). The
// database decides; src/lib/handles.ts only checks the shape first.

import type { HandleAvailability } from "@/lib/handles";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAnonServerClient } from "@/lib/supabase/server";

const AVAILABILITY = new Set<string>([
  "available",
  "taken",
  "reserved",
  "invalid",
]);

function asAvailability(value: unknown): HandleAvailability {
  if (typeof value === "string" && AVAILABILITY.has(value)) {
    return value as HandleAvailability;
  }
  throw new Error("handle availability returned an unknown answer");
}

/** What the sign-up form, the claim page and the editor show while someone types. */
export async function checkHandleAvailability(
  handle: string,
): Promise<HandleAvailability> {
  const { data, error } = await createAnonServerClient().rpc(
    "handle_availability",
    { h: handle },
  );
  if (error) throw new Error(`handle availability failed (${error.code})`);
  return asAvailability(data);
}

/**
 * Holds a handle for a sign-up's email for 7 days; the profile takes it when
 * onboarding creates the row. Service role: nobody may reserve directly.
 */
export async function reserveHandle(
  handle: string,
  email: string,
): Promise<"reserved" | HandleAvailability> {
  const { data, error } = await createAdminClient().rpc("reserve_handle", {
    h: handle,
    for_email: email,
  });
  if (error) throw new Error(`handle reservation failed (${error.code})`);
  return data === "reserved" ? "reserved" : asAvailability(data);
}
