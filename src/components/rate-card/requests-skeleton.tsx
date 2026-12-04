import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
} from "@/components/ui/skeleton";

/** Shaped like a requests page (creator's or brand's): a header and a few request cards. */
export function RequestsSkeleton({ label }: { label: string }) {
  return (
    <PageLoading label={label}>
      <HeaderSkeleton />
      <div className="space-y-3">
        <PanelSkeleton lines={4} />
        <PanelSkeleton lines={4} />
        <PanelSkeleton lines={3} />
      </div>
    </PageLoading>
  );
}
