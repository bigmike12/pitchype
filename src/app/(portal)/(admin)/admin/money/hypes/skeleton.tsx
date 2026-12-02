import {
  FiltersSkeleton,
  HeaderSkeleton,
  PageLoading,
  Skeleton,
  TableSkeleton,
} from "@/components/ui/skeleton";

/** Shaped like the fan-payments page: header, filters, totals, the list. */
export function FanPaymentsSkeleton() {
  return (
    <PageLoading label="Loading fan payments…">
      <HeaderSkeleton crumbs action />
      <FiltersSkeleton />
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28 rounded-card" />
        ))}
      </div>
      <div className="mt-8">
        <TableSkeleton rows={8} />
      </div>
    </PageLoading>
  );
}
