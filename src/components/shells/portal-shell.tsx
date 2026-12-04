import type { ReactNode } from "react";

import { PortalFrame } from "@/components/shells/portal-frame";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The signed-in portal's frame: the sidebar, the glass top bar and the work
 * area. The frame itself is a client component (it folds the sidebar); the
 * parts that depend on who is signed in arrive through `sidebar` and
 * `topBar`, each streamed in its own Suspense boundary.
 */
export function PortalShell({
  sidebar,
  topBar,
  children,
}: {
  sidebar: ReactNode;
  topBar: ReactNode;
  children: ReactNode;
}) {
  return (
    <PortalFrame sidebar={sidebar} topBar={topBar}>
      {children}
    </PortalFrame>
  );
}

/** The sidebar while we find out who is signed in: links and account card. */
export function SidebarSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-1 flex-col px-3 pb-4">
      <div className="flex-1 space-y-0.5 pt-2">
        <Skeleton className="mb-2 ml-3 h-3 w-12" />
        {[60, 72, 84, 52].map((width) => (
          <div
            key={width}
            className="flex min-h-[2.375rem] items-center gap-2.5 px-3"
          >
            <Skeleton className="size-[1.125rem] rounded-md" />
            <Skeleton className="h-4" style={{ width }} />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3 rounded-card p-3 panel">
        <Skeleton className="size-8 rounded-full" />
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3 w-14" />
        </div>
      </div>
    </div>
  );
}

/** The top bar's right-hand side while it loads: the main action and Help. */
export function TopBarSkeleton() {
  return (
    <div aria-hidden="true" className="ml-auto flex items-center gap-2">
      <Skeleton className="h-9 w-32 rounded-control max-lg:hidden" />
      <Skeleton className="size-11 rounded-control" />
      <Skeleton className="size-11 rounded-control lg:hidden" />
    </div>
  );
}
