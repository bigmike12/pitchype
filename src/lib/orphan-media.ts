// Finding stored pictures that no database row points to (a delete that failed
// after its row was gone). Read-only logic: scripts/find-orphan-media.mjs lists
// the bucket and the rows, and this says which objects are left over.

import {
  coverPath,
  hubBackgroundPath,
  linkThumbnailPath,
  photoPath,
  samplePath,
} from "./storage-paths.ts";

const DAY_MS = 24 * 3600 * 1000;

export type StoredObject = { key: string; lastModified: Date };

export type PublicRows = {
  profiles: {
    mediaKey: string;
    photoVersion: number | null;
    coverVersion: number | null;
    hubBackgroundVersion: number | null;
  }[];
  samples: { mediaKey: string; id: string; imageVersion: number | null }[];
  thumbnails: { mediaKey: string; linkId: string; version: number | null }[];
};

/** The public-bucket keys the database says should exist. */
export function publicKeysInUse(rows: PublicRows): Set<string> {
  const keys = new Set<string>();
  for (const p of rows.profiles) {
    if (p.photoVersion !== null) keys.add(photoPath(p.mediaKey, p.photoVersion));
    if (p.coverVersion !== null) keys.add(coverPath(p.mediaKey, p.coverVersion));
    if (p.hubBackgroundVersion !== null) {
      keys.add(hubBackgroundPath(p.mediaKey, p.hubBackgroundVersion));
    }
  }
  for (const s of rows.samples) {
    if (s.imageVersion !== null) keys.add(samplePath(s.mediaKey, s.id, s.imageVersion));
  }
  for (const t of rows.thumbnails) {
    if (t.version !== null) keys.add(linkThumbnailPath(t.mediaKey, t.linkId, t.version));
  }
  return keys;
}

/**
 * Stored objects no row references. Anything uploaded within `minAgeMs`
 * (default a day) is skipped: an upload lands before its row is saved, so a
 * young object that looks unreferenced may simply be in flight.
 */
export function findOrphans(
  stored: StoredObject[],
  inUse: Set<string>,
  now: Date,
  minAgeMs: number = DAY_MS,
): string[] {
  return stored
    .filter((o) => now.getTime() - o.lastModified.getTime() >= minAgeMs)
    .filter((o) => !inUse.has(o.key))
    .map((o) => o.key);
}
