"use server";

import { requireRole } from "@/lib/auth";
import { cleanPdfName, processCampaignPdf } from "@/lib/campaign-pdf";
import { processBanner, processCampaignImage } from "@/lib/campaign-image";
import {
  discardCampaignUpload,
  findOwnCampaignPdf,
  findOwnCampaignVideo,
  finishCampaignPdf,
  finishCampaignVideo,
  registerCampaignFile,
} from "@/lib/db/campaign-files";
import { checkVideoUpload, sniffVideo } from "@/lib/media";
import {
  campaignFileUrls,
  campaignPdfUploadUrl,
  deleteCampaignObjects,
  mediaObjectHead,
  mediaObjectSize,
  mediaVideoUploadUrl,
  moveMediaObject,
  readCampaignUpload,
  saveCampaignFile,
} from "@/lib/storage";

// A campaign's PDF goes from the browser straight to storage through a
// one-time URL (a Server Action body is capped far below what we allow for a
// PDF), then finishCampaignPdfAction checks and cleans it. Images are small
// enough to come through a Server Action. Either way the file is registered
// for its owner and is attached to a campaign only when the draft is saved.
// Every action checks the session and role itself; the owner id always comes
// from the session, never from the request.

type Failure = { ok: false; message: string };

const TOO_MANY_UPLOADS =
  "You have too many files waiting. Save your campaign or remove some first.";
const PDF_NOT_FINISHED =
  "Your PDF didn’t finish uploading. Please choose it again.";
const UPLOAD_FAILED =
  "We couldn’t save that file just now. Please try again in a minute.";

const VIDEO_NOT_FINISHED =
  "Your video didn’t finish uploading. Please choose it again.";
const NOT_A_VIDEO = "That file isn’t an MP4 or MOV video. Try another.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function uploadCampaignImageAction(
  form: FormData,
): Promise<{ ok: true; id: string; view: string } | Failure> {
  const user = await requireRole("business");
  const file = form.get("image");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, message: "Choose an image to upload." };
  }
  const id = crypto.randomUUID();
  const path = `${id}.jpg`;
  let stored = false;
  try {
    const processed = await processCampaignImage(file);
    if (!processed.ok) return { ok: false, message: processed.message };

    await saveCampaignFile(path, processed.jpeg, "image/jpeg");
    stored = true;
    const registered = await registerCampaignFile({
      fileId: id,
      ownerId: user.id,
      kind: "image",
      state: "ready",
      path,
      bytes: processed.jpeg.byteLength,
      pages: null,
      name: null,
    });
    if (registered === "too_many_uploads") {
      await deleteQuietly([path]);
      return { ok: false, message: TOO_MANY_UPLOADS };
    }
    // Signed from the path we just made, not one from the request.
    const urls = await campaignFileUrls([{ path, downloadName: "image.jpg" }]);
    const view = urls.get(path)?.view;
    if (!view) throw new Error("no preview url");
    return { ok: true, id, view };
  } catch (error) {
    // Nothing may be left in storage without a row pointing at it: the daily
    // sweep only knows files that have one.
    logFailure("image upload", error);
    if (stored) await deleteQuietly([path]);
    return { ok: false, message: UPLOAD_FAILED };
  }
}

export async function uploadCampaignBannerAction(
  form: FormData,
): Promise<{ ok: true; id: string; view: string } | Failure> {
  const user = await requireRole("business");
  const file = form.get("banner");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, message: "Choose a picture for the banner." };
  }
  const id = crypto.randomUUID();
  const path = `${id}.jpg`;
  let stored = false;
  try {
    const processed = await processBanner(file);
    if (!processed.ok) return { ok: false, message: processed.message };

    await saveCampaignFile(path, processed.jpeg, "image/jpeg");
    stored = true;
    const registered = await registerCampaignFile({
      fileId: id,
      ownerId: user.id,
      kind: "banner",
      state: "ready",
      path,
      bytes: processed.jpeg.byteLength,
      pages: null,
      name: null,
    });
    if (registered === "too_many_uploads") {
      await deleteQuietly([path]);
      return { ok: false, message: TOO_MANY_UPLOADS };
    }
    const urls = await campaignFileUrls([{ path, downloadName: "banner.jpg" }]);
    const view = urls.get(path)?.view;
    if (!view) throw new Error("no preview url");
    return { ok: true, id, view };
  } catch (error) {
    logFailure("banner upload", error);
    if (stored) await deleteQuietly([path]);
    return { ok: false, message: UPLOAD_FAILED };
  }
}

/**
 * Begins a brief video: checks the size the browser says it will send,
 * registers the upload for this person, and returns the one-time link the
 * browser PUTs to. The size is signed into the link where storage supports it
 * and checked again when the upload is finished.
 */
export async function startCampaignVideoAction(
  declaredBytes: number,
): Promise<{ ok: true; id: string; url: string } | Failure> {
  const user = await requireRole("business");
  const size = checkVideoUpload({ bytes: Number(declaredBytes) });
  if (!size.ok) return size;
  const bytes = Number(declaredBytes);
  const id = crypto.randomUUID();
  const path = `incoming/${id}.mp4`;
  try {
    const registered = await registerCampaignFile({
      fileId: id,
      ownerId: user.id,
      kind: "video",
      state: "uploading",
      path,
      // What the browser says it will send; finishing compares the stored size.
      bytes,
      pages: null,
      name: null,
    });
    if (registered === "too_many_uploads") {
      return { ok: false, message: TOO_MANY_UPLOADS };
    }
  } catch (error) {
    logFailure("video start", error);
    return { ok: false, message: UPLOAD_FAILED };
  }
  try {
    return { ok: true, id, url: await mediaVideoUploadUrl("campaign", path, bytes) };
  } catch (error) {
    logFailure("video upload url", error);
    await dropUpload(id, user.id);
    return { ok: false, message: UPLOAD_FAILED };
  }
}

export async function finishCampaignVideoAction(
  id: string,
): Promise<{ ok: true; id: string; bytes: number } | Failure> {
  const user = await requireRole("business");
  if (typeof id !== "string" || !UUID.test(id)) {
    return { ok: false, message: VIDEO_NOT_FINISHED };
  }
  const incomingPath = `incoming/${id}.mp4`;
  const finalPath = `${id}.mp4`;
  try {
    // Ownership first: an id that isn't this person's video reads nothing.
    const own = await findOwnCampaignVideo(id, user.id);
    if (!own) return { ok: false, message: VIDEO_NOT_FINISHED };
    if (own.state === "ready" && own.bytes !== null) {
      return { ok: true, id, bytes: own.bytes };
    }

    // Null: the object never arrived. Other storage failures throw into the
    // catch below and leave the upload for another try.
    const stored = await mediaObjectSize("campaign", incomingPath);
    if (stored === null) {
      await dropUpload(id, user.id);
      return { ok: false, message: VIDEO_NOT_FINISHED };
    }
    const size = checkVideoUpload({ bytes: stored });
    if (!size.ok || stored !== own.bytes) {
      await dropUpload(id, user.id);
      return { ok: false, message: size.ok ? VIDEO_NOT_FINISHED : size.message };
    }
    const head = await mediaObjectHead("campaign", incomingPath);
    if (!head || sniffVideo(head) === null) {
      await dropUpload(id, user.id);
      return { ok: false, message: NOT_A_VIDEO };
    }

    await moveMediaObject("campaign", incomingPath, finalPath);
    let finished: boolean;
    try {
      finished = await finishCampaignVideo(id, user.id, finalPath, stored);
    } catch (error) {
      // The call may have worked and only its answer been lost: take the
      // object back only while the row is still waiting.
      const row = await findOwnCampaignVideo(id, user.id).catch(() => null);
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

export async function startCampaignPdfAction(
  originalName: string,
): Promise<{ ok: true; id: string; url: string } | Failure> {
  const user = await requireRole("business");
  const id = crypto.randomUUID();
  const path = `incoming/${id}.pdf`;
  try {
    const registered = await registerCampaignFile({
      fileId: id,
      ownerId: user.id,
      kind: "pdf",
      state: "uploading",
      path,
      bytes: null,
      pages: null,
      // The name the creator will see on the download; finishing keeps it.
      name: cleanPdfName(String(originalName)),
    });
    if (registered === "too_many_uploads") {
      return { ok: false, message: TOO_MANY_UPLOADS };
    }
  } catch (error) {
    logFailure("pdf start", error);
    return { ok: false, message: UPLOAD_FAILED };
  }
  try {
    const upload = await campaignPdfUploadUrl(id);
    return { ok: true, id, url: upload.url };
  } catch (error) {
    logFailure("pdf upload url", error);
    await dropUpload(id, user.id);
    return { ok: false, message: UPLOAD_FAILED };
  }
}

export async function finishCampaignPdfAction(
  id: string,
): Promise<
  | { ok: true; id: string; name: string; bytes: number; pages: number | null }
  | Failure
> {
  const user = await requireRole("business");
  // The id becomes part of a storage path, so it must be a plain uuid.
  if (typeof id !== "string" || !UUID.test(id)) {
    return { ok: false, message: PDF_NOT_FINISHED };
  }
  const incomingPath = `incoming/${id}.pdf`;
  try {
    // Ownership first: an id that isn't this person's PDF reads nothing.
    const own = await findOwnCampaignPdf(id, user.id);
    if (!own) return { ok: false, message: PDF_NOT_FINISHED };
    // A retry or a double click after it finished: the same answer again.
    if (own.state === "ready" && own.bytes !== null) {
      return {
        ok: true,
        id,
        name: own.name,
        bytes: own.bytes,
        pages: own.pages,
      };
    }

    // Null means the object never arrived. Any other storage failure throws
    // and lands in the catch below, leaving the upload for another try.
    const bytes = await readCampaignUpload(incomingPath);
    if (!bytes) {
      await dropUpload(id, user.id);
      return { ok: false, message: PDF_NOT_FINISHED };
    }
    const processed = await processCampaignPdf(bytes);
    if (!processed.ok) {
      await dropUpload(id, user.id);
      return { ok: false, message: processed.message };
    }

    const finalPath = `${id}.pdf`;
    await saveCampaignFile(finalPath, processed.pdf, "application/pdf");
    let finished: boolean;
    try {
      finished = await finishCampaignPdf(
        id,
        user.id,
        finalPath,
        processed.pdf.byteLength,
        processed.pages,
      );
    } catch (error) {
      // The call may have worked and only its answer been lost. Take the
      // object back only while the row is still waiting; if it is ready (or
      // we can't tell), deleting would leave a row pointing at nothing.
      const row = await findOwnCampaignPdf(id, user.id).catch(() => null);
      if (row?.state === "uploading") await deleteQuietly([finalPath]);
      throw error;
    }
    if (!finished) {
      // Finished by someone else's call a moment ago; the object we wrote is
      // ours alone (saving never overwrites), so take it back.
      await deleteQuietly([finalPath]);
      return { ok: false, message: UPLOAD_FAILED };
    }
    await deleteQuietly([incomingPath]);
    return {
      ok: true,
      id,
      name: own.name,
      bytes: processed.pdf.byteLength,
      pages: processed.pages,
    };
  } catch (error) {
    logFailure("pdf finish", error);
    return { ok: false, message: UPLOAD_FAILED };
  }
}

/**
 * Removes an unattached upload's row and then its object. The row is removed
 * first and only for its owner, so a person can never delete someone else's
 * file by guessing an id.
 */
async function dropUpload(id: string, ownerId: string) {
  try {
    const path = await discardCampaignUpload(id, ownerId);
    if (path) await deleteCampaignObjects([path]);
  } catch (error) {
    logFailure("upload clean-up", error);
  }
}

async function deleteQuietly(paths: string[]) {
  try {
    await deleteCampaignObjects(paths);
  } catch {
    // Paths only, never contents, and only a count.
    console.error(`campaign file delete failed for ${paths.length}`);
  }
}

function logFailure(what: string, error: unknown) {
  console.error(
    `campaign attachments: ${what} failed`,
    error instanceof Error ? error.message : error,
  );
}
