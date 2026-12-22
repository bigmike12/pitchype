import {
  ArrowUpRight,
  BadgeCheck,
  CalendarClock,
  Gift,
  MapPin,
  MousePointerClick,
} from "lucide-react";
import Link from "next/link";

import { CoverImage } from "@/components/creators/cover-image";
import { toneFor } from "@/components/creators/creator-photo";
import { PlatformIcon } from "@/components/creators/platform-icon";
import { RatingSummary } from "@/components/ratings/rating-summary";
import { buttonVariants } from "@/components/ui/button";
import {
  creatorReceivesKobo,
  deliverableText,
  formatDay,
  placesLeftText,
  problemText,
} from "@/lib/campaign";
import type { CampaignListing } from "@/lib/db/campaigns";
import { formatNaira } from "@/lib/money";
import { PLATFORM_RULES } from "@/lib/creator-profile";
import { stateLabel } from "@/lib/profile";
import { cn } from "@/lib/utils";

/**
 * One open campaign in a creator's list, laid out as a card: a pastel cover
 * with the business's name, the niches and platforms, the title, what to
 * post, then the pay (with what the creator receives after our fee), where
 * and by when, and a View button. Says whether the creator qualifies, and
 * the first reason when they don't. The whole card is one link.
 */
export function CampaignCard({
  campaign,
  nicheNames,
}: {
  campaign: CampaignListing;
  nicheNames: string[];
}) {
  const qualifies = campaign.problems.length === 0;
  const firstProblem = campaign.problems[0];
  // Pay-per-click campaigns get a violet ring and a "Pay per click" badge,
  // so they can't be mistaken for a fixed-price job at a glance.
  const perClick = campaign.paymentModel === "per_click";
  const where =
    campaign.states.length === 0
      ? "Anywhere in Nigeria"
      : campaign.states.map((state) => stateLabel(state)).join(", ");

  return (
    <article
      className={cn(
        "relative flex flex-col overflow-hidden rounded-card panel hover:shadow-[0_0_0_1px_var(--color-hairline-strong),var(--shadow-lift)] motion-safe:transition-[box-shadow,transform] motion-safe:duration-300 motion-safe:hover:-translate-y-px has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-3 has-[a:focus-visible]:outline-ink has-[a:hover]:ring-field [&_a]:outline-none",
        perClick && "ring-1 ring-brand-violet/40",
      )}
    >
      <div className="relative">
        <CoverImage
          name={campaign.businessName}
          url={null}
          className="aspect-[16/7] rounded-none"
        />
        {(perClick || qualifies) && (
          <div className="absolute inset-x-3 top-3 flex flex-wrap gap-1.5">
            {perClick && (
              <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-ink shadow-card ring-1 ring-brand-violet/40">
                <MousePointerClick className="size-3.5" aria-hidden="true" />
                Pay per click
              </span>
            )}
            {qualifies && (
              <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-ink shadow-card">
                <BadgeCheck className="size-3.5" aria-hidden="true" />
                You qualify
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3.5 p-5">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className={cn(
              "grid size-8 shrink-0 place-items-center rounded-control text-sm font-semibold text-ink",
              toneFor(campaign.businessName),
            )}
          >
            {campaign.businessName.trim().charAt(0).toUpperCase()}
          </span>
          <p className="min-w-0 flex-1">
            <span className="block truncate text-[0.8125rem] font-medium text-ink">
              {campaign.businessName}
            </span>
            <span className="block truncate text-xs text-muted">
              {campaign.businessCity}, {stateLabel(campaign.businessState)}
            </span>
            {/* Only with an average: "Not enough ratings yet" on most cards
                would be noise; the campaign page says it. */}
            {campaign.businessRating?.average != null && (
              <RatingSummary
                summary={campaign.businessRating}
                className="mt-0.5 flex text-xs"
              />
            )}
          </p>
        </div>

        <h2 className="line-clamp-2 text-lg leading-snug font-semibold">
          <Link
            href={`/campaigns/${campaign.id}`}
            className="after:absolute after:inset-0 after:rounded-card"
          >
            {campaign.title}
          </Link>
        </h2>

        {(nicheNames.length > 0 || campaign.platforms.length > 0) && (
          <ul
            aria-label="Niches and platforms"
            className="flex flex-wrap gap-1.5"
          >
            {nicheNames.slice(0, 2).map((name) => (
              <li
                key={name}
                className="rounded-full bg-surface-soft px-2.5 py-1 text-xs font-medium text-ink ring-1 ring-hairline"
              >
                {name}
              </li>
            ))}
            {campaign.platforms.map(({ platform }) => (
              <li
                key={platform}
                className="inline-flex items-center gap-1.5 rounded-full bg-surface-soft px-2.5 py-1 text-xs font-medium text-ink ring-1 ring-hairline"
              >
                <PlatformIcon platform={platform} className="size-3.5" />
                {PLATFORM_RULES[platform].label}
              </li>
            ))}
          </ul>
        )}

        {campaign.deliverables.length > 0 && (
          <p className="text-sm text-muted">
            <span className="font-medium text-ink">What you post: </span>
            {campaign.deliverables.map(deliverableText).join(", ")}
          </p>
        )}

        {!qualifies && firstProblem && (
          <p className="rounded-lg bg-surface-card px-3 py-2 text-[0.8125rem] text-ink">
            Not for you yet:{" "}
            {problemText(firstProblem, { nicheNames, states: campaign.states })}
            {campaign.problems.length > 1 &&
              ` (+${campaign.problems.length - 1} more)`}
          </p>
        )}
      </div>

      <div className="border-t border-hairline px-5 pt-4 pb-5">
        <div className="flex items-end justify-between gap-3">
          <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
            <Gift className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {perClick ? "Per click" : "Per creator"} ·{" "}
              {placesLeftText(campaign.places, campaign.placesTaken)}
            </span>
          </p>
          {campaign.paymentModel === "per_click" &&
          campaign.cpcKobo !== null &&
          campaign.priceKobo !== null ? (
            <p className="shrink-0 text-right">
              <span className="block font-display text-2xl leading-none font-semibold tracking-[-0.02em] text-ink tabular-nums">
                {formatNaira(campaign.cpcKobo)}
                <span className="text-sm font-normal text-muted"> a click</span>
              </span>
              <span className="mt-1.5 block text-xs text-muted">
                Up to {formatNaira(campaign.priceKobo)}
              </span>
            </p>
          ) : (
            campaign.priceKobo !== null && (
              <p className="shrink-0 text-right">
                <span className="block font-display text-2xl leading-none font-semibold tracking-[-0.02em] text-ink tabular-nums">
                  {formatNaira(campaign.priceKobo)}
                </span>
                <span className="mt-1.5 block text-xs text-muted">
                  You receive{" "}
                  {formatNaira(creatorReceivesKobo(campaign.priceKobo))}
                </span>
              </p>
            )
          )}
        </div>
      </div>

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-hairline bg-surface-soft/60 px-5 py-3">
        <ul className="min-w-0 space-y-1 text-xs text-muted">
          <li className="flex items-center gap-1.5">
            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{where}</span>
          </li>
          <li className="flex items-center gap-1.5">
            <CalendarClock className="size-3.5 shrink-0" aria-hidden="true" />
            Application deadline {formatDay(campaign.applicationsCloseOn)}
          </li>
        </ul>
        <span
          aria-hidden="true"
          className={buttonVariants({ variant: "secondary", size: "sm" })}
        >
          View
          <ArrowUpRight className="size-4" />
        </span>
      </div>
    </article>
  );
}
