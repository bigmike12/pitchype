// Data access for submissions: proof of work and the business's review.
//
// Every change goes through a database function that checks the caller and
// takes the locks (the create_submissions and auto_release migrations), called
// with the signed-in person's session. The daily job's functions act for no
// one person, so they use the secret-key client and are service_role-only in
// SQL. Reads go through the session too, so row level security decides what a
// person sees; only then are the screenshots that came back signed.

import { reportedWork, type Metrics } from "@/lib/checkpoints";
import {
  deleteProofObjects,
  mediaVideoUrls,
  proofFileUrls,
} from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

import { refused, type Result } from "./refusal";

// The generated types don't model SQL nulls for function arguments.
const nullable = <T>(value: T | null) => value as T;

// The person's own actions ------------------------------------------------------------------------

/**
 * The creator submits proof of work: a note, links and screenshots already
 * stored and registered (`fileIds`, in upload order). Returns the new
 * submission's id.
 */
export async function submitWork(
  engagementId: string,
  note: string | null,
  links: string[],
  fileIds: string[],
  /** What a campaign's final requirements ask for; left out, the four-argument form is called. */
  final?: {
    metrics: Metrics | null;
    capturedOn: string | null;
    report: string | null;
  },
): Promise<Result<string>> {
  const supabase = await createSessionClient();
  const { data, error } = final
    ? await supabase.rpc("submit_work", {
        engagement: engagementId,
        note: nullable<string>(note),
        links,
        file_ids: fileIds,
        metrics: nullable<Json>(final.metrics),
        captured_on: nullable<string>(final.capturedOn),
        report: nullable<string>(final.report),
      })
    : await supabase.rpc("submit_work", {
        engagement: engagementId,
        note: nullable<string>(note),
        links,
        file_ids: fileIds,
      });
  if (error) return refused(error, "submit work");
  return { ok: true, value: data };
}

/**
 * The business accepts the work and releases escrow. `auto_released` means
 * the review time had already passed, so the work was released instead.
 */
export async function acceptSubmission(
  engagementId: string,
): Promise<Result<"accepted" | "auto_released">> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("accept_submission", {
    engagement: engagementId,
  });
  if (error) return refused(error, "accept submission");
  return {
    ok: true,
    value: data === "auto_released" ? "auto_released" : "accepted",
  };
}

/**
 * The business denies the work with 1 to 5 reasons. `review_closed` means the
 * review time had already passed, so the work was released and the denial
 * not recorded.
 */
export async function denySubmission(
  engagementId: string,
  reasons: string[],
): Promise<Result<"denied" | "review_closed">> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("deny_submission", {
    engagement: engagementId,
    reasons,
  });
  if (error) return refused(error, "deny submission");
  return {
    ok: true,
    value: data === "review_closed" ? "review_closed" : "denied",
  };
}

/** The creator withdraws after starting; settled as the creator at fault. */
export async function withdrawFromEngagement(
  engagementId: string,
): Promise<Result<null>> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("withdraw_from_engagement", {
    engagement: engagementId,
  });
  if (error) return refused(error, "withdraw from engagement");
  return { ok: true, value: null };
}

// Reads ---------------------------------------------------------------------------------------------------

export type SubmissionStatus =
  "pending_review" | "accepted" | "denied" | "auto_accepted";

export type SubmissionView = {
  id: string;
  round: number;
  status: SubmissionStatus;
  note: string | null;
  links: string[];
  /** Screenshots: signed, valid for 10 minutes, in the order they were uploaded. */
  files: { url: string }[];
  /** The creator's video: playable links, `removed` once the 90 days have passed, or none. */
  video:
    | { id: string; view: string; download: string; bytes: number }
    | { removed: true }
    | null;
  createdAt: string;
  reviewDeadlineAt: string;
  decidedAt: string | null;
  denialReasons: string[];
  /** The creator's own figures and report, when the campaign asked for them. */
  metrics: Metrics | null;
  capturedOn: string | null;
  report: string | null;
};

/** One submission's video as the page shows it: playable, removed, or none. */
function videoOf(
  file:
    | { id: string; path: string; bytes: number; removed_at: string | null }
    | undefined,
  links: Map<string, { view: string; download: string }>,
): SubmissionView["video"] {
  if (!file) return null;
  if (file.removed_at !== null) return { removed: true };
  const signed = links.get(file.path);
  // A video that can't be signed just now shows as nothing rather than as removed.
  return signed ? { id: file.id, ...signed, bytes: file.bytes } : null;
}

/** A hire's submissions, oldest round first, for either side or an admin. */
export async function listSubmissions(
  engagementId: string,
): Promise<SubmissionView[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("submissions")
    .select(
      "id, round, status, note, links, created_at, review_deadline_at, decided_at, denial_reasons, metrics, captured_on, report, proof_files (id, path, created_at, content_type, bytes, removed_at)",
    )
    .eq("engagement_id", engagementId)
    .order("round", { ascending: true })
    .order("created_at", { ascending: true, referencedTable: "proof_files" });
  if (error) throw new Error(`submissions lookup failed (${error.code})`);

  const isVideo = (file: { content_type: string }) =>
    file.content_type.startsWith("video/");
  const urls = await proofFileUrls(
    data.flatMap((row) =>
      row.proof_files.filter((file) => !isVideo(file)).map((file) => file.path),
    ),
  );
  const videos = await mediaVideoUrls(
    "proof",
    data.flatMap((row) =>
      row.proof_files
        .filter((file) => isVideo(file) && file.removed_at === null)
        .map((file) => ({
          path: file.path,
          downloadName: `round-${row.round}-video${file.content_type === "video/quicktime" ? ".mov" : ".mp4"}`,
        })),
    ),
  );
  return data.map((row) => ({
    id: row.id,
    round: row.round,
    status: row.status as SubmissionStatus,
    note: row.note,
    links: row.links,
    files: row.proof_files.flatMap((file) => {
      const url = isVideo(file) ? undefined : urls.get(file.path);
      return url ? [{ url }] : [];
    }),
    video: videoOf(row.proof_files.find(isVideo), videos),
    createdAt: row.created_at,
    reviewDeadlineAt: row.review_deadline_at,
    decidedAt: row.decided_at,
    denialReasons: row.denial_reasons ?? [],
    ...reportedWork(row),
  }));
}

// The daily job ------------------------------------------------------------------------------

/**
 * Releases submitted work past its review deadline: how many hires were
 * released, and how many couldn't be (each rolled back on its own and
 * retried by the next run).
 */
export async function releaseOverdueSubmissions(): Promise<{
  released: number;
  failed: number;
}> {
  const { data, error } = await createAdminClient().rpc(
    "release_overdue_submissions",
  );
  if (error) throw new Error(`auto-release failed (${error.code})`);
  const row = data?.[0];
  if (!row) throw new Error("auto-release returned no counts");
  return { released: row.released, failed: row.failed };
}

/** Sends the 3-day and 1-day review reminders that are due; returns how many. */
export async function sendReviewReminders(): Promise<number> {
  const { data, error } = await createAdminClient().rpc(
    "send_review_reminders",
  );
  if (error) throw new Error(`review reminders failed (${error.code})`);
  return data;
}

/**
 * Deletes the rows of proof files never attached within a day and returns
 * their paths in the work-proof bucket.
 */
export async function deleteOrphanProofFiles(): Promise<string[]> {
  const { data, error } = await createAdminClient().rpc(
    "delete_orphan_proof_files",
  );
  if (error) throw new Error(`orphan proof files failed (${error.code})`);
  return data ?? [];
}

/**
 * An admin removes a creator's submission video, with a reason both people on
 * the hire see. The row stays, marked removed (remove_proof_video_as_admin(),
 * which also records the moderation event and sends the notices); the stored
 * object is deleted afterwards. If that fails the leftover is logged (a count
 * only): the video is already unreachable. "gone" when it was already removed.
 */
export async function removeSubmissionVideo(
  fileId: string,
  reason: string,
): Promise<"ok" | "gone"> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("remove_proof_video_as_admin", {
    file: fileId,
    reason,
  });
  if (error?.code === "P0002") return "gone";
  if (error) throw new Error(`video removal failed (${error.code})`);
  if (!data) return "gone";
  try {
    await deleteProofObjects([data]);
  } catch {
    console.error("proof video delete failed for 1");
  }
  return "ok";
}
