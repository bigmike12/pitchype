// Data access for handle verification. Requests are only written by database
// functions, which make the codes and check who may do what (creators ask and
// submit; admins verify or reject). See the create_creator_directory migration.

import type { Platform, VerificationRequest } from "@/lib/creator-profile";
import { createSessionClient } from "@/lib/supabase/server";

export async function listOwnVerificationRequests(
  userId: string,
): Promise<VerificationRequest[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("verification_requests")
    .select(
      "id, platform, handle, code, status, submitted_at, expires_at, created_at, reviewed_at, follower_count_seen, rejection_reason, source",
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(`verification lookup failed (${error.code})`);
  return data.map((r) => ({
    id: r.id,
    platform: r.platform,
    handle: r.handle,
    code: r.code,
    status: r.status,
    submittedAt: r.submitted_at,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
    reviewedAt: r.reviewed_at,
    followerCountSeen: r.follower_count_seen,
    rejectionReason: r.rejection_reason,
    source: r.source === "connected" ? "connected" : "bio_code",
  }));
}

/** Issues a fresh code for one of the signed-in creator's saved platforms. */
export async function requestVerification(platform: Platform): Promise<void> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("request_handle_verification", {
    target_platform: platform,
  });
  if (error) throw new Error(`verification request failed (${error.code})`);
}

/** "expired" when the code ran out (or was replaced) before they submitted. */
export async function submitVerification(
  requestId: string,
): Promise<"submitted" | "expired"> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("submit_handle_verification", {
    request_id: requestId,
  });
  if (!error) return "submitted";
  if (error.code === "P0002") return "expired";
  throw new Error(`verification submit failed (${error.code})`);
}

// Admins -------------------------------------------------------------------------------

export type VerificationQueueItem = {
  id: string;
  platform: Platform;
  handle: string;
  code: string;
  submittedAt: string;
  creator: { displayName: string; slug: string | null };
  /**
   * Another account that holds this handle's badge today. `connected` is true
   * when they earned it by connecting the account: an approval is refused then
   * (20261213300000), so the admin sees why and what to do instead.
   */
  verifiedElsewhere: {
    displayName: string;
    slug: string | null;
    connected: boolean;
  } | null;
  /** An admin corrected this creator's connected verification of this handle and it still stands. */
  correctionInForce: boolean;
};

/** Requests waiting for an admin, oldest first. Admins only (RLS). */
export async function listVerificationQueue(): Promise<
  VerificationQueueItem[]
> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("verification_requests")
    .select(
      "id, user_id, platform, handle, code, submitted_at, influencer_profiles (display_name, slug)",
    )
    .eq("status", "pending")
    .not("submitted_at", "is", null)
    .order("submitted_at")
    .limit(200);
  if (error) throw new Error(`verification queue failed (${error.code})`);
  if (data.length === 0) return [];

  const badges = await supabase
    .from("verification_requests")
    .select(
      "user_id, platform, handle, source, influencer_profiles (display_name, slug)",
    )
    .eq("status", "verified")
    .in(
      "handle",
      data.map((r) => r.handle),
    );
  if (badges.error) {
    throw new Error(`verified handles lookup failed (${badges.error.code})`);
  }

  const corrections = await supabase
    .from("verification_requests")
    .select("user_id, platform, handle")
    .not("corrected_at", "is", null)
    .is("correction_lifted_at", null)
    .in(
      "handle",
      data.map((r) => r.handle),
    );
  if (corrections.error) {
    throw new Error(`corrections lookup failed (${corrections.error.code})`);
  }

  return data.map((r) => {
    const other = badges.data.find(
      (b) =>
        b.platform === r.platform &&
        b.handle === r.handle &&
        b.user_id !== r.user_id,
    );
    return {
      id: r.id,
      platform: r.platform,
      handle: r.handle,
      code: r.code,
      submittedAt: r.submitted_at ?? "",
      creator: {
        displayName: r.influencer_profiles?.display_name ?? "Unknown creator",
        slug: r.influencer_profiles?.slug ?? null,
      },
      correctionInForce: corrections.data.some(
        (c) =>
          c.user_id === r.user_id &&
          c.platform === r.platform &&
          c.handle === r.handle,
      ),
      verifiedElsewhere: other
        ? {
            displayName:
              other.influencer_profiles?.display_name ?? "Unknown creator",
            slug: other.influencer_profiles?.slug ?? null,
            connected: other.source === "connected",
          }
        : null,
    };
  });
}

/**
 * done: saved. not_waiting: someone else reviewed it first, or the creator
 * changed the handle. not_verified and invalid_figures come only with recent
 * views: the handle wasn't the creator's verified one when the check was
 * written, or the database refused the figures. held_by_connection: another
 * creator verified this handle by connecting their account, and an approval
 * never takes that badge (owner's decision 2026-12-13). correction_in_force:
 * an admin corrected this creator's connected verification of the handle and
 * hasn't lifted it, so a bio code can't undo it. Every outcome but
 * done saves nothing, not even the verification (it's one transaction).
 */
export type ReviewOutcome =
  | "done"
  | "not_waiting"
  | "not_verified"
  | "invalid_figures"
  | "held_by_connection"
  | "correction_in_force";

export async function reviewVerification(
  requestId: string,
  decision:
    | { approve: true; followerCount: number; recentViews?: number[] }
    | { approve: false; reason: string },
): Promise<ReviewOutcome> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("review_handle_verification", {
    request_id: requestId,
    approve: decision.approve,
    follower_count: decision.approve ? decision.followerCount : undefined,
    // No views (or none typed) means no check: the views are optional so
    // verifying isn't slowed down.
    recent_views:
      decision.approve && decision.recentViews?.length
        ? decision.recentViews
        : undefined,
    reject_reason: decision.approve ? undefined : decision.reason,
  });
  if (!error) return "done";
  if (error.code === "P0002") return "not_waiting";
  if (error.code === "P0001" && error.message === "not_verified") {
    return "not_verified";
  }
  if (error.code === "22023") return "invalid_figures";
  // The message is the database's own refusal. 23505 is the same refusal from
  // the one-verified-owner-per-handle index, when a connection lands between
  // the check and the approval.
  if (error.code === "P0001" && error.message === "correction_in_force") {
    return "correction_in_force";
  }
  if (
    (error.code === "P0001" && error.message === "held_by_connection") ||
    error.code === "23505"
  ) {
    return "held_by_connection";
  }
  throw new Error(`verification review failed (${error.code})`);
}

// Correcting a connected verification ----------------------------------------------------

/** One correction in force: the creator can't verify this handle by connecting. */
export type ConnectionCorrection = {
  requestId: string;
  creator: { userId: string; displayName: string; slug: string | null };
  platform: Platform;
  handle: string;
  reason: string;
  correctedAt: string;
};

/** Corrections not yet lifted, newest first. Admins only. */
export async function listConnectionCorrections(): Promise<
  ConnectionCorrection[]
> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("list_connection_corrections");
  if (error) throw new Error(`connection corrections failed (${error.code})`);
  return data.map((row) => ({
    requestId: row.request_id,
    creator: {
      userId: row.user_id,
      displayName: row.display_name,
      slug: row.slug ?? null,
    },
    platform: row.platform,
    handle: row.handle,
    reason: row.reason,
    correctedAt: row.corrected_at,
  }));
}

/**
 * done: the verification is revoked and the creator told. not_found: it is no
 * longer a standing connected verification (someone else got there first). The
 * reason is checked by the caller (2 to 200 characters), so a database refusal
 * of it is a failure.
 */
export async function correctConnectedVerification(
  requestId: string,
  reason: string,
): Promise<"done" | "not_found"> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("correct_connected_verification", {
    request_id: requestId,
    reason,
  });
  if (!error) return "done";
  if (error.code === "P0002") return "not_found";
  throw new Error(`correct connected verification failed (${error.code})`);
}

/** done, or not_found when it was already lifted. Same reason rule. */
export async function liftConnectionCorrection(
  requestId: string,
  reason: string,
): Promise<"done" | "not_found"> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("lift_connection_correction", {
    request_id: requestId,
    reason,
  });
  if (!error) return "done";
  if (error.code === "P0002") return "not_found";
  throw new Error(`lift connection correction failed (${error.code})`);
}
