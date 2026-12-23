// The daily video clean-up (docs/superpowers/specs/2026-12-22-media-uploads-design.md):
// videos are kept 90 days after the work ended, the people involved are warned
// 14 days before, and only then is the file deleted.
//
// Invariants:
//   - The database decides what is due (media_due_for_warning(),
//     media_due_for_deletion()): never a hire with an open dispute, never a
//     file nobody was warned about at least a day earlier.
//   - Warn first, then delete. A file is deleted from storage first and marked
//     removed second, so a crash between the two leaves a row that is still
//     listed as due and is retried; deleting an object that is already gone is
//     not an error, so the retry finishes cleanly.
//   - One failing file never stops the others, and a failing half never stops
//     the other half. Counts only in logs: storage errors can name paths.
//
// The database and storage come in through `deps`, so node tests pass fakes.

export type MediaFileRef = {
  area: "campaign" | "proof";
  fileId: string;
  path: string;
};

export type MediaRetentionDeps = {
  listDueForWarning: () => Promise<MediaFileRef[]>;
  /** Marks the files warned and tells their people once. */
  markWarned: (fileIds: string[]) => Promise<number>;
  listDueForDeletion: () => Promise<MediaFileRef[]>;
  /** Deletes one stored object; an object already gone is not an error. */
  deleteObject: (area: "campaign" | "proof", path: string) => Promise<void>;
  /** Marks the files removed and tells their people once. */
  markRemoved: (fileIds: string[]) => Promise<number>;
};

export type MediaRetentionResult = {
  warned: number;
  removed: number;
  /** Files (or, for a failed step as a whole, steps) that will be retried next run. */
  failed: number;
};

export async function runMediaRetention(
  deps: MediaRetentionDeps,
): Promise<MediaRetentionResult> {
  let warned = 0;
  let removed = 0;
  let failed = 0;

  try {
    const toWarn = await deps.listDueForWarning();
    if (toWarn.length > 0) {
      warned = await deps.markWarned(toWarn.map((f) => f.fileId));
    }
  } catch (error) {
    failed += 1;
    console.error(
      "media warnings failed",
      error instanceof Error ? error.name : "NonError",
    );
  }

  try {
    const due = await deps.listDueForDeletion();
    const gone: string[] = [];
    for (const f of due) {
      try {
        await deps.deleteObject(f.area, f.path);
        gone.push(f.fileId);
      } catch {
        failed += 1;
      }
    }
    if (gone.length > 0) {
      try {
        removed = await deps.markRemoved(gone);
      } catch {
        failed += gone.length;
      }
    }
    if (failed > 0) console.error("media removal failed for", failed);
  } catch (error) {
    failed += 1;
    console.error(
      "media removal list failed",
      error instanceof Error ? error.name : "NonError",
    );
  }

  return { warned, removed, failed };
}
