import { PageLoading, Skeleton } from "@/components/ui/skeleton";

// Shaped like a hub page: photo, name, handle, bio, then link rows.
export default function HubLoading() {
  return (
    <PageLoading label="Loading this page">
      <div className="hub-theme-porcelain min-h-dvh">
        <div className="mx-auto flex w-full max-w-[30rem] flex-col items-center gap-6 px-5 pt-12">
          <Skeleton className="size-24 rounded-full" />
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-64" />
          <div className="w-full space-y-3">
            {[0, 1, 2, 3].map((row) => (
              <Skeleton key={row} className="h-13 w-full rounded-card" />
            ))}
          </div>
        </div>
      </div>
    </PageLoading>
  );
}
