import { Bell } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { EmptyState } from "@/components/ui/empty-state";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
} from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/creator-profile";
import { listMyNotificationsPage } from "@/lib/db/notifications";
import {
  describeNotification,
  READ_KEPT_DAYS,
  UNREAD_KEPT_DAYS,
} from "@/lib/notifications";
import { pagedHref, parsePage } from "@/lib/paging";
import { cn } from "@/lib/utils";

import {
  markAllNotificationsReadAction,
  openNotificationAction,
} from "../notification-actions";

export const metadata: Metadata = { title: "Notifications" };

const PAGE_SIZE = 25;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function NotificationsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <div className="max-w-3xl">
      <Suspense
        fallback={
          <PageLoading label="Loading notifications…">
            <HeaderSkeleton />
            <PanelSkeleton lines={6} />
          </PageLoading>
        }
      >
        <Notifications searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

// Everything the bell holds, and older: the signed-in person's own
// notifications, newest first. Opening one marks it read and goes where it
// points, the same action the bell uses, which works the link out again from
// the stored row.
async function Notifications({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  // Admins have no notifications; they check /admin.
  if (user.role === "admin") redirect("/admin");
  const query = await searchParams;
  const unreadOnly = query.show === "unread";
  const result = await listMyNotificationsPage({
    page: parsePage(query.page),
    pageSize: PAGE_SIZE,
    unreadOnly,
  });
  const role = user.role === "influencer" ? "influencer" : "business";
  // A kind this version doesn't know is left out rather than shown blank.
  const rows = result.items.flatMap((n) => {
    const view = describeNotification(n, role);
    return view ? [{ n, view }] : [];
  });
  const hrefFor = (page: number) =>
    pagedHref("/notifications", unreadOnly ? { show: "unread" } : {}, page);

  return (
    <>
      <PageHeader
        title="Notifications"
        lead="Updates on your applications, hires, payments and messages."
        actions={
          result.unread > 0 ? (
            <form action={markAllNotificationsReadAction}>
              <button
                type="submit"
                className="min-h-11 text-sm font-semibold text-ink underline-offset-4 hover:underline"
              >
                Mark all as read
              </button>
            </form>
          ) : undefined
        }
      />

      <FilterTabs
        label="Filter notifications"
        current={unreadOnly ? "unread" : "all"}
        tabs={[
          {
            key: "all",
            label: "All",
            count: result.all,
            href: "/notifications",
          },
          {
            key: "unread",
            label: "Unread",
            count: result.unread,
            href: "/notifications?show=unread",
          },
        ]}
      />

      <div className="mt-4">
        {result.total === 0 ? (
          <EmptyState
            icon={Bell}
            tone="lilac"
            title={unreadOnly ? "Nothing unread" : "Nothing yet"}
          >
            {unreadOnly
              ? "You’re all caught up."
              : "Updates on applications, hires and messages show here."}
          </EmptyState>
        ) : (
          <div className="overflow-hidden rounded-card panel">
            <ul className="divide-y divide-hairline">
              {rows.map(({ n, view }) => {
                const unread = n.readAt === null;
                return (
                  <li key={n.id}>
                    <form action={openNotificationAction}>
                      <input type="hidden" name="id" value={n.id} />
                      <button
                        type="submit"
                        className="flex w-full gap-3 px-4 py-3 text-left hover:bg-surface-soft focus-visible:bg-surface-soft sm:px-5"
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "mt-1.5 size-2 shrink-0 rounded-full",
                            unread ? "bg-brand-violet" : "bg-transparent",
                          )}
                        />
                        <span className="min-w-0 flex-1">
                          <span
                            className={cn(
                              "block text-sm break-words text-ink",
                              unread && "font-semibold",
                            )}
                          >
                            {view.title}
                            {unread && (
                              <span className="sr-only"> (unread)</span>
                            )}
                          </span>
                          {view.body && (
                            <span className="mt-0.5 line-clamp-2 block text-sm break-words text-muted">
                              {view.body}
                            </span>
                          )}
                          <span className="mt-1 block text-xs text-muted">
                            {formatDateTime(n.occurredAt)}
                          </span>
                        </span>
                      </button>
                    </form>
                  </li>
                );
              })}
            </ul>
            <Pagination
              framed
              page={result.page}
              pages={result.pages}
              total={result.total}
              pageSize={PAGE_SIZE}
              noun={["notification", "notifications"]}
              hrefFor={hrefFor}
            />
          </div>
        )}
      </div>

      <p className="mt-4 text-sm text-muted">
        We keep read notifications for {READ_KEPT_DAYS} days and unread ones for{" "}
        {UNREAD_KEPT_DAYS} days. Notices about payments, payouts and disputes
        are kept.
      </p>
    </>
  );
}
