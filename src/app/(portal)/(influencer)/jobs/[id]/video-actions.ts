"use server";

import { requireRole } from "@/lib/auth";
import {
  discardProofUpload,
  findOwnProofVideo,
  finishProofVideo,
  registerProofVideo,
} from "@/lib/db/proof-files";
import { checkVideoUpload, sniffVideo, videoContentType } from "@/lib/media";
import {
  deleteProofObjects,
  mediaObjectHead,
  mediaObjectSize,
  mediaVideoUploadUrl,
  moveMediaObject,
} from "@/lib/storage";

// A creator's submission video goes from the browser straight to storage on a
// one-time link (a Server Action body is far smaller than 20 MB), then the
// finish action checks its size and its own first bytes and makes it ready.
// It is attached to the work only when the work is sent in
// (submitWorkAction). The owner is always the session's person, never anything
// from the request. Same shape as a business's campaign video
// (business/campaigns/attachment-actions.ts).

type Failure = { ok: false; message: string };

const TOO_MANY_UPLOADS =
  "You have too many videos waiting. Send in your work or remove one first.";
const UPLOAD_FAILED =
  "We couldn’t save that video just now. Please try again in a minute.";
const VIDEO_NOT_FINISHED =
  "Your video didn’t finish uploading. Please choose it again.";
const NOT_A_VIDEO = "That file isn’t an MP4 or MOV video. Try another.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function logFailure(step: string, error: unknown) {
  // The error class only: storage errors can name paths.
  console.error(
    `submission ${step} failed`,
    error instanceof Error ? error.name : "NonError",
  );
}

async function deleteQuietly(paths: string[]) {
  try {
    await deleteProofObjects(paths);
  } catch (error) {
    logFailure("clean-up", error);
  }
}

/** Forgets an upload that can't be finished and deletes whatever arrived. */
async function dropUpload(id: string, ownerId: string) {
  try {
    const path = await discardProofUpload(id, ownerId);
    if (path) await deleteQuietly([path]);
  } catch (error) {
    logFailure("discard", error);
  }
}

/** Registers the video and returns the one-time link the browser PUTs it to. */
export async function startSubmissionVideoAction(
  declaredBytes: number,
): Promise<{ ok: true; id: string; url: string } | Failure> {
  const user = await requireRole("influencer");
  const bytes = Number(declaredBytes);
  const size = checkVideoUpload({ bytes });
  if (!size.ok) return size;
  const path = `${user.id}/incoming-${crypto.randomUUID()}.mp4`;
  let id: string;
  try {
    const registered = await registerProofVideo(user.id, path, bytes);
    if (registered === "too_many_uploads") {
      return { ok: false, message: TOO_MANY_UPLOADS };
    }
    id = registered;
  } catch (error) {
    logFailure("video start", error);
    return { ok: false, message: UPLOAD_FAILED };
  }
  try {
    return {
      ok: true,
      id,
      url: await mediaVideoUploadUrl("proof", path, bytes),
    };
  } catch (error) {
    logFailure("video upload url", error);
    await dropUpload(id, user.id);
    return { ok: false, message: UPLOAD_FAILED };
  }
}

/** Checks the uploaded video (size, then its own bytes) and makes it ready. */
export async function finishSubmissionVideoAction(
  id: string,
): Promise<{ ok: true; id: string; bytes: number } | Failure> {
  const user = await requireRole("influencer");
  if (typeof id !== "string" || !UUID.test(id)) {
    return { ok: false, message: VIDEO_NOT_FINISHED };
  }
  try {
    // Ownership first: an id that isn't this person's video reads nothing.
    const own = await findOwnProofVideo(id, user.id);
    if (!own) return { ok: false, message: VIDEO_NOT_FINISHED };
    if (own.state === "ready") return { ok: true, id, bytes: own.bytes };

    const incomingPath = own.path;
    // Null: the object never arrived. Other storage failures throw into the
    // catch below and leave the upload for another try.
    const stored = await mediaObjectSize("proof", incomingPath);
    if (stored === null) {
      await dropUpload(id, user.id);
      return { ok: false, message: VIDEO_NOT_FINISHED };
    }
    const size = checkVideoUpload({ bytes: stored });
    if (!size.ok || stored !== own.bytes) {
      await dropUpload(id, user.id);
      return {
        ok: false,
        message: size.ok ? VIDEO_NOT_FINISHED : size.message,
      };
    }
    const head = await mediaObjectHead("proof", incomingPath);
    const kind = head ? sniffVideo(head) : null;
    if (kind === null) {
      await dropUpload(id, user.id);
      return { ok: false, message: NOT_A_VIDEO };
    }

    const finalPath = incomingPath.replace("/incoming-", "/");
    await moveMediaObject("proof", incomingPath, finalPath);
    let finished: boolean;
    try {
      finished = await finishProofVideo(
        id,
        user.id,
        finalPath,
        stored,
        videoContentType(kind),
      );
    } catch (error) {
      // The call may have worked and only its answer been lost: take the
      // object back only while the row is still waiting.
      const row = await findOwnProofVideo(id, user.id).catch(() => null);
      if (row?.state === "uploading") await deleteQuietly([finalPath]);
      throw error;
    }
    if (!finished) {
      await deleteQuietly([finalPath]);
      return { ok: false, message: UPLOAD_FAILED };
    }
    return { ok: true, id, bytes: stored };
  } catch (error) {
    logFailure("video finish", error);
    return { ok: false, message: UPLOAD_FAILED };
  }
}
