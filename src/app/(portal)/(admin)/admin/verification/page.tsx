import { TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PlatformIcon } from "@/components/creators/platform-icon";
import { PageHeader } from "@/components/ui/page-header";
import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
} from "@/components/ui/skeleton";
import { requireRole } from "@/lib/auth";
import { PLATFORM_RULES, formatDateTime } from "@/lib/creator-profile";
import {
  listVerificationQueue,
  type VerificationQueueItem,
} from "@/lib/db/verification";
import { pageOf, parsePage } from "@/lib/paging";

import { QUEUE_PAGE_SIZE, QueueCard } from "../queue";
import { ReviewForm } from "../review-form";
import { AudienceSections, VERIFIED_PLATFORMS_ANCHOR } from "./audience";

export const metadata: Metadata = { title: "Verification" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The page's URL with both pagers' pages: `page` for the handles to verify,
 * `checks` for the verified platforms. Each pager keeps the other's page.
 */
function verificationHref(page: number, checks: number): string {
  const query = new URLSearchParams();
  if (page > 1) query.set("page", String(page));
  if (checks > 1) query.set("checks", String(checks));
  const text = query.toString();
  return text ? `/admin/verification?${text}` : "/admin/verification";
}

export default function VerificationPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <div className="max-w-4xl">
      <Suspense
        fallback={
          <PageLoading label="Loading verification requests…">
            <HeaderSkeleton />
            <div className="space-y-3">
              <PanelSkeleton lines={3} />
              <PanelSkeleton lines={3} />
            </div>
          </PageLoading>
        }
      >
        <Verification searchParams={searchParams} />
      </Suspense>
      <Suspense
        fallback={
          <PageLoading
            label="Loading audience checks…"
            className="mt-6 space-y-6"
          >
            <PanelSkeleton lines={4} />
            <PanelSkeleton lines={4} />
            <PanelSkeleton lines={6} />
          </PageLoading>
        }
      >
        <Audience searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Verification({ searchParams }: { searchParams: SearchParams }) {
  await requireRole("admin");
  const [queue, query] = await Promise.all([
    listVerificationQueue(),
    searchParams,
  ]);
  const checks = parsePage(query.checks);

  return (
    <>
      <PageHeader
        title="Verification"
        lead="Creators asking for a Verified badge on a handle, and the view figures on verified handles. Oldest first."
      />
      <QueueCard
        id="queue-title"
        title="Handles to verify"
        note="Open the profile, check the code is in the bio, and note the follower count you see. Add the recent views too if you can."
        empty="Nothing waiting."
        paged={pageOf(queue, parsePage(query.page), QUEUE_PAGE_SIZE)}
        noun={["handle", "handles"]}
        hrefFor={(page) => verificationHref(page, checks)}
      >
        {(item) => <VerificationItem key={item.id} item={item} />}
      </QueueCard>
    </>
  );
}

async function Audience({ searchParams }: { searchParams: SearchParams }) {
  await requireRole("admin");
  const query = await searchParams;
  // parsePage turns anything but a whole number from 1 into 1, so NaN never
  // reaches the database's offset.
  const page = parsePage(query.page);
  return (
    <AudienceSections
      checksPage={parsePage(query.checks)}
      checksHref={(checks) =>
        `${verificationHref(page, checks)}#${VERIFIED_PLATFORMS_ANCHOR}`
      }
    />
  );
}

function VerificationItem({ item }: { item: VerificationQueueItem }) {
  const rules = PLATFORM_RULES[item.platform];
  return (
    <li className="p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <PlatformIcon platform={item.platform} className="mt-1 size-5" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-ink">
            <a
              href={rules.profileUrl(item.handle)}
              target="_blank"
              rel="noopener noreferrer"
              className="link break-all"
            >
              {rules.label}: @{item.handle}
              <span className="sr-only"> (opens {rules.label})</span>
            </a>
          </p>
          <p className="text-sm text-muted">
            {item.creator.slug ? (
              <Link href={`/creators/${item.creator.slug}`} className="link">
                {item.creator.displayName}
              </Link>
            ) : (
              item.creator.displayName
            )}
            , submitted {formatDateTime(item.submittedAt)}
          </p>
          <p className="mt-3 text-sm text-muted">Code to look for</p>
          <p className="text-xl font-semibold tracking-wide text-ink select-all">
            {item.code}
          </p>
        </div>
      </div>
      {item.verifiedElsewhere && (
        <p className="mt-4 flex gap-2 rounded-card bg-brand-sun p-3 text-sm text-ink">
          <TriangleAlert
            className="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          {item.verifiedElsewhere.connected ? (
            <span>
              This handle is verified on another account,{" "}
              <strong>{item.verifiedElsewhere.displayName}</strong>, because
              they connected it. Verifying here would take that badge, so it
              isn’t allowed. If you know their account isn’t theirs, correct
              their verification under “Verified platforms” below, then verify
              here. Otherwise reject this request.
            </span>
          ) : (
            <span>
              This handle is verified on another account,{" "}
              <strong>{item.verifiedElsewhere.displayName}</strong>. Verifying
              here removes their badge. Only do it if this code is in the bio
              now.
            </span>
          )}
        </p>
      )}
      {item.correctionInForce && (
        <p className="mt-4 flex gap-2 rounded-card bg-brand-sun p-3 text-sm text-ink">
          <TriangleAlert
            className="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <span>
            You removed this creator’s connected badge for this handle, and the
            correction still stands, so a bio code can’t verify it. Reject this
            request, or lift the correction under “Corrections in force” below
            if you’ve changed your mind.
          </span>
        </p>
      )}
      <ReviewForm
        requestId={item.id}
        platform={item.platform}
        movesBadge={Boolean(item.verifiedElsewhere)}
        heldByConnection={item.verifiedElsewhere?.connected ?? false}
        correctionInForce={item.correctionInForce}
      />
    </li>
  );
}
