// Data access for admin alerts (supabase/migrations/20261218100000_create_admin_alerts.sql).
// The server raises an alert through a service-role-only function; admins read
// the table (row level security) and resolve through a function that checks
// the role again. An alert changes no money and no status.

import type { AlertKind } from "@/lib/admin-alerts";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";

import { refused, type Result } from "./refusal";

export type AdminAlert = {
  id: string;
  kind: string;
  reference: string;
  detail: string;
  createdAt: string;
  resolvedAt: string | null;
  resolutionNote: string | null;
};

const COLUMNS =
  "id, kind, reference, detail, created_at, resolved_at, resolution_note";

type Row = {
  id: string;
  kind: string;
  reference: string;
  detail: string;
  created_at: string;
  resolved_at: string | null;
  resolution_note: string | null;
};

function toAlert(row: Row): AdminAlert {
  return {
    id: row.id,
    kind: row.kind,
    reference: row.reference,
    detail: row.detail,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
    resolutionNote: row.resolution_note,
  };
}

/**
 * Raises an alert for the admins. A repeat of one that is still open does
 * nothing, so webhook retries and the return page can all call it. Throws if
 * the database can't be reached; callers on a payment's path catch that.
 */
export async function raiseAdminAlert(
  kind: AlertKind,
  reference: string,
  detail: string,
): Promise<void> {
  const { error } = await createAdminClient().rpc("raise_admin_alert", {
    kind,
    reference,
    detail,
  });
  if (error) throw new Error(`raise admin alert failed (${error.code})`);
}

/** Open alerts, oldest first: the longest-waiting one is the one to read first. */
export async function listOpenAlerts(): Promise<AdminAlert[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("admin_alerts")
    .select(COLUMNS)
    .is("resolved_at", null)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw new Error(`admin alerts failed (${error.code})`);
  return (data ?? []).map(toAlert);
}

/** The latest resolved alerts, newest first: what was looked at, and what was found. */
export async function listResolvedAlerts(limit = 20): Promise<AdminAlert[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("admin_alerts")
    .select(COLUMNS)
    .not("resolved_at", "is", null)
    .order("resolved_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`resolved admin alerts failed (${error.code})`);
  return (data ?? []).map(toAlert);
}

/** Exact count of open alerts, for the sidebar badge and the overview. */
export async function countOpenAlerts(): Promise<number> {
  const supabase = await createSessionClient();
  const { count, error } = await supabase
    .from("admin_alerts")
    .select("id", { count: "exact", head: true })
    .is("resolved_at", null);
  if (error) throw new Error(`admin alert count failed (${error.code})`);
  return count ?? 0;
}

export async function resolveAdminAlert(
  id: string,
  note: string,
): Promise<Result<null>> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("resolve_admin_alert", {
    alert_id: id,
    note,
  });
  if (error) return refused(error, "resolve admin alert");
  return { ok: true, value: null };
}
