// Data access for notifications.
//
// Rows are written only by database triggers (create_notifications
// migration); people read their own through row level security and mark them
// read through mark_notifications_read().

import type { NotificationRow } from "@/lib/notifications";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

import { pageCount } from "../paging";

import { isObject } from "./json";

const toRow = (r: {
  id: string;
  kind: string;
  data: Json;
  occurred_at: string;
  read_at: string | null;
}): NotificationRow => ({
  id: r.id,
  kind: r.kind,
  data: isObject(r.data) ? r.data : {},
  occurredAt: r.occurred_at,
  readAt: r.read_at,
});

/** The signed-in person's latest notifications and how many are unread. */
export async function listMyNotifications(
  limit = 20,
): Promise<{ items: NotificationRow[]; unread: number }> {
  const supabase = await createSessionClient();
  const [list, count] = await Promise.all([
    supabase
      .from("notifications")
      .select("id, kind, data, occurred_at, read_at")
      .order("occurred_at", { ascending: false })
      .limit(limit),
    supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .is("read_at", null),
  ]);
  if (list.error) throw new Error(`notifications failed (${list.error.code})`);
  if (count.error) throw new Error(`unread count failed (${count.error.code})`);
  return { items: list.data.map(toRow), unread: count.count ?? 0 };
}

/** One of the signed-in person's notifications, or null. */
export async function getMyNotification(
  id: string,
): Promise<NotificationRow | null> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("notifications")
    .select("id, kind, data, occurred_at, read_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`notification failed (${error.code})`);
  return data ? toRow(data) : null;
}

/** Marks the given notifications read, or all of them when ids is null. */
export async function markNotificationsRead(ids: string[] | null) {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("mark_notifications_read", {
    // The generated types don't model SQL nulls for function arguments.
    ids: ids as string[],
  });
  if (error) throw new Error(`mark read failed (${error.code})`);
}

/**
 * One page of the signed-in person's notifications, newest first, for the
 * full /notifications page. `unreadOnly` narrows it to the unread ones. A page
 * past the end shows the last one. Row level security limits every read to
 * the person's own rows, so no id comes from the request.
 */
export async function listMyNotificationsPage(options: {
  page: number;
  pageSize: number;
  unreadOnly: boolean;
}): Promise<{
  items: NotificationRow[];
  page: number;
  pages: number;
  /** Rows under the current filter. */
  total: number;
  all: number;
  unread: number;
}> {
  const supabase = await createSessionClient();
  const [all, unread] = await Promise.all([
    supabase.from("notifications").select("id", { count: "exact", head: true }),
    supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .is("read_at", null),
  ]);
  if (all.error)
    throw new Error(`notifications count failed (${all.error.code})`);
  if (unread.error) {
    throw new Error(`unread count failed (${unread.error.code})`);
  }
  const allCount = all.count ?? 0;
  const unreadCount = unread.count ?? 0;
  const total = options.unreadOnly ? unreadCount : allCount;
  const pages = pageCount(total, options.pageSize);
  const page = Math.min(Math.max(1, options.page), pages);
  const from = (page - 1) * options.pageSize;

  let query = supabase
    .from("notifications")
    .select("id, kind, data, occurred_at, read_at")
    // The id breaks ties, so rows made in the same instant page stably.
    .order("occurred_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + options.pageSize - 1);
  if (options.unreadOnly) query = query.is("read_at", null);
  const list = await query;
  if (list.error) throw new Error(`notifications failed (${list.error.code})`);
  return {
    items: list.data.map(toRow),
    page,
    pages,
    total,
    all: allCount,
    unread: unreadCount,
  };
}

/**
 * The daily job: deletes notifications past their retention (prune_notifications()).
 * Touches nothing but notification rows. Safe to run twice or late. Returns
 * how many it deleted.
 */
export async function pruneNotifications(): Promise<number> {
  const { data, error } = await createAdminClient().rpc("prune_notifications");
  if (error) throw new Error(`prune notifications failed (${error.code})`);
  return typeof data === "number" ? data : 0;
}
