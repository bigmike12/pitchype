import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
  Skeleton,
} from "@/components/ui/skeleton";

/** Shaped like the editor: header, form cards on the left, a phone on the right. */
export function MyPageSkeleton() {
  return (
    <PageLoading label="Loading your page…">
      <HeaderSkeleton />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-5">
          <PanelSkeleton lines={2} />
          <PanelSkeleton lines={3} />
          <PanelSkeleton lines={4} />
        </div>
        <Skeleton className="mx-auto hidden h-[38rem] w-full max-w-[22rem] rounded-[2rem] lg:block" />
      </div>
    </PageLoading>
  );
}
