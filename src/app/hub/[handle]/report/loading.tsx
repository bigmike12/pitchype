import { PageLoading, Skeleton } from "@/components/ui/skeleton";

// Shaped like the report page: back link, heading, a line of text, the form.
export default function HubReportLoading() {
  return (
    <PageLoading label="Loading the report form">
      <div className="hub-theme-porcelain min-h-dvh px-5 pt-12">
        <div className="mx-auto w-full max-w-[30rem] space-y-4">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-72 w-full rounded-card" />
        </div>
      </div>
    </PageLoading>
  );
}
