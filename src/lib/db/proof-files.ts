// Records a screenshot that the server has just stored (lib/storage.ts), so
// that submitting work or a dispute statement can attach it. Its own file so
// storage.ts can register files without importing the code that reads them
// back through storage.

import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Registers an uploaded proof file for its owner and returns its id.
 * Secret-key client (register_proof_file is service_role-only), so the CALLER
 * passes the signed-in person's own id from requireUser(), never one from the
 * request. The database refuses a path outside `<owner id>/`.
 */
export async function registerProofFile(
  ownerId: string,
  path: string,
  bytes: number,
): Promise<string> {
  const { data, error } = await createAdminClient().rpc("register_proof_file", {
    owner: ownerId,
    path,
    content_type: "image/webp",
    bytes,
  });
  if (error) throw new Error(`proof file registration failed (${error.code})`);
  return data;
}

// Videos (migration 20261222100100): a creator's submission video is
// registered before the browser uploads it, checked, then made ready. All
// secret-key calls, so the CALLER passes the signed-in person's own id.

/**
 * Registers a video about to be uploaded and returns its id, or
 * "too_many_uploads" when the person already has 3 loose ones.
 */
export async function registerProofVideo(
  ownerId: string,
  path: string,
  bytes: number,
): Promise<string | "too_many_uploads"> {
  const { data, error } = await createAdminClient().rpc("register_proof_video", {
    owner: ownerId,
    path,
    bytes,
  });
  if (error?.message === "too_many_uploads") return "too_many_uploads";
  if (error) throw new Error(`proof video registration failed (${error.code})`);
  return data;
}

/** A person's own video: waiting for its checks, or ready. */
export type OwnProofVideo = {
  state: "uploading" | "ready";
  path: string;
  /** What the browser declared while uploading; the stored size once ready. */
  bytes: number;
  contentType: string;
};

/** The video with this id if it is the person's own and not attached or removed, else null. */
export async function findOwnProofVideo(
  fileId: string,
  ownerId: string,
): Promise<OwnProofVideo | null> {
  const { data, error } = await createAdminClient()
    .from("proof_files")
    .select("state, path, bytes, content_type")
    .eq("id", fileId)
    .eq("owner_id", ownerId)
    .like("content_type", "video/%")
    .is("removed_at", null)
    .is("submission_id", null)
    .maybeSingle();
  if (error) throw new Error(`proof video lookup failed (${error.code})`);
  if (!data) return null;
  return {
    state: data.state === "ready" ? "ready" : "uploading",
    path: data.path,
    bytes: data.bytes,
    contentType: data.content_type,
  };
}

/** Marks a checked video ready under its final path. False when no upload of that person's was waiting. */
export async function finishProofVideo(
  fileId: string,
  ownerId: string,
  path: string,
  bytes: number,
  contentType: string,
): Promise<boolean> {
  const { error } = await createAdminClient().rpc("finish_proof_video", {
    file_id: fileId,
    owner: ownerId,
    path,
    bytes,
    content_type: contentType,
  });
  if (error?.code === "P0002") return false;
  if (error) throw new Error(`proof video finish failed (${error.code})`);
  return true;
}

/** Removes an upload that couldn't be finished; returns its path so the caller can delete the object, or null. */
export async function discardProofUpload(
  fileId: string,
  ownerId: string,
): Promise<string | null> {
  const { data, error } = await createAdminClient().rpc("discard_proof_upload", {
    file_id: fileId,
    owner: ownerId,
  });
  if (error) throw new Error(`proof upload discard failed (${error.code})`);
  return data;
}
