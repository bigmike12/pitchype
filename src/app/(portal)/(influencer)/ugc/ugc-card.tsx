import {
  ArrowUpRight,
  BadgeCheck,
  CalendarClock,
  Gift,
  MapPin,
} from "lucide-react";
import Link from "next/link";

import { CoverImage } from "@/components/creators/cover-image";
import { toneFor } from "@/components/creators/creator-photo";
import { RatingSummary } from "@/components/ratings/rating-summary";
import { buttonVariants } from "@/components/ui/button";
import {
  creatorReceivesKobo,
  formatDay,
  placesLeftText,
  problemText,
} from "@/lib/campaign";
import type { CampaignListing } from "@/lib/db/campaigns";
import { formatNaira } from "@/lib/money";
import { stateLabel } from "@/lib/profile";
import { rightsSummary, ugcContentLine } from "@/lib/ugc";
import { cn } from "@/lib/utils";

/**
 * One open UGC job in a creator's list, laid out like a campaign card: a
 * pastel cover with the business's name, the title, what each creator makes,
 * the rights the business asks for, then the pay (with what the creator
 * receives after our fee), where and by when, and a View button. A UGC job
 * has no platforms to post on, so there are no platform chips. The whole
 * card is one link.
 */
export function UgcCard({
  campaign,
  nicheNames,
}: {
  campaign: CampaignListing;
  nicheNames: string[];
}) {
  const qualifies = campaign.problems.length === 0;
  const firstProblem = campaign.problems[0];
  const terms = campaign.ugc;
  const where =
    campaign.states.length === 0
      ? "Anywhere in Nigeria"
      : campaign.states.map((state) => stateLabel(state)).join(", ");

  return (
    <article className="relative flex flex-col overflow-hidden rounded-card panel hover:shadow-[0_0_0_1px_var(--color-hairline-strong),var(--shadow-lift)] motion-safe:transition-[box-shadow,transform] motion-safe:duration-300 motion-safe:hover:-translate-y-px has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-3 has-[a:focus-visible]:outline-ink has-[a:hover]:ring-field [&_a]:outline-none">
      <div className="relative">
        <CoverImage
          name={campaign.businessName}
          url={null}
          className="aspect-[16/7] rounded-none"
        />
        <div className="absolute inset-x-3 top-3 flex flex-wrap gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-ink shadow-card">
            UGC job
          </span>
          {qualifies && (
            <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-ink shadow-card">
              <BadgeCheck className="size-3.5" aria-hidden="true" />
              You qualify
            </span>
          )}
        </div>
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

        {nicheNames.length > 0 && (
          <ul aria-label="Niches" className="flex flex-wrap gap-1.5">
            {nicheNames.slice(0, 2).map((name) => (
              <li
                key={name}
                className="rounded-full bg-surface-soft px-2.5 py-1 text-xs font-medium text-ink ring-1 ring-hairline"
              >
                {name}
              </li>
            ))}
          </ul>
        )}

        {terms && (
          <div className="space-y-1.5 text-sm">
            <p className="text-ink">
              <span className="font-medium">Each creator makes: </span>
              {ugcContentLine(terms)}
            </p>
            <p className="line-clamp-2 text-xs text-muted">
              <span className="font-medium text-ink">Rights: </span>
              {rightsSummary(terms).join(", ")}
            </p>
          </div>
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

      {campaign.priceKobo !== null && (
        <div className="border-t border-hairline px-5 pt-4 pb-5">
          <div className="flex items-end justify-between gap-3">
            <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
              <Gift className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                Per creator ·{" "}
                {placesLeftText(campaign.places, campaign.placesTaken)}
              </span>
            </p>
            <p className="shrink-0 text-right">
              <span className="block font-display text-2xl leading-none font-semibold tracking-[-0.02em] text-ink tabular-nums">
                {formatNaira(campaign.priceKobo)}
              </span>
              <span className="mt-1.5 block text-xs text-muted">
                You receive{" "}
                {formatNaira(creatorReceivesKobo(campaign.priceKobo))}
              </span>
            </p>
          </div>
        </div>
      )}

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-hairline bg-surface-soft/60 px-5 py-3">
        <ul className="min-w-0 space-y-1 text-xs text-muted">
          <li className="flex items-center gap-1.5">
            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{where}</span>
          </li>
          <li className="flex items-center gap-1.5">
            <CalendarClock className="size-3.5 shrink-0" aria-hidden="true" />
            Apply by {formatDay(campaign.applicationsCloseOn)}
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
