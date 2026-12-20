import {
  FormSkeleton,
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
} from "@/components/ui/skeleton";

/** Shaped like the offer page: a header, the job card, then price and date. */
export function RehireLoading() {
  return (
    <PageLoading label="Loading the offer…">
      <HeaderSkeleton crumbs />
      <div className="space-y-4">
        <FormSkeleton fields={3} />
        <PanelSkeleton lines={4} />
        <FormSkeleton fields={2} />
      </div>
    </PageLoading>
  );
}
