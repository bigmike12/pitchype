import { PageLoading, Skeleton } from "@/components/ui/skeleton";

// Shaped like a hub page: the cover band with the round photo over its edge,
// name, handle, bio, the social icons, then link rows.
export default function HubLoading() {
  return (
    <PageLoading label="Loading this page">
      <div className="hub-theme-porcelain min-h-dvh">
        <div className="mx-auto flex w-full max-w-[30rem] flex-col items-center gap-6 px-5">
          <div className="flex w-full flex-col items-center">
            <Skeleton className="-mx-5 h-72 self-stretch rounded-t-none rounded-b-[2rem]" />
            <Skeleton className="-mt-12 size-24 rounded-full border-4 border-(--hub-bg)" />
          </div>
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-64" />
          <div className="flex gap-3">
            {[0, 1, 2, 3].map((icon) => (
              <Skeleton key={icon} className="size-11 rounded-full" />
            ))}
          </div>
          <div className="w-full space-y-3">
            {[0, 1, 2, 3].map((row) => (
              <Skeleton key={row} className="h-14 w-full rounded-card" />
            ))}
          </div>
        </div>
      </div>
    </PageLoading>
  );
}
