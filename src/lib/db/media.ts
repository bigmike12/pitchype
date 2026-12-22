// Data access for the daily video clean-up (migration 20261222100300). The
// database decides what is due; this file only reads those lists and marks
// the answers. The decisions about order and failures are in
// lib/media-retention.ts.

import { MEDIA_RETENTION_DAYS, MEDIA_WARNING_DAYS } from "@/lib/media";
import {
  runMediaRetention,
  type MediaFileRef,
  type MediaRetentionResult,
} from "@/lib/media-retention";
import { getStore } from "@/lib/object-store-select";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";

type DueRow = { area: string; file_id: string; path: string };

const toRef = (row: DueRow): MediaFileRef => ({
  area: row.area === "campaign" ? "campaign" : "proof",
  fileId: row.file_id,
  path: row.path,
});

/** Runs one retention pass with the real database and storage. */
export function runMediaRetentionNow(): Promise<MediaRetentionResult> {
  const admin = createAdminClient();
  return runMediaRetention({
    listDueForWarning: async () => {
      const { data, error } = await admin.rpc("media_due_for_warning", {
        retention_days: MEDIA_RETENTION_DAYS,
        warning_days: MEDIA_WARNING_DAYS,
      });
      if (error) throw new Error(`media warning list failed (${error.code})`);
      return data.map(toRef);
    },
    markWarned: async (fileIds) => {
      const { data, error } = await admin.rpc("mark_media_warned", {
        file_ids: fileIds,
        retention_days: MEDIA_RETENTION_DAYS,
        warning_days: MEDIA_WARNING_DAYS,
      });
      if (error) throw new Error(`media warning mark failed (${error.code})`);
      return data;
    },
    listDueForDeletion: async () => {
      const { data, error } = await admin.rpc("media_due_for_deletion", {
        retention_days: MEDIA_RETENTION_DAYS,
      });
      if (error) throw new Error(`media deletion list failed (${error.code})`);
      return data.map(toRef);
    },
    // Removing a key that is already gone succeeds in both stores, so a retry
    // after a crash between delete and mark finishes cleanly.
    deleteObject: async (area, path) => {
      await (await getStore()).remove(area, [path]);
    },
    markRemoved: async (fileIds) => {
      const { data, error } = await admin.rpc("mark_media_removed", {
        file_ids: fileIds,
        retention_days: MEDIA_RETENTION_DAYS,
      });
      if (error) throw new Error(`media removal mark failed (${error.code})`);
      return data;
    },
  });
}

// Business logos (migration 20261222100400) ----------------------------------------------------------------------

/**
 * Sets (or, with null, removes) a business's logo path. Returns the path it
 * replaced so the caller can delete that object. Secret-key client: the
 * CALLER passes the signed-in business's own id, never one from a request.
 */
export async function setBusinessLogo(
  ownerId: string,
  path: string | null,
): Promise<string | null> {
  const { data, error } = await createAdminClient().rpc("set_business_logo", {
    owner: ownerId,
    path: path as string, // null removes the logo; the generated type is not nullable
  });
  if (error) throw new Error(`logo save failed (${error.code})`);
  return data;
}

/**
 * The logo paths of these businesses that the signed-in person may see (the
 * business itself, admins, creators). Through the person's own session, so the
 * database decides who gets a row.
 */
export async function readBusinessLogoPaths(
  ownerIds: string[],
): Promise<Map<string, string>> {
  const paths = new Map<string, string>();
  if (ownerIds.length === 0) return paths;
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("business_logo_paths", {
    owners: [...new Set(ownerIds)],
  });
  if (error) throw new Error(`logo read failed (${error.code})`);
  for (const row of data) paths.set(row.owner_id, row.path);
  return paths;
}

/**
 * The logo path of the business behind a campaign. Secret-key client: call it
 * only after the campaign page has been authorised (get_campaign()), never
 * with an id from a request that wasn't.
 */
export async function readCampaignBusinessLogoPath(
  campaignId: string,
): Promise<string | null> {
  const { data, error } = await createAdminClient().rpc(
    "campaign_business_logo_path",
    { campaign: campaignId },
  );
  if (error) throw new Error(`campaign logo read failed (${error.code})`);
  return data;
}
