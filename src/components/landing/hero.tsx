import { ArrowRight, BadgeCheck, Search, TrendingUp } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { PlatformIcon } from "@/components/creators/platform-icon";
import { Button } from "@/components/ui/button";
import {
  FOLLOWER_RANGE_LABELS,
  FOLLOWER_RANGES,
  PLATFORM_RULES,
  followersText,
  type Platform,
  type PlatformListing,
} from "@/lib/creator-profile";
import {
  listHeroCreators,
  listNiches,
  type HeroCreator,
  type Niche,
} from "@/lib/db/creators";
import { stateLabel } from "@/lib/profile";
import { SEARCH_MAX } from "@/lib/search";

import { PlatformPicker } from "./platform-picker";

const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

// Four cards: one row from 1024px, two by two below that.
const CARD_COUNT = 4;
// Niches offered as one-tap searches beside the two sort chips.
const QUICK_NICHES = 4;

// Until four real creators have a photo, the cards are the landing page's
// sample photos (fictional people, generated for the site). They carry no
// name, followers or price, and link to a search for their niche, so nothing
// suggests they are people you can hire.
const SAMPLES: { src: string; niche: string; platform: Platform }[] = [
  { src: "creator-fashion", niche: "Fashion", platform: "tiktok" },
  { src: "creator-food", niche: "Food", platform: "instagram" },
  { src: "creator-beauty", niche: "Beauty", platform: "instagram" },
  { src: "creator-tech", niche: "Tech", platform: "tiktok" },
];

const CARD_SIZES = "(min-width: 1024px) 18rem, 46vw";

// The bottom of each self-reported range, to rank a creator's platforms.
const RANGE_FLOOR = [1_000, 5_000, 10_000, 50_000, 100_000];

/** The platform to show on a card: the biggest audience, verified first. */
function leadPlatform(platforms: PlatformListing[]): PlatformListing | null {
  const size = (listing: PlatformListing) =>
    listing.verifiedFollowerCount ??
    (listing.followerRange
      ? RANGE_FLOOR[FOLLOWER_RANGES.indexOf(listing.followerRange)]
      : 0);
  return (
    [...platforms].sort(
      (a, b) => Number(b.verified) - Number(a.verified) || size(b) - size(a),
    )[0] ?? null
  );
}

const compact = new Intl.NumberFormat("en-NG", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** "12.4K" when verified, "10K–50K" when self-reported. */
function followersShort(listing: PlatformListing): string | null {
  if (listing.verified && listing.verifiedFollowerCount !== null) {
    return compact.format(listing.verifiedFollowerCount);
  }
  return listing.followerRange
    ? FOLLOWER_RANGE_LABELS[listing.followerRange]
    : null;
}

async function loadHero(): Promise<{
  niches: Niche[];
  creators: HeroCreator[];
}> {
  // Either lookup failing still leaves a working search and the samples.
  const [niches, creators] = await Promise.allSettled([
    listNiches(),
    listHeroCreators(),
  ]);
  for (const result of [niches, creators]) {
    if (result.status === "rejected") {
      console.error(
        "hero: lookup failed",
        result.reason instanceof Error ? result.reason.message : result.reason,
      );
    }
  }
  return {
    niches: niches.status === "fulfilled" ? niches.value : [],
    creators: creators.status === "fulfilled" ? creators.value : [],
  };
}

/**
 * The first screen: an ink panel with the headline, the creator search and a
 * row of real creators from the directory, so a visitor sees the people
 * before reading about the product. Both sides have a way in: businesses
 * search, creators sign up from the line under the cards.
 */
export async function Hero() {
  const { niches, creators } = await loadHero();
  const real = creators.length === CARD_COUNT;
  // Cards carry niche slugs; show their names, like the directory does.
  const nicheName = new Map(niches.map((n) => [n.slug, n.name]));

  return (
    <section aria-labelledby="hero-title" className="px-2 pt-3 sm:px-4 sm:pt-4">
      <div className="relative isolate mx-auto max-w-[90rem] overflow-hidden rounded-frame aurora-dark motion-safe:animate-aurora on-dark">
        <div className="container-page pt-12 pb-8 text-center sm:pt-16 sm:pb-10 lg:pt-20 lg:pb-12">
          {/* One block per sentence so lines never break across the full stop. */}
          <h1
            id="hero-title"
            className="mx-auto max-w-[22ch] text-display-xl text-white enter"
            style={delay(60)}
          >
            <span className="block">Brand deals that pay.</span>{" "}
            <span className="block text-gradient-light">Every time.</span>
          </h1>
          <p
            className="mx-auto mt-5 max-w-[36rem] text-lg text-white/75 sm:text-xl enter"
            style={delay(120)}
          >
            Businesses hire creators on Pitchype. We hold the payment until the
            work is done, so creators get paid and businesses get the work.
          </p>

          <div className="enter" style={delay(170)}>
            <SearchPill />
            <QuickChips niches={niches.slice(0, QUICK_NICHES)} />
          </div>

          <ul
            aria-label={real ? "Creators on Pitchype" : "Browse creators"}
            className="mt-10 grid grid-cols-2 gap-3 text-left sm:gap-4 lg:mt-12 lg:grid-cols-4 enter"
            style={delay(230)}
          >
            {real
              ? creators.map((creator, index) => (
                  <li key={creator.slug}>
                    <RealCard
                      creator={creator}
                      nicheNames={creator.niches.flatMap(
                        (slug) => nicheName.get(slug) ?? [],
                      )}
                      priority={index < 2}
                    />
                  </li>
                ))
              : SAMPLES.map((sample, index) => (
                  <li key={sample.src}>
                    <SampleCard sample={sample} priority={index < 2} />
                  </li>
                ))}
          </ul>

          <div
            className={`mt-6 flex flex-col items-center gap-3 text-sm sm:flex-row ${real ? "justify-between" : "justify-center"}`}
          >
            {real && (
              <p className="text-white/60">
                Follower counts are self-reported unless marked verified.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
              <HeroLink href="/creators">Browse all creators</HeroLink>
              <HeroLink href="/signup?role=influencer">
                Are you a creator? Get paid for content
              </HeroLink>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** A plain GET form to the directory, so it works without JavaScript. */
function SearchPill() {
  return (
    <form
      action="/creators"
      role="search"
      aria-label="Find creators"
      className="mx-auto mt-8 flex max-w-[52rem] flex-col gap-2 rounded-panel bg-surface p-2 text-left shadow-pop sm:mt-10 sm:flex-row sm:items-center sm:rounded-full"
    >
      <PlatformPicker />
      <label htmlFor="hero-q" className="sr-only">
        Name, place or niche
      </label>
      <div className="relative flex-1">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted"
        />
        <input
          id="hero-q"
          name="q"
          type="search"
          maxLength={SEARCH_MAX}
          placeholder="Try fashion, food or Lagos"
          className="block h-12 w-full rounded-control bg-surface pr-3 pl-12 text-base text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-violet sm:rounded-full sm:text-lg"
        />
      </div>
      <Button
        type="submit"
        size="lg"
        className="h-12 bg-brand-coral px-7 text-ink hover:bg-brand-coral/90 sm:rounded-full"
      >
        <Search aria-hidden="true" />
        Search
      </Button>
    </form>
  );
}

const chipClass =
  "inline-flex min-h-11 shrink-0 snap-start items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 text-sm font-medium text-white hover:bg-white/[0.12] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-safe:transition-colors";

/** Real directory filters, one tap each. One swipeable line on phones. */
function QuickChips({ niches }: { niches: Niche[] }) {
  return (
    <ul
      aria-label="Popular searches"
      className="-mx-4 mt-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0"
    >
      <li className="shrink-0">
        <Link href="/creators?sort=verified" className={chipClass}>
          <BadgeCheck aria-hidden="true" className="size-4" />
          Verified first
        </Link>
      </li>
      <li className="shrink-0">
        <Link href="/creators?sort=followers" className={chipClass}>
          <TrendingUp aria-hidden="true" className="size-4" />
          Most followers
        </Link>
      </li>
      {niches.map((niche) => (
        <li key={niche.slug} className="shrink-0">
          <Link
            href={`/creators?niche=${encodeURIComponent(niche.slug)}`}
            className={chipClass}
          >
            {niche.name}
          </Link>
        </li>
      ))}
    </ul>
  );
}

const cardClass =
  "group relative block aspect-[4/5] overflow-hidden rounded-panel bg-white/5 ring-1 ring-white/10 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-white motion-safe:transition-transform motion-safe:duration-300 motion-safe:hover:-translate-y-px";

// Dark enough at the bottom for white text over any photo.
const shade =
  "pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-ink/90 via-ink/45 to-transparent";

function RealCard({
  creator,
  nicheNames,
  priority,
}: {
  creator: HeroCreator;
  nicheNames: string[];
  priority: boolean;
}) {
  const lead = leadPlatform(creator.platforms);
  const followers = lead ? followersShort(lead) : null;
  const place = creator.city || stateLabel(creator.state);
  const line = [nicheNames.slice(0, 2).join(", "), place]
    .filter(Boolean)
    .join(" · ");

  return (
    <Link href={`/creators/${creator.slug}`} className={cardClass}>
      {creator.photoUrl && (
        <Image
          src={creator.photoUrl}
          alt=""
          fill
          sizes={CARD_SIZES}
          unoptimized
          priority={priority}
          className="object-cover"
        />
      )}
      {lead && (
        <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-ink/70 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-sm">
          <span aria-hidden="true" className="inline-flex items-center gap-1.5">
            <PlatformIcon platform={lead.platform} className="size-3.5" />
            {followers}
            {lead.verified && <BadgeCheck className="size-3.5" />}
          </span>
          <span className="sr-only">
            {`${PLATFORM_RULES[lead.platform].label}, ${followersText(lead)}, ${lead.verified ? "verified" : "self-reported"}.`}
          </span>
        </span>
      )}
      <span className={shade} />
      <span className="absolute inset-x-0 bottom-0 block p-3 sm:p-4">
        <span className="block truncate font-semibold text-white sm:text-lg">
          {creator.displayName}
        </span>
        <span className="block truncate text-sm text-white/75">{line}</span>
      </span>
    </Link>
  );
}

function SampleCard({
  sample,
  priority,
}: {
  sample: (typeof SAMPLES)[number];
  priority: boolean;
}) {
  return (
    <Link
      href={`/creators?q=${encodeURIComponent(sample.niche)}`}
      className={cardClass}
    >
      <Image
        src={`/hero/${sample.src}.webp`}
        alt=""
        fill
        sizes={CARD_SIZES}
        priority={priority}
        className="object-cover"
      />
      <span
        aria-hidden="true"
        className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-ink/70 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-sm"
      >
        <PlatformIcon platform={sample.platform} className="size-3.5" />
        {PLATFORM_RULES[sample.platform].label}
      </span>
      <span className={shade} />
      <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-3 sm:p-4">
        <span className="block font-semibold text-white sm:text-lg">
          {`${sample.niche} creators`}
        </span>
        <ArrowRight
          aria-hidden="true"
          className="mb-1 size-4 shrink-0 text-white motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
        />
      </span>
    </Link>
  );
}

function HeroLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="group inline-flex min-h-11 items-center gap-1 font-semibold text-white underline-offset-4 hover:underline"
    >
      {children}
      <ArrowRight
        aria-hidden="true"
        className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
      />
    </Link>
  );
}
