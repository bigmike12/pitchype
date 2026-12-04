import { CircleAlert, Info } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { CreatorPhoto } from "@/components/creators/creator-photo";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
} from "@/components/ui/skeleton";
import { requireRole } from "@/lib/auth";
import {
  listHeroCreators,
  listHomeCreatorPicks,
  searchCreators,
  type CreatorCard,
  type PickRefusal,
} from "@/lib/db/creators";
import { stateLabel } from "@/lib/profile";
import { SEARCH_MAX, parseSearch } from "@/lib/search";

import {
  addHomeCreatorAction,
  moveHomeCreatorAction,
  removeHomeCreatorAction,
} from "../actions";

export const metadata: Metadata = { title: "Home page creators" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const MAX_PICKS = 4;
// Search results shown under "Add a creator".
const RESULTS = 12;

const REFUSALS: Record<PickRefusal, string> = {
  too_many_picks: "Four creators are already picked. Remove one first.",
  duplicate_pick: "That creator is already picked.",
  creator_not_eligible:
    "Only creators listed in the directory with a profile photo can be picked.",
};

export default function HomeCreatorsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <div className="max-w-4xl">
      <Suspense
        fallback={
          <PageLoading label="Loading home page creators…">
            <HeaderSkeleton />
            <div className="space-y-3">
              <PanelSkeleton lines={4} />
              <PanelSkeleton lines={3} />
              <PanelSkeleton lines={2} />
            </div>
          </PageLoading>
        }
      >
        <HomeCreators searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function HomeCreators({ searchParams }: { searchParams: SearchParams }) {
  await requireRole("admin");
  const query = await searchParams;
  const search = parseSearch(query.q);
  const error = typeof query.error === "string" ? query.error : "";

  const [picks, shown, results] = await Promise.all([
    listHomeCreatorPicks(),
    listHeroCreators(),
    search
      ? searchCreators({ search, sort: "verified", page: 1 }).then((r) =>
          r.creators.filter((c) => c.photoUrl !== null).slice(0, RESULTS),
        )
      : Promise.resolve([] as CreatorCard[]),
  ]);
  const shownSlugs = new Set(shown.map((creator) => creator.slug));
  const pickedSlugs = new Set(picks.map((pick) => pick.slug));
  const full = picks.length >= MAX_PICKS;

  return (
    <>
      <PageHeader
        title="Home page creators"
        lead="The four creators on the home page. Pick up to four, in order; any place left empty fills itself, verified first."
      />

      <div className="space-y-4">
        {error in REFUSALS && (
          <Callout
            tone="danger"
            icon={CircleAlert}
            title={REFUSALS[error as PickRefusal]}
          />
        )}

        <SectionCard id="shown-title" title="On the home page now" padded>
          {shown.length === MAX_PICKS ? (
            <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {shown.map((creator) => (
                <li key={creator.slug}>
                  <CreatorPhoto
                    name={creator.displayName}
                    url={creator.photoUrl}
                    sizes="(min-width: 1024px) 12rem, 45vw"
                    className="aspect-[4/5]"
                  />
                  <p className="mt-2 truncate font-semibold text-ink">
                    {creator.displayName}
                  </p>
                  <p
                    className={
                      creator.picked
                        ? "text-sm font-medium text-brand-violet"
                        : "text-sm text-muted"
                    }
                  >
                    {creator.picked ? "Picked" : "Automatic"}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-body">
              Fewer than four listed creators have a profile photo, so the home
              page shows sample photos instead. Picks show once four creators
              have one.
            </p>
          )}
        </SectionCard>

        <SectionCard
          id="picks-title"
          title="Your picks"
          aside={
            <span className="text-muted">
              {picks.length} of {MAX_PICKS}
            </span>
          }
        >
          {picks.length === 0 ? (
            <p className="p-4 text-body sm:px-5">
              No picks yet. The home page fills itself, verified first.
            </p>
          ) : (
            <ol className="divide-y divide-hairline">
              {picks.map((pick, index) => (
                <li
                  key={pick.slug}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:px-5"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="w-5 shrink-0 text-sm text-muted tabular-nums">
                      {index + 1}
                    </span>
                    <CreatorPhoto
                      name={pick.displayName}
                      url={pick.photoUrl}
                      sizes="3rem"
                      className="size-12 shrink-0"
                    />
                    <div className="min-w-0">
                      <Link
                        href={`/creators/${pick.slug}`}
                        className="block truncate font-semibold text-ink hover:underline"
                      >
                        {pick.displayName}
                      </Link>
                      <p className="truncate text-sm text-muted">
                        {shownSlugs.has(pick.slug)
                          ? pick.city
                          : "Not on the home page right now: not listed, or no photo"}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:shrink-0">
                    <PickButton
                      action={moveHomeCreatorAction}
                      slug={pick.slug}
                      direction="up"
                      disabled={index === 0}
                    >
                      Move up
                    </PickButton>
                    <PickButton
                      action={moveHomeCreatorAction}
                      slug={pick.slug}
                      direction="down"
                      disabled={index === picks.length - 1}
                    >
                      Move down
                    </PickButton>
                    <PickButton
                      action={removeHomeCreatorAction}
                      slug={pick.slug}
                    >
                      Remove
                    </PickButton>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </SectionCard>

        <SectionCard id="add-title" title="Add a creator">
          <form
            role="search"
            aria-label="Find a creator to pick"
            className="flex flex-col gap-2 border-b border-hairline p-4 sm:flex-row sm:px-5"
          >
            <label htmlFor="pick-q" className="sr-only">
              Name, city or niche
            </label>
            <input
              id="pick-q"
              name="q"
              type="search"
              maxLength={SEARCH_MAX}
              defaultValue={search ?? ""}
              placeholder="Name, city or niche"
              className="h-11 w-full rounded-control border border-field sm:flex-1 bg-surface px-4 text-base text-ink placeholder:text-muted focus-visible:border-ink focus-visible:outline-none"
            />
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>
          {full && (
            <div className="border-b border-hairline p-4 sm:px-5">
              <Callout
                tone="info"
                icon={Info}
                title="Four creators are picked. Remove one to add another."
              />
            </div>
          )}
          {search && results.length === 0 && (
            <p className="p-4 text-body sm:px-5">
              No listed creators with a profile photo match “{search}”.
            </p>
          )}
          {results.length > 0 && (
            <ul className="divide-y divide-hairline">
              {results.map((creator) => {
                const picked = pickedSlugs.has(creator.slug);
                return (
                  <li
                    key={creator.slug}
                    className="flex items-center gap-3 p-4 sm:px-5"
                  >
                    <CreatorPhoto
                      name={creator.displayName}
                      url={creator.photoUrl}
                      sizes="3rem"
                      className="size-12 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-ink">
                        {creator.displayName}
                      </p>
                      <p className="truncate text-sm text-muted">
                        {creator.city || stateLabel(creator.state)}
                        {creator.platforms.some((p) => p.verified) &&
                          " · Verified"}
                      </p>
                    </div>
                    <PickButton
                      action={addHomeCreatorAction}
                      slug={creator.slug}
                      disabled={picked || full}
                    >
                      {picked ? "Picked" : "Add"}
                    </PickButton>
                  </li>
                );
              })}
            </ul>
          )}
          {!search && (
            <p className="p-4 text-sm text-muted sm:px-5">
              Search for a creator by name, city or niche.
            </p>
          )}
        </SectionCard>
      </div>
    </>
  );
}

function PickButton({
  action,
  slug,
  direction,
  disabled,
  children,
}: {
  action: (form: FormData) => Promise<void>;
  slug: string;
  direction?: "up" | "down";
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <form action={action}>
      <input type="hidden" name="slug" value={slug} />
      {direction && <input type="hidden" name="direction" value={direction} />}
      <Button type="submit" variant="secondary" size="sm" disabled={disabled}>
        {children}
      </Button>
    </form>
  );
}
