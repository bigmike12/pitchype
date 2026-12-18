// Data access for the figures of posts submitted on a hire (migrations
// 20261211100200, 20261211100500 and 20261212100000). hirePostFigures() reads through the session, so the database
// gives a person only their own hires. Everything else here is the service
// role, acting for no one person, so every id must come from our own rows or
// from an action the database has already checked, never straight from a
// request.

import type { PostReading } from "@/lib/post-readings";
import type { PostSnapshot } from "@/lib/social-posts";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";

import { refused, type Result } from "./refusal";

const RUNNING = ["in_progress", "submitted", "denied"] as const;
// The API returns at most 1,000 rows at once.
const PAGE = 1000;
// Keeps the list of creators inside the length of a URL.
const CREATORS_PER_QUERY = 100;

/**
 * The latest reading of each post still found, by hire. For the two people on a hire and
 * admins; anyone else's hire has none. Read a page at a time, so the API's row
 * cap can't cut a big campaign short.
 */
export async function hirePostFigures(
  engagementIds: string[],
): Promise<Map<string, PostReading[]>> {
  const supabase = await createSessionClient();
  const byHire = new Map<string, PostReading[]>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .rpc("hire_post_figures", { hires: engagementIds })
      .order("engagement_id")
      .order("platform")
      .order("post_id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`hire post figures failed (${error.code})`);
    for (const row of data) {
      const { platform, views, likes, comments, shares } = row;
      // Only found posts come back, and the database gives those their views;
      // the column types can't say so. The other counts may be hidden (null).
      // Only connected platforms have readings; the enum is wider than that.
      if (views === null) continue;
      if (
        platform !== "tiktok" &&
        platform !== "youtube" &&
        platform !== "instagram"
      ) {
        continue;
      }
      const readings = byHire.get(row.engagement_id) ?? [];
      readings.push({
        platform,
        postId: row.post_id,
        url: row.url,
        views,
        likes,
        comments,
        shares,
        readAt: row.read_at,
      });
      byHire.set(row.engagement_id, readings);
    }
    if (data.length < PAGE) break;
  }
  return byHire;
}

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
 * Writes one row per post: its figures, or that it was not found. Refused with
 * no_connection or engagement_locked when either changed while the platform was
 * answering.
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

/** Running hires whose creator has a working connection on any platform. */
export async function hiresDueForPostReads(): Promise<string[]> {
  const admin = createAdminClient();

  // A creator connected on two platforms has two rows.
  const connected = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from("social_connections")
      .select("user_id")
      .eq("status", "connected")
      .order("user_id")
      .order("platform")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`connected creators failed (${error.code})`);
    for (const row of data) connected.add(row.user_id);
    if (data.length < PAGE) break;
  }
  const creators = [...connected];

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
