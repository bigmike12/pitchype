import { BadgeCheck, Info } from "lucide-react";

import { Callout } from "@/components/ui/callout";
import {
  AUDIENCE_LOW_TEXT,
  AUDIENCE_NONE_TEXT,
  audienceSourceText,
  audienceText,
  type AudienceFigures,
} from "@/lib/audience";
import {
  FOLLOWER_RANGE_LABELS,
  PLATFORM_RULES,
  followersSourceText,
  followersText,
  type PlatformListing,
} from "@/lib/creator-profile";
import { cn } from "@/lib/utils";

import { PlatformIcon } from "./platform-icon";

export function VerifiedMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-brand-mint px-2 py-0.5 text-xs font-semibold text-ink",
        className,
      )}
    >
      <BadgeCheck className="size-3.5" aria-hidden="true" />
      Verified
    </span>
  );
}

/**
 * The compact version on directory cards and applicants: icon, range,
 * verified tick and, for businesses and admins, one short line on views.
 */
export function PlatformSummary({
  platforms,
}: {
  platforms: PlatformListing[];
}) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-ink">
      {platforms.map((p) => (
        <li key={p.platform} className="min-w-0">
          <span className="inline-flex items-center gap-1.5">
            <PlatformIcon platform={p.platform} />
            <span className="sr-only">{PLATFORM_RULES[p.platform].label}:</span>
            <span className="font-medium">
              {p.verified && p.verifiedFollowerCount !== null
                ? compactCount(p.verifiedFollowerCount)
                : p.followerRange
                  ? FOLLOWER_RANGE_LABELS[p.followerRange]
                  : "–"}
            </span>
            {p.verified && (
              <>
                {/* A solid coral seal with a white tick, so verified accounts
                    stand out on a card at a glance. */}
                <BadgeCheck
                  className="size-[1.125rem] fill-brand-coral text-white"
                  aria-hidden="true"
                />
                <span className="sr-only">verified</span>
              </>
            )}
          </span>
          {p.audience && <AudienceLine audience={p.audience} />}
        </li>
      ))}
    </ul>
  );
}

/** The full version on a profile page. Handles appear only when the viewer may see them. */
export function PlatformDetails({
  platforms,
}: {
  platforms: PlatformListing[];
}) {
  return (
    <ul className="divide-y divide-hairline rounded-card panel">
      {platforms.map((p) => {
        const rules = PLATFORM_RULES[p.platform];
        return (
          <li key={p.platform} className="flex items-start gap-4 p-4 sm:p-5">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-card text-ink">
              <PlatformIcon platform={p.platform} className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h3 className="font-semibold text-ink">{rules.label}</h3>
                {p.handle && (
                  <a
                    href={rules.profileUrl(p.handle)}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="link text-sm break-all"
                  >
                    @{p.handle}
                    <span className="sr-only"> (opens {rules.label})</span>
                  </a>
                )}
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-ink">
                <span className="font-medium">{followersText(p)}</span>
                {p.verified && <VerifiedMark />}
              </p>
              <p className="mt-0.5 text-sm text-muted">
                {followersSourceText(p)}
              </p>
              {p.audience && <AudienceDetails audience={p.audience} />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * One line under a platform on a card: the flag, or the median views. Nothing
 * with no check, or with too few posts to go on (that median isn't a figure
 * we stand behind; the profile says why).
 */
function AudienceLine({ audience }: { audience: AudienceFigures }) {
  if (audience.state === "low_views") {
    return (
      <span className="mt-0.5 block text-xs font-medium text-ink">
        {AUDIENCE_LOW_TEXT}
      </span>
    );
  }
  if (audience.state !== "fits" || audience.medianViews === null) return null;
  return (
    <span className="mt-0.5 block text-xs text-muted">
      ≈{compactCount(audience.medianViews)}{" "}
      {audience.medianViews === 1 ? "view" : "views"}/post
    </span>
  );
}

/**
 * The views figures on a profile (businesses and admins): the figures or why
 * there are none, who checked them and when, and the flag as a neutral note.
 */
function AudienceDetails({ audience }: { audience: AudienceFigures }) {
  if (audience.state === "none") {
    return <p className="mt-3 text-sm text-muted">{AUDIENCE_NONE_TEXT}</p>;
  }
  const text = audienceText(audience);
  const source = audienceSourceText(audience);
  return (
    <div className="mt-3">
      {text && (
        <p
          className={
            audience.state === "not_enough_posts"
              ? "text-sm text-muted"
              : "font-medium text-ink"
          }
        >
          {text}
        </p>
      )}
      {source && <p className="mt-0.5 text-sm text-muted">{source}</p>}
      {audience.state === "low_views" && (
        // A well inside the platform's row, not a second panel.
        <Callout
          tone="info"
          icon={Info}
          title={AUDIENCE_LOW_TEXT}
          className="mt-3 bg-canvas p-3 shadow-none sm:p-3"
        />
      )}
    </div>
  );
}

/** 12400 → "12.4K", for the tight space on cards. */
function compactCount(count: number) {
  return new Intl.NumberFormat("en-NG", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(count);
}
