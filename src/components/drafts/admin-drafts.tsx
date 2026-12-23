import { SectionCard } from "@/components/ui/section-card";
import { readHireDrafts } from "@/lib/db/drafts";

import { DraftList } from "./draft-card";

/**
 * A hire's drafts for an admin reading a dispute or a money trail: what was
 * sent, how each one was answered, and the reasons given. Read only. Nothing
 * on a campaign that doesn't ask for drafts (or has none), and nothing if the
 * read fails: these pages are about the money and must still draw.
 */
export async function AdminDrafts({
  engagementId,
  className,
}: {
  engagementId: string;
  className?: string;
}) {
  const read = await readHireDrafts(engagementId);
  if (read === "failed" || !read.ok || read.drafts.length === 0) return null;
  return (
    <div className={className}>
      <SectionCard id="admin-drafts-title" title="Drafts before posting">
        <DraftList drafts={read.drafts} viewer="admin" />
      </SectionCard>
    </div>
  );
}
