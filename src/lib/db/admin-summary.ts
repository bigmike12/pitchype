// What the admins' morning summary reads. The job has no signed-in admin, so
// both reads use the service role: the counts through a function only it may
// call (20261224100000_admin_waiting_summary.sql).

import type { AdminQueue, QueueWaiting } from "@/lib/admin-summary";
import { createAdminClient } from "@/lib/supabase/admin";

export async function getAdminWaiting(): Promise<QueueWaiting[]> {
  const { data, error } = await createAdminClient().rpc(
    "admin_waiting_summary",
  );
  if (error) throw new Error(`admin waiting summary failed (${error.code})`);
  return (data ?? []).map((row) => ({
    // The function returns these seven names and no others.
    queue: row.queue as AdminQueue,
    waiting: row.waiting,
    oldest: row.oldest ? new Date(row.oldest) : null,
  }));
}

export async function listAdminRecipients(): Promise<
  { id: string; email: string }[]
> {
  const { data, error } = await createAdminClient()
    .from("users")
    .select("id, email")
    .eq("role", "admin");
  if (error) throw new Error(`admin recipients failed (${error.code})`);
  return data ?? [];
}
