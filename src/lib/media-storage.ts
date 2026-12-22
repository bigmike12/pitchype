// What uploading a video needs from storage, written against an ObjectStore
// passed in (so it is tested with an in-memory one). lib/storage.ts calls these
// with the real store; nothing else should.

import type { ObjectStore, StoreArea } from "./object-store.ts";

// Same lifetime as every other signed link we hand out.
const URL_SECONDS = 10 * 60;

// The browser always sends this type for the PUT, whatever the file (a .mov
// too): the link signs it, so the browser's own guess can't get in the way.
// The file's real kind is judged from its bytes afterwards (lib/media.ts).
const UPLOAD_CONTENT_TYPE = "video/mp4";

// 12 bytes cover the size, "ftyp" and the brand that lib/media.ts reads.
const HEAD_BYTES = 12;

/** A one-time link the browser PUTs the declared number of bytes to. */
export function videoUploadUrl(
  store: ObjectStore,
  area: StoreArea,
  path: string,
  bytes: number,
): Promise<string> {
  return store.signedPutUrl(area, path, URL_SECONDS, {
    contentType: UPLOAD_CONTENT_TYPE,
    bytes,
  });
}

/** The stored size, or null when nothing arrived. */
export async function videoObjectSize(
  store: ObjectStore,
  area: StoreArea,
  path: string,
): Promise<number | null> {
  return (await store.head(area, path))?.bytes ?? null;
}

/** The first bytes of the stored file (for lib/media.ts sniffVideo), or null. */
export function videoHead(
  store: ObjectStore,
  area: StoreArea,
  path: string,
): Promise<Uint8Array | null> {
  return store.getRange(area, path, HEAD_BYTES);
}

/**
 * Moves an object inside an area: copy, then remove the original. Safe to run
 * again after a crash between the two steps. Throws when neither object exists.
 */
export async function moveObject(
  store: ObjectStore,
  area: StoreArea,
  from: string,
  to: string,
): Promise<void> {
  if ((await store.head(area, to)) === null) {
    await store.copy(area, from, to);
  }
  await store.remove(area, [from]);
}

/**
 * A view link and a download link (named `downloadName`) for each path, valid
 * 10 minutes. A path that can't be signed is left out so one bad object never
 * takes a page down; only a count is logged. Signing skips row level security:
 * pass only paths read back through the person's own authorised read.
 */
export async function videoUrls(
  store: ObjectStore,
  area: StoreArea,
  files: { path: string; downloadName: string }[],
): Promise<Map<string, { view: string; download: string }>> {
  const urls = new Map<string, { view: string; download: string }>();
  let unsigned = 0;
  await Promise.all(
    files.map(async (file) => {
      try {
        const [view, download] = await Promise.all([
          store.signedGetUrl(area, file.path, URL_SECONDS),
          store.signedGetUrl(area, file.path, URL_SECONDS, {
            downloadName: file.downloadName,
          }),
        ]);
        urls.set(file.path, { view, download });
      } catch {
        unsigned += 1;
      }
    }),
  );
  if (unsigned > 0) console.error(`video urls failed for ${unsigned}`);
  return urls;
}
