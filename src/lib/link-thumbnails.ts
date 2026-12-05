import "server-only";

// Finds and stores the picture for each of a creator's Hub links, after the
// editor saves (my-page/actions.ts runs it once the response has gone). For
// each link that needs a look (needsThumbnailCheck): a YouTube video's
// thumbnail, the picture a page names for sharing, or the link itself when it
// is a picture. Our own resized copy is stored, never the original address,
// so visitors' browsers only ever ask Pitchype for it and it can't change
// under us. Any failure means "no picture" for that link; nothing here can
// fail the save.

import {
  getLinkThumbnailState,
  recordLinkThumbnail,
  type LinkThumbnailState,
} from "@/lib/db/hub";
import { fetchPublic } from "@/lib/link-fetch";
import {
  needsThumbnailCheck,
  previewImageFromHtml,
  youtubeThumbnail,
} from "@/lib/link-preview";
import {
  MAX_PHOTO_BYTES,
  nextImageVersion,
  processImage,
} from "@/lib/profile-photo";
import {
  deleteLinkThumbnail,
  deleteOtherLinkThumbnails,
  saveLinkThumbnail,
} from "@/lib/storage";

// A page's <head>, where its sharing tags are, fits well inside this.
const MAX_PAGE_BYTES = 512 * 1024;
// Each fetch's time limit. Nobody waits on this job, and big sites can take
// several seconds from a server.
const FETCH_MS = 8000;
// Links looked at side by side; a hub has at most 20.
const AT_ONCE = 4;

async function findPicture(url: string): Promise<Uint8Array | null> {
  let imageUrl = youtubeThumbnail(url);
  if (!imageUrl) {
    const page = await fetchPublic(url, {
      maxBytes: MAX_PAGE_BYTES,
      keepStart: true,
      stopAfter: "</head>",
      timeoutMs: FETCH_MS,
    });
    // A link straight to a picture is its own thumbnail (if it's small
    // enough; processImage checks what it really is).
    if (page.contentType.startsWith("image/")) {
      return page.body.byteLength < MAX_PAGE_BYTES ? page.body : null;
    }
    if (!page.contentType.includes("html")) return null;
    imageUrl = previewImageFromHtml(page.body.toString("utf8"), page.url);
  }
  if (!imageUrl) return null;
  const image = await fetchPublic(imageUrl, {
    maxBytes: MAX_PHOTO_BYTES,
    timeoutMs: FETCH_MS,
  });
  return image.body;
}

/** Looks at one link and records the answer; true when the page changes. */
async function checkLink(link: LinkThumbnailState): Promise<boolean> {
  let picture: Uint8Array | null = null;
  try {
    picture = await findPicture(link.url);
  } catch {
    // Refused, unreachable, slow or too big: no picture this time.
  }
  const processed = picture ? await processImage(picture, "thumbnail") : null;
  const version = processed?.ok ? nextImageVersion(link.version) : null;
  if (processed?.ok && version !== null) {
    await saveLinkThumbnail(
      link.mediaKey,
      link.linkId,
      version,
      processed.webp,
    );
  }

  const answer = await recordLinkThumbnail(link.linkId, link.url, version);
  if (answer.result === "stale") {
    // The creator changed or removed the link meanwhile; the next save
    // looks at the new address.
    if (version !== null) {
      await deleteLinkThumbnail(link.mediaKey, link.linkId, version);
    }
    return false;
  }
  if (answer.previous !== null) {
    await deleteLinkThumbnail(link.mediaKey, link.linkId, answer.previous);
  }
  return version !== null || link.version !== null;
}

/**
 * Brings a creator's link pictures up to date and deletes the pictures of
 * links they've removed. Returns true when their page shows something new.
 * Logs and swallows every error: a missing picture is never worth a failure.
 */
export async function refreshLinkThumbnails(userId: string): Promise<boolean> {
  try {
    const links = await getLinkThumbnailState(userId);
    const due = links.filter((link) => needsThumbnailCheck(link, new Date()));
    let changed = false;
    for (let i = 0; i < due.length; i += AT_ONCE) {
      const results = await Promise.all(
        due.slice(i, i + AT_ONCE).map(checkLink),
      );
      changed ||= results.some(Boolean);
    }

    const now = await getLinkThumbnailState(userId);
    const mediaKey = now[0]?.mediaKey ?? links[0]?.mediaKey;
    if (mediaKey) {
      await deleteOtherLinkThumbnails(
        mediaKey,
        now.flatMap((link) =>
          link.version !== null
            ? [{ linkId: link.linkId, version: link.version }]
            : [],
        ),
      );
    }
    return changed;
  } catch (error) {
    console.error(
      "link thumbnails failed",
      error instanceof Error ? error.message : error,
    );
    return false;
  }
}
