"use server";

import { requireRole } from "@/lib/auth";
import { cleanPdfName, processCampaignPdf } from "@/lib/campaign-pdf";
import { processCampaignImage } from "@/lib/campaign-image";
import {
  discardCampaignUpload,
  finishCampaignPdf,
  registerCampaignFile,
} from "@/lib/db/campaign-files";
import {
  campaignFileUrls,
  campaignPdfUploadUrl,
  deleteCampaignObjects,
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
const UPLOAD_FAILED =
  "We couldn’t save that file just now. Please try again in a minute.";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function uploadCampaignImageAction(
  form: FormData,
): Promise<{ ok: true; id: string; view: string } | Failure> {
  const user = await requireRole("business");
  const file = form.get("image");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, message: "Choose an image to upload." };
  }
  const processed = await processCampaignImage(file);
  if (!processed.ok) return { ok: false, message: processed.message };

  const id = crypto.randomUUID();
  const path = `${id}.jpg`;
  try {
    await saveCampaignFile(path, processed.jpeg, "image/jpeg");
  } catch (error) {
    logFailure("image upload", error);
    return { ok: false, message: UPLOAD_FAILED };
  }
  try {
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
    logFailure("image registration", error);
    await deleteQuietly([path]);
    return { ok: false, message: UPLOAD_FAILED };
  }
}

export async function startCampaignPdfAction(): Promise<
  { ok: true; id: string; url: string } | Failure
> {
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
      name: null,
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
  originalName: string,
): Promise<
  | { ok: true; id: string; name: string; bytes: number; pages: number | null }
  | Failure
> {
  const user = await requireRole("business");
  // The id becomes part of a storage path, so it must be a plain uuid.
  if (typeof id !== "string" || !UUID.test(id)) {
    return { ok: false, message: UPLOAD_FAILED };
  }
  const incomingPath = `incoming/${id}.pdf`;
  try {
    // An object that never arrived is checked like an empty one, which says
    // the upload didn’t finish.
    const bytes = (await readCampaignUpload(incomingPath)) ?? new Uint8Array();
    const processed = await processCampaignPdf(bytes);
    if (!processed.ok) {
      await dropUpload(id, user.id);
      return { ok: false, message: processed.message };
    }

    const name = cleanPdfName(String(originalName));
    const finalPath = `${id}.pdf`;
    await saveCampaignFile(finalPath, processed.pdf, "application/pdf");
    const finished = await finishCampaignPdf(
      id,
      user.id,
      finalPath,
      processed.pdf.byteLength,
      processed.pages,
    );
    if (!finished) {
      // Not this person's upload in progress; the object we just wrote is
      // ours alone (saving never overwrites), so take it back.
      await deleteQuietly([finalPath]);
      return { ok: false, message: UPLOAD_FAILED };
    }
    await deleteQuietly([incomingPath]);
    return {
      ok: true,
      id,
      name,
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
