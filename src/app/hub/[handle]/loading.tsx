import { PageLoading, Skeleton } from "@/components/ui/skeleton";

// Shaped like a hub page: the 4:5 hero with the name, handle and social
// icons at its foot, a section label, a picture card and link rows. On a wide
// screen the column is framed, like the page.
export default function HubLoading() {
  return (
    <PageLoading label="Loading this page">
      <div className="hub-theme-porcelain min-h-dvh lg:py-10">
        <div className="mx-auto flex w-full max-w-[30rem] flex-col gap-8 px-5 pb-10 lg:overflow-hidden lg:rounded-[2rem] lg:shadow-pop">
          <Skeleton className="-mx-5 flex aspect-[4/5] flex-col items-center justify-end gap-3 rounded-t-none rounded-b-[2rem] pb-7">
            <span className="size-16 rounded-full bg-(--hub-bg)/60" />
            <span className="h-7 w-48 rounded-full bg-(--hub-bg)/60" />
            <span className="h-4 w-24 rounded-full bg-(--hub-bg)/60" />
            <span className="mt-2 flex gap-2.5">
              {[0, 1, 2, 3].map((icon) => (
                <span
                  key={icon}
                  className="size-11 rounded-full bg-(--hub-bg)/60"
                />
              ))}
            </span>
          </Skeleton>
          <div className="space-y-3">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="aspect-[1.91/1] w-full rounded-card" />
            {[0, 1].map((row) => (
              <Skeleton key={row} className="h-14 w-full rounded-card" />
            ))}
          </div>
        </div>
      </div>
    </PageLoading>
  );
}
