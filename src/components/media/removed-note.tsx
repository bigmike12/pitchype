import { removedAfterWords } from "@/lib/media";

/** Stands where a video was once it has been removed to free up space. */
export function RemovedNote() {
  return (
    <p className="rounded-card bg-surface-soft p-3 text-sm text-muted">
      {removedAfterWords()}
    </p>
  );
}
