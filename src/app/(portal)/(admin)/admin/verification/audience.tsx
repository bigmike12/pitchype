// The audience-check sections of /admin/verification: creators' recheck
// requests, each platform's cut-off, and every verified platform with an
// "Add a check" form. Design: docs/superpowers/specs/2026-11-27-audience-check-design.md.

import Link from "next/link";

import { ClickRate } from "@/components/creators/click-rate";
import { PlatformIcon } from "@/components/creators/platform-icon";
import { Pagination } from "@/components/ui/pagination";
import { SectionCard } from "@/components/ui/section-card";
import {
  AUDIENCE_LOW_TEXT,
  AUDIENCE_NONE_TEXT,
  audienceSourceText,
  audienceText,
  type AudienceFigures,
} from "@/lib/audience";
import { creatorClickRates } from "@/lib/db/click-rate";
import { listConnectionCorrections } from "@/lib/db/verification";
import {
  listAudienceCutoffs,
  listAudienceRechecks,
  listVerifiedPlatforms,
  VERIFIED_PLATFORMS_PAGE_SIZE,
  type AudienceRecheck,
  type VerifiedPlatform,
} from "@/lib/db/audience";
import {
  PLATFORMS,
  PLATFORM_RULES,
  formatDateTime,
  type Platform,
} from "@/lib/creator-profile";
import type { ClickRate as ClickRateFigures } from "@/lib/click-rate";
import { pageCount } from "@/lib/paging";

import {
  AudienceCheckForm,
  AudienceCutoffForm,
  SharedCheckForms,
} from "./audience-forms";
import { ConnectionCorrections, CorrectVerificationForm } from "./corrections";

/** The section the verified-platforms pager jumps back to. */
export const VERIFIED_PLATFORMS_ANCHOR = "verified-platforms";

export async function AudienceSections({
  checksPage,
  checksHref,
}: {
  /** The verified-platforms page asked for, already a whole number from 1. */
  checksPage: number;
  checksHref: (page: number) => string;
}) {
  const [rechecks, cutoffs, verified, corrections] = await Promise.all([
    listAudienceRechecks(),
    listAudienceCutoffs(),
    verifiedPage(checksPage),
    listConnectionCorrections(),
  ]);

  // One call for the creators on this page, not one per row.
  const clickRates = await creatorClickRates([
    ...new Set(verified.platforms.map((p) => p.creator.userId)),
  ]);

  return (
    <>
      <RecheckRequests rechecks={rechecks} />
      <Cutoffs cutoffs={cutoffs} />
      <VerifiedPlatforms {...verified} clickRates={clickRates} hrefFor={checksHref} />
      <ConnectionCorrections corrections={corrections} />
    </>
  );
}

/** The page asked for, or the last one when it asks past the end. */
async function verifiedPage(page: number) {
  const first = await listVerifiedPlatforms(page);
  if (first.platforms.length > 0 || page === 1) return { ...first, page };
  // An empty page past the end carries no total; ask page 1 for it.
  const firstPage = await listVerifiedPlatforms(1);
  const last = pageCount(firstPage.total, VERIFIED_PLATFORMS_PAGE_SIZE);
  if (last === 1) return { ...firstPage, page: 1 };
  return { ...(await listVerifiedPlatforms(last)), page: last };
}

// Recheck requests ---------------------------------------------------------------------

function RecheckRequests({ rechecks }: { rechecks: AudienceRecheck[] }) {
  return (
    <SectionCard
      id="rechecks-title"
      title="Recheck requests"
      className="mt-6"
      aside={<Count count={rechecks.length} label="waiting" />}
    >
      <p className="border-b border-hairline px-4 py-3 text-[0.8125rem] text-muted sm:px-5">
        Creators asking for their views to be looked at again. Oldest first.
        Saving a new check answers the request and tells the creator.
      </p>
      <SharedCheckForms>
        {rechecks.length === 0 ? (
          <p className="px-4 py-4 text-sm text-muted sm:px-5">
            Nothing waiting.
          </p>
        ) : (
          <ul className="divide-y divide-hairline">
            {rechecks.map((r) => (
              <li key={r.requestId} className="p-4 sm:p-5">
                <PlatformHeading
                  platform={r.platform}
                  handle={r.handle}
                  creator={r.creator}
                  detail={`asked ${formatDateTime(r.requestedAt)}`}
                />
                <LastFigures figures={recheckFigures(r)} />
                <AudienceCheckForm
                  creatorId={r.creator.userId}
                  platform={r.platform}
                  idPrefix="recheck"
                  submitLabel="Save the check and answer"
                />
              </li>
            ))}
          </ul>
        )}
      </SharedCheckForms>
    </SectionCard>
  );
}

/**
 * The queue carries the latest check's figures but not its state. The words
 * are the same for `fits` and `low_views`, and whether the creator is flagged
 * is the new check's to decide, so only "not enough posts" is told apart.
 */
function recheckFigures(r: AudienceRecheck): AudienceFigures {
  const state =
    r.postCount === null
      ? "none"
      : r.postCount < 5
        ? "not_enough_posts"
        : "fits";
  return {
    state,
    medianViews: r.medianViews,
    postCount: r.postCount,
    followerCount: r.followerCount,
    checkedAt: r.checkedAt,
  };
}

// Cut-offs ------------------------------------------------------------------------------

function Cutoffs({
  cutoffs,
}: {
  cutoffs: Awaited<ReturnType<typeof listAudienceCutoffs>>;
}) {
  const byPlatform = new Map(cutoffs.map((c) => [c.platform, c]));
  return (
    <SectionCard id="cutoffs-title" title="Cut-offs" className="mt-6" padded>
      <p className="text-[0.8125rem] text-muted">
        A platform is flagged “{AUDIENCE_LOW_TEXT}” when its median views are
        below this share of its followers. Blank means nothing on that platform
        is flagged. Creators whose flag appears or clears are told.
      </p>
      <ul className="mt-4 space-y-5">
        {PLATFORMS.map((platform) => {
          const cutoff = byPlatform.get(platform);
          return (
            <li key={platform}>
              <AudienceCutoffForm
                platform={platform}
                label={PLATFORM_RULES[platform].label}
                bps={cutoff?.minViewsBps ?? null}
              />
              {cutoff && cutoff.minViewsBps !== null && (
                <p className="mt-1 text-[0.8125rem] text-muted">
                  Set {formatDateTime(cutoff.updatedAt)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}

// Verified platforms --------------------------------------------------------------------

function VerifiedPlatforms({
  platforms,
  total,
  page,
  clickRates,
  hrefFor,
}: {
  clickRates: Map<string, ClickRateFigures>;
  platforms: VerifiedPlatform[];
  total: number;
  page: number;
  hrefFor: (page: number) => string;
}) {
  return (
    <SectionCard
      id="verified-platforms-title"
      anchor={VERIFIED_PLATFORMS_ANCHOR}
      title="Verified platforms"
      className="mt-6"
      aside={<Count count={total} label="verified" />}
    >
      <p className="border-b border-hairline px-4 py-3 text-[0.8125rem] text-muted sm:px-5">
        Never checked first, then the oldest check. Open the profile and add a
        check with what you see now.
      </p>
      <SharedCheckForms>
        {total === 0 ? (
          <p className="px-4 py-4 text-sm text-muted sm:px-5">
            No verified platforms yet.
          </p>
        ) : (
          <ul className="divide-y divide-hairline">
            {platforms.map((p) => (
              <li
                key={`${p.creator.userId}-${p.platform}`}
                className="p-4 sm:p-5"
              >
                <PlatformHeading
                  platform={p.platform}
                  handle={p.handle}
                  creator={p.creator}
                  detail={
                    p.verifiedFollowerCount === null
                      ? undefined
                      : `${p.verifiedFollowerCount.toLocaleString("en-NG")} followers`
                  }
                />
                <LastFigures
                  figures={{
                    state: p.state,
                    medianViews: p.medianViews,
                    postCount: null,
                    // The check's own count: its median goes with it, not
                    // with a later verification's.
                    followerCount: p.audienceFollowerCount,
                    checkedAt: p.checkedAt,
                  }}
                />
                <ClickRate
                  rate={clickRates.get(p.creator.userId)}
                  name="Clicks per 1,000 followers, all platforms"
                  className="mt-2 text-sm"
                />
                <details className="mt-3">
                  <summary className="link w-fit cursor-pointer text-sm font-medium">
                    Add a check
                  </summary>
                  <AudienceCheckForm
                    creatorId={p.creator.userId}
                    platform={p.platform}
                    idPrefix="verified"
                  />
                </details>
                {p.connected && (
                  <details className="mt-2">
                    <summary className="link w-fit cursor-pointer text-sm font-medium">
                      Verified by connecting: correct it
                    </summary>
                    <CorrectVerificationForm
                      requestId={p.verificationId}
                      idPrefix="correct"
                    />
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </SharedCheckForms>
      <Pagination
        framed
        page={page}
        pages={pageCount(total, VERIFIED_PLATFORMS_PAGE_SIZE)}
        total={total}
        pageSize={VERIFIED_PLATFORMS_PAGE_SIZE}
        noun={["platform", "platforms"]}
        hrefFor={hrefFor}
      />
    </SectionCard>
  );
}

// Shared pieces --------------------------------------------------------------------------

function Count({ count, label }: { count: number; label: string }) {
  return (
    <span className="rounded-full bg-surface-card px-2 py-0.5 text-xs font-semibold text-ink tabular-nums">
      {count.toLocaleString("en-NG")}
      <span className="sr-only"> {label}</span>
    </span>
  );
}

/** "TikTok: @handle", linking to the profile, over the creator's name. */
function PlatformHeading({
  platform,
  handle,
  creator,
  detail,
}: {
  platform: Platform;
  handle: string;
  creator: { displayName: string; slug: string | null };
  detail?: string;
}) {
  const rules = PLATFORM_RULES[platform];
  return (
    <div className="flex items-start gap-3">
      <PlatformIcon platform={platform} className="mt-1 size-5" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink">
          <a
            href={rules.profileUrl(handle)}
            target="_blank"
            rel="noopener noreferrer"
            className="link break-all"
          >
            {rules.label}: @{handle}
            <span className="sr-only"> (opens {rules.label})</span>
          </a>
        </p>
        <p className="text-sm text-muted">
          {creator.slug ? (
            <Link href={`/creators/${creator.slug}`} className="link">
              {creator.displayName}
            </Link>
          ) : (
            creator.displayName
          )}
          {detail && `, ${detail}`}
        </p>
      </div>
    </div>
  );
}

/** The latest check in words, its date, and the flag as a plain line. */
function LastFigures({ figures }: { figures: AudienceFigures }) {
  if (figures.state === "none") {
    return <p className="mt-2 text-sm text-muted">{AUDIENCE_NONE_TEXT}</p>;
  }
  // audienceText already gives "Not enough recent posts…" for that state.
  const text = audienceText(figures);
  const source = audienceSourceText(figures);
  return (
    <div className="mt-2 text-sm">
      {text && <p className="text-ink">{text}</p>}
      {figures.state === "low_views" && (
        <p className="font-semibold text-ink">{AUDIENCE_LOW_TEXT}</p>
      )}
      {source && <p className="text-muted">{source}</p>}
    </div>
  );
}
