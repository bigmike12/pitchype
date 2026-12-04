import { CircleAlert, Globe, Plus, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { CreatorCard } from "@/components/creators/creator-card";
import { ActionCard } from "@/components/ui/action-card";
import { buttonVariants } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { effectiveVerification } from "@/lib/audience";
import { requireUser } from "@/lib/auth";
import {
  publishProblems,
  verificationView,
  type PlatformListing,
} from "@/lib/creator-profile";
import { listOwnAudience, type OwnAudience } from "@/lib/db/audience";
import {
  getOwnCreatorProfile,
  listNiches,
  type OwnCreatorProfile,
} from "@/lib/db/creators";
import { identityChecksRequired } from "@/lib/db/identity";
import { getProfile } from "@/lib/db/profiles";
import { listOwnVerificationRequests } from "@/lib/db/verification";

import { publishFromOnboardingAction } from "../actions";
import {
  OnboardingStep,
  continueClass,
  OnboardingStepSkeleton,
} from "../onboarding-step";

export const metadata: Metadata = { title: "You’re all set" };

const firstWord = (name: string) => name.trim().split(/\s+/)[0] ?? "";

export default function DonePage() {
  return (
    <Suspense fallback={<OnboardingStepSkeleton label="Loading…" />}>
      <Done />
    </Suspense>
  );
}

async function Done() {
  const user = await requireUser();
  if (user.role === "admin") redirect("/home");
  const profile = await getProfile(user);
  if (!profile) redirect("/onboarding");
  const withIdentity = await identityChecksRequired();

  if (profile.role === "influencer") {
    return <CreatorDone userId={user.id} withIdentity={withIdentity} />;
  }
  return (
    <OnboardingStep
      role="business"
      step="done"
      withIdentity={withIdentity}
      firstName={firstWord(profile.contactName)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <ActionCard
          href="/business/campaigns/new"
          icon={Plus}
          tone="sun"
          title="Post your first campaign"
        >
          Say what to post and who can apply.
        </ActionCard>
        <ActionCard
          href="/business/creators"
          icon={Search}
          tone="lilac"
          title="Find creators"
        >
          Browse by niche, platform, state and rate.
        </ActionCard>
      </div>
      <Link href="/home" className="link mt-8 inline-block">
        Go to your home
      </Link>
    </OnboardingStep>
  );
}

// A preview of the creator's directory card, what's still missing, and
// Publish or keep as a draft.
async function CreatorDone({
  userId,
  withIdentity,
}: {
  userId: string;
  withIdentity: boolean;
}) {
  const [profile, niches, requests, audiences] = await Promise.all([
    getOwnCreatorProfile(userId),
    listNiches(),
    listOwnVerificationRequests(userId),
    listOwnAudience(),
  ]);
  if (!profile) redirect("/onboarding");

  const nicheName = new Map(niches.map((n) => [n.slug, n.name]));
  const problems = publishProblems({
    niches: profile.niches,
    platformCount: profile.platforms.length,
  });

  return (
    <OnboardingStep
      role="influencer"
      step="done"
      withIdentity={withIdentity}
      firstName={firstWord(profile.displayName)}
      showcase={
        <div className="w-full max-w-xs shadow-pop enter rounded-card">
          <CreatorCard
            href={null}
            displayName={profile.displayName}
            photoUrl={profile.photoUrl}
            city={profile.city}
            state={profile.state}
            nicheNames={profile.niches.flatMap((s) => nicheName.get(s) ?? [])}
            platforms={listings(profile, requests, audiences)}
          />
        </div>
      }
    >
      {profile.published ? (
        <Callout tone="success" icon={Globe} title="You’re in the directory">
          Businesses can find you now.
        </Callout>
      ) : (
        problems.length > 0 && (
          <Callout
            tone="attention"
            icon={CircleAlert}
            title="Before you can publish"
          >
            <ul className="list-disc space-y-1 pl-5">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </Callout>
        )
      )}

      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        {profile.published ? (
          <Link href="/home" className={continueClass}>
            Go to your home
          </Link>
        ) : (
          <>
            <form action={publishFromOnboardingAction}>
              <button
                type="submit"
                disabled={problems.length > 0}
                className={continueClass}
              >
                Publish my profile
              </button>
            </form>
            <Link
              href="/home"
              className={buttonVariants({
                variant: "secondary",
                size: "lg",
                className: "w-full sm:w-auto",
              })}
            >
              Keep it as a draft
            </Link>
          </>
        )}
      </div>
    </OnboardingStep>
  );
}

/** The card's platform lines, as businesses would see them. */
function listings(
  profile: OwnCreatorProfile,
  requests: Awaited<ReturnType<typeof listOwnVerificationRequests>>,
  audiences: OwnAudience[],
): PlatformListing[] {
  const now = new Date();
  return profile.platforms.map((p) => {
    // The count businesses see, which a newer check may have updated.
    const verified = effectiveVerification(
      verificationView(requests, p.platform, p.handle, now),
      audiences.find((a) => a.platform === p.platform) ?? null,
    ).verified;
    return {
      platform: p.platform,
      handle: null,
      followerRange: p.followerRange,
      followersUpdatedAt: p.followersUpdatedAt,
      verified: Boolean(verified),
      verifiedFollowerCount: verified?.followerCount ?? null,
      verifiedAt: verified?.verifiedAt ?? null,
      audience: null,
    };
  });
}
