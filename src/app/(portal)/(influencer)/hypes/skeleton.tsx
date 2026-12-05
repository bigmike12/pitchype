import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
  TableSkeleton,
} from "@/components/ui/skeleton";

/** Shaped like the Hypes page: header, two totals, the list. */
export function HypesSkeleton() {
  return (
    <PageLoading label="Loading your Hypes…">
      <HeaderSkeleton />
      <div className="grid gap-3 sm:grid-cols-2">
        <PanelSkeleton lines={2} />
        <PanelSkeleton lines={2} />
      </div>
      <div className="mt-6">
        <TableSkeleton rows={5} />
      </div>
    </PageLoading>
  );
}
