import { EyeOff, Globe, PencilLine } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { effectiveVerification, recheckView } from "@/lib/audience";
import { requireRole } from "@/lib/auth";
import {
  PLATFORMS,
  publishProblems,
  verificationView,
} from "@/lib/creator-profile";
import { ShareProfileButton } from "@/components/creators/share-profile-button";
import {
  getOwnCreatorProfile,
  listNiches,
  listOwnSamples,
  type OwnCreatorProfile,
} from "@/lib/db/creators";
import {
  listOwnCardPlatforms,
  listOwnRateLines,
  type OwnRateLine,
} from "@/lib/db/rate-card";
import { listOwnAudience } from "@/lib/db/audience";
import { ownSocialConnections } from "@/lib/db/social";
import { listOwnVerificationRequests } from "@/lib/db/verification";
import { KOBO_PER_NAIRA } from "@/lib/money";
import { CONTACT_EMAIL, SITE_URL } from "@/lib/site";
import { connectNotice, socialCardView } from "@/lib/social-card";
import { connectConfigured } from "@/lib/social-connect";
import type { SocialPlatform } from "@/lib/social-rows";

import { AboutForm } from "./about-form";
import { setIndexingAction, setPublishedAction } from "./actions";
import { CoverForm } from "./cover-form";
import { PhotoForm } from "./photo-form";
import { PlatformCard } from "./platform-card";
import { ProfileTabs, type ProfileTab } from "./profile-tabs";
import { RateCardManager } from "./rate-card-manager";
import { SamplesManager } from "./samples-manager";
import { SocialConnection } from "./social-connection";
import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
  Skeleton,
} from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Your public profile" };

// The platforms a creator can connect, in the order their cards show.
const SOCIAL_PLATFORMS: SocialPlatform[] = ["tiktok", "youtube", "instagram"];

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function ProfilePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <div className="max-w-3xl">
      <Suspense
        fallback={
          <PageLoading label="Loading your profile…">
            <HeaderSkeleton />
            <Skeleton className="h-11 w-full max-w-md rounded-control" />
            <div className="space-y-4">
              <PanelSkeleton lines={2} />
              <PanelSkeleton lines={4} />
              <PanelSkeleton lines={3} />
              <PanelSkeleton lines={3} />
            </div>
          </PageLoading>
        }
      >
        <ProfileEditor searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ProfileEditor({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireRole("influencer");
  const [profile, requests, niches, audiences, connections, query] =
    await Promise.all([
      getOwnCreatorProfile(user.id),
      listOwnVerificationRequests(user.id),
      listNiches(),
      listOwnAudience(),
      ownSocialConnections(),
      searchParams,
    ]);
  if (!profile) redirect("/onboarding");
  const [samples, rateLines, cardPlatforms] = await Promise.all([
    listOwnSamples(user.id, profile.mediaKey),
    listOwnRateLines(user.id),
    listOwnCardPlatforms(user.id),
  ]);
  const now = new Date();
  // The connect cards above the platforms; null where nothing is offered.
  const connectCards = SOCIAL_PLATFORMS.map((platform) => {
    const saved = profile.platforms.find((p) => p.platform === platform);
    const connection = connections.find((c) => c.platform === platform) ?? null;
    const view = socialCardView({
      platform,
      connection,
      platformHandle: saved?.handle ?? null,
      verified:
        saved !== undefined &&
        verificationView(requests, platform, saved.handle, now).verified !==
          null,
      configured: connectConfigured(process.env, platform),
    });
    return view
      ? {
          platform,
          view,
          // `?tiktok=`, `?youtube=` and `?instagram=` are where the sign-in routes leave
          // their result.
          notice: connectNotice(platform, query[platform], connection !== null),
        }
      : null;
  });

  const tabs: ProfileTab[] = [
    {
      value: "details",
      label: "Details",
      anchors: ["photo", "cover", "about"],
      content: (
        <>
          <Section id="photo" title="Photo">
            <PhotoForm name={profile.displayName} photoUrl={profile.photoUrl} />
          </Section>

          <Section
            id="cover"
            title="Cover"
            lead="The wide picture across the top of your page. Anyone can see it."
          >
            <CoverForm coverUrl={profile.coverUrl} />
          </Section>

          <Section id="about" title="About you">
            <AboutForm
              niches={niches}
              cardStartingRate={cardStartingRate(rateLines)}
              initial={{
                displayName: profile.displayName,
                bio: profile.bio ?? "",
                niches: profile.niches.join(","),
                state: profile.state,
                city: profile.city,
                startingRate: profile.startingRateKobo
                  ? (profile.startingRateKobo / KOBO_PER_NAIRA).toLocaleString(
                      "en-NG",
                    )
                  : "",
              }}
            />
          </Section>
        </>
      ),
    },
    {
      value: "rates",
      label: "Rate card",
      count: rateLines.filter((line) => line.active).length,
      anchors: ["rate-card"],
      content: (
        <Section
          id="rate-card"
          title="Rate card"
          lead="Your prices for what you offer. Brands tap a price on your page to send you a request; you choose whether to accept it, and nothing is paid until you do."
        >
          <RateCardManager lines={rateLines} platforms={cardPlatforms} />
        </Section>
      ),
    },
    {
      value: "work",
      label: "Your work",
      count: samples.length,
      anchors: ["samples"],
      content: (
        <Section
          id="samples"
          title="Your work"
          lead="Up to six pictures of work you’ve posted, shown on your page in this order. Anyone can see the pictures and captions; only businesses see the links to the posts, unless you switch post links on for your page under My page."
        >
          <SamplesManager samples={samples} />
        </Section>
      ),
    },
    {
      value: "accounts",
      label: "Platforms",
      count: profile.platforms.length,
      // Audience notices link to one platform's figures (#audience-tiktok).
      anchors: ["platforms", ...PLATFORMS.map((p) => `audience-${p}`)],
      content: (
        <Section
          id="platforms"
          title="Platforms"
          lead="Add each account you’d post on. Follower counts start as self-reported; verify an account to show the count we checked."
        >
          {connectCards.map(
            (card) =>
              card && (
                <SocialConnection
                  key={card.platform}
                  platform={card.platform}
                  view={card.view}
                  notice={card.notice}
                />
              ),
          )}
          <ul className="space-y-4">
            {PLATFORMS.map((platform) => {
              const saved =
                profile.platforms.find((p) => p.platform === platform) ?? null;
              const figures =
                audiences.find((a) => a.platform === platform) ?? null;
              return (
                <PlatformCard
                  key={platform}
                  platform={platform}
                  saved={saved}
                  verification={
                    saved
                      ? effectiveVerification(
                          verificationView(
                            requests,
                            platform,
                            saved.handle,
                            now,
                          ),
                          figures,
                        )
                      : null
                  }
                  audience={
                    figures
                      ? { figures, recheck: recheckView(figures, now) }
                      : null
                  }
                />
              );
            })}
          </ul>
        </Section>
      ),
    },
    {
      value: "sharing",
      label: "Sharing",
      anchors: ["sharing"],
      content: <Sharing profile={profile} />,
    },
  ];

  return (
    <>
      <PageHeader
        title="Your public profile"
        lead="This is what businesses see in the creator directory."
      />

      <VisibilityStatus profile={profile} />

      <div className="mt-4">
        <ProfileTabs tabs={tabs} />
      </div>
    </>
  );
}

/** The cheapest price switched on, as the starting-rate field shows it. */
function cardStartingRate(lines: OwnRateLine[]): string | null {
  const prices = lines.filter((l) => l.active).map((l) => l.priceKobo);
  if (prices.length === 0) return null;
  return (Math.min(...prices) / KOBO_PER_NAIRA).toLocaleString("en-NG");
}

/** One part of the editor; `id` is the anchor the home checklist links to. */
function Section({
  id,
  title,
  lead,
  children,
}: {
  id: string;
  title: string;
  lead?: string;
  children: ReactNode;
}) {
  return (
    <SectionCard
      anchor={id}
      id={`${id}-title`}
      title={title}
      padded
      className="scroll-mt-24"
    >
      {lead && <p className="mb-5 max-w-xl">{lead}</p>}
      {children}
    </SectionCard>
  );
}

/** Whether the profile shows in the directory right now. */
function isListed(profile: OwnCreatorProfile): boolean {
  const problems = publishProblems({
    niches: profile.niches,
    platformCount: profile.platforms.length,
  });
  return profile.published && !profile.hiddenReason && problems.length === 0;
}

/** Publish status and the publish button: above the tabs, so it's always in view. */
function VisibilityStatus({ profile }: { profile: OwnCreatorProfile }) {
  const problems = publishProblems({
    niches: profile.niches,
    platformCount: profile.platforms.length,
  });
  const listed = isListed(profile);

  return (
    <section aria-label="Visibility">
      {profile.hiddenReason ? (
        <Callout tone="danger" icon={EyeOff} title="Hidden by Pitchype">
          <p>
            Your profile isn’t in the directory. If you think this is a mistake,
            email{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="link">
              {CONTACT_EMAIL}
            </a>
            .
          </p>
          <p className="mt-1">The reason we gave: “{profile.hiddenReason}”</p>
        </Callout>
      ) : (
        <Callout
          tone={listed ? "success" : "info"}
          icon={listed ? Globe : PencilLine}
          title={
            listed
              ? "Published: you’re in the directory"
              : profile.published
                ? "Published, but not listed yet"
                : "Draft: only you can see this"
          }
          action={
            <>
              <form action={setPublishedAction}>
                <input
                  type="hidden"
                  name="published"
                  value={profile.published ? "false" : "true"}
                />
                <Button
                  type="submit"
                  variant={profile.published ? "secondary" : "default"}
                  disabled={!profile.published && problems.length > 0}
                >
                  {profile.published
                    ? "Move back to drafts"
                    : "Publish profile"}
                </Button>
              </form>
              {listed && profile.slug && (
                <Link
                  href={`/creators/${profile.slug}`}
                  className={buttonVariants({ variant: "ghost" })}
                >
                  View your page
                </Link>
              )}
            </>
          }
        >
          {problems.length > 0 && (
            <ul className="list-disc space-y-1 pl-5">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
        </Callout>
      )}
    </section>
  );
}

/** The public link to share, and whether search engines may show the page. */
function Sharing({ profile }: { profile: OwnCreatorProfile }) {
  const listed = isListed(profile);

  return (
    <section id="sharing" aria-label="Sharing" className="space-y-3">
      {listed && profile.slug ? (
        <div className="flex flex-col gap-3 rounded-card panel p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="min-w-0">
            <p className="font-semibold text-ink">Your public page</p>
            <p className="truncate text-sm text-muted">
              {`${SITE_URL}/creators/${profile.slug}`.replace(
                /^https?:\/\//,
                "",
              )}
            </p>
          </div>
          <ShareProfileButton
            url={`${SITE_URL}/creators/${profile.slug}`}
            name={profile.displayName}
            label="Share your page"
          />
        </div>
      ) : (
        <p className="rounded-card panel p-4 text-sm sm:p-5">
          Your public page link appears here once your profile is published and
          listed.
        </p>
      )}

      <form
        action={setIndexingAction}
        className="flex flex-col gap-3 rounded-card panel p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      >
        <p className="text-sm">
          {profile.allowIndexing
            ? "Search engines like Google can show your page."
            : "Your page is hidden from search engines. People can still find it in the directory."}
        </p>
        <input
          type="hidden"
          name="allowIndexing"
          value={profile.allowIndexing ? "false" : "true"}
        />
        <Button type="submit" variant="secondary">
          {profile.allowIndexing
            ? "Hide from search engines"
            : "Show in search engines"}
        </Button>
      </form>
    </section>
  );
}
