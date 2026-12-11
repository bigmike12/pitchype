// Data access for reading the figures of posts submitted on a hire (migration
// 20261211100200). Every function here is the service role, acting for no one
// person, so every id must come from our own rows or from an action the
// database has already checked, never straight from a request.

import type { PostSnapshot } from "@/lib/social-posts";
import { createAdminClient } from "@/lib/supabase/admin";

import { refused, type Result } from "./refusal";

const RUNNING = ["in_progress", "submitted", "denied"] as const;
// The API returns at most 1,000 rows at once.
const PAGE = 1000;
// Keeps the list of creators inside the length of a URL.
const CREATORS_PER_QUERY = 100;

/** The links on a hire's submissions and checkpoint evidence, each once. */
export async function hireLinks(engagementId: string): Promise<string[]> {
  const { data, error } = await createAdminClient().rpc("hire_post_links", {
    hire: engagementId,
  });
  if (error) throw new Error(`hire post links failed (${error.code})`);
  return data;
}

export async function hireCreator(
  engagementId: string,
): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from("engagements")
    .select("creator_id")
    .eq("id", engagementId)
    .maybeSingle();
  if (error) throw new Error(`hire creator failed (${error.code})`);
  return data?.creator_id ?? null;
}

/**
 * Writes one reading per post. Refused with no_connection or engagement_locked
 * when either changed while TikTok was answering.
 */
export async function recordPostSnapshots(
  engagementId: string,
  rows: PostSnapshot[],
): Promise<Result<void>> {
  const { error } = await createAdminClient().rpc("record_post_snapshots", {
    hire: engagementId,
    rows,
  });
  if (error) return refused(error, "record post snapshots");
  return { ok: true, value: undefined };
}

/** Running hires whose creator has a working TikTok connection. */
export async function hiresDueForPostReads(): Promise<string[]> {
  const admin = createAdminClient();

  const creators: string[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from("social_connections")
      .select("user_id")
      .eq("platform", "tiktok")
      .eq("status", "connected")
      .order("user_id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`connected creators failed (${error.code})`);
    creators.push(...data.map((row) => row.user_id));
    if (data.length < PAGE) break;
  }

  const hires: string[] = [];
  for (let start = 0; start < creators.length; start += CREATORS_PER_QUERY) {
    const some = creators.slice(start, start + CREATORS_PER_QUERY);
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await admin
        .from("engagements")
        .select("id")
        .in("status", RUNNING)
        .in("creator_id", some)
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) throw new Error(`hires due failed (${error.code})`);
      hires.push(...data.map((row) => row.id));
      if (data.length < PAGE) break;
    }
  }
  return hires;
}
