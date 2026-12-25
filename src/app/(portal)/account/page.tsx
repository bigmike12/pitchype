import { LogOut } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { requireUser } from "@/lib/auth";
import { businessLogoUrls } from "@/lib/business-logos";
import { listMyDomains } from "@/lib/db/domains";
import { identityChecksRequired } from "@/lib/db/identity";
import { listMyBlocks } from "@/lib/db/moderation";
import { getMyEmailPreferences } from "@/lib/db/notification-emails";
import { getProfile } from "@/lib/db/profiles";

import {
  IdentityPanel,
  loadIdentityPanel,
} from "@/components/identity/identity-panel";

import { signOutAction } from "../actions";
import { updateProfileAction } from "./actions";
import { BlockControl } from "./block-control";
import { EmailPreferencesForm } from "./email-preferences-form";
import { DomainsPanel } from "./domains-panel";
import { LogoForm } from "./logo-form";
import { ProfileForm } from "./profile-form";
import { ScrollToHash } from "./scroll-to-hash";
import {
  FormSkeleton,
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
} from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Account" };

const ROLE_LABELS = {
  business: "Business",
  influencer: "Creator",
  admin: "Admin",
} as const;

export default function AccountPage() {
  return (
    <div className="max-w-3xl">
      <Suspense
        fallback={
          <PageLoading label="Loading your account…">
            <HeaderSkeleton />
            <PanelSkeleton lines={2} />
            <FormSkeleton fields={3} className="mt-4" />
          </PageLoading>
        }
      >
        <Account />
      </Suspense>
    </div>
  );
}

// Settings: sign-in details, the business profile (creators edit theirs on
// /profile), and signing out.
async function Account() {
  const user = await requireUser();
  const [profile, blocks, emailPreferences, identity, logos] =
    await Promise.all([
      getProfile(user),
      user.role === "admin" ? Promise.resolve([]) : listMyBlocks(),
      user.role === "admin" ? Promise.resolve(null) : getMyEmailPreferences(),
      // Shown only while identity checks are switched on.
      user.role === "admin" || !(await identityChecksRequired())
        ? Promise.resolve(null)
        : loadIdentityPanel(user.id, user.role),
      user.role === "business"
        ? businessLogoUrls([user.id])
        : Promise.resolve(new Map<string, string>()),
    ]);
  if (!profile && user.role !== "admin") redirect("/onboarding");

  return (
    <>
      <PageHeader title="Account" />

      <div className="space-y-6">
        <Section id="sign-in" title="Sign-in">
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-muted">Email</dt>
              <dd className="mt-1 font-semibold break-all text-ink">
                {user.email}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-muted">Account type</dt>
              <dd className="mt-1 font-semibold text-ink">
                {ROLE_LABELS[user.role]}
              </dd>
            </div>
          </dl>
        </Section>

        {identity && (
          <Section id="identity" title="Identity">
            <p className="mb-5 max-w-xl">
              We confirm who is behind every account that applies, hires,
              publishes or withdraws money.
            </p>
            <IdentityPanel data={identity} next="account" />
          </Section>
        )}

        {profile?.role === "business" && (
          <Section id="business-profile" title="Business profile">
            <p className="mb-6 max-w-xl">
              Creators see your business name and town on your campaigns.
            </p>
            <div className="max-w-md">
              <ProfileForm
                role={profile.role}
                action={updateProfileAction}
                initial={profile}
                submitLabel="Save changes"
                pendingLabel="Saving…"
              />
            </div>
          </Section>
        )}

        {profile?.role === "business" && (
          <Section id="logo" title="Logo">
            <p className="mb-6 max-w-xl">
              Creators see your logo beside your business name on your campaigns
              and hires.
            </p>
            <LogoForm
              name={profile.businessName}
              logoUrl={logos.get(user.id) ?? null}
            />
          </Section>
        )}

        {profile?.role === "business" && (
          <Section id="websites" title="Websites">
            <p className="mb-6 max-w-xl">
              A campaign’s link has to go to a website you control. Prove it by
              adding a short record to the site’s DNS settings; whoever looks
              after your domain can do it in a minute.
            </p>
            <DomainsPanel domains={await listMyDomains()} />
          </Section>
        )}

        {profile?.role === "influencer" && (
          <Section id="public-profile" title="Your public profile">
            <p className="max-w-xl">
              Your photo, niches, platforms and rate: what businesses see in the
              creator directory.
            </p>
            <Link
              href="/profile"
              className={buttonVariants({
                variant: "secondary",
                className: "mt-5",
              })}
            >
              Edit your profile
            </Link>
          </Section>
        )}

        {emailPreferences && (
          <Section id="emails" title="Emails">
            <p className="mb-5 max-w-xl">
              We email you when something needs you or money moves. Those emails
              always send.
            </p>
            <EmailPreferencesForm
              initial={emailPreferences}
              isCreator={profile?.role === "influencer"}
            />
          </Section>
        )}

        {user.role !== "admin" && (
          <Section id="blocked" title="Blocked people">
            {blocks.length === 0 ? (
              <p>
                You haven’t blocked anyone. Block someone from a conversation or
                their profile; you won’t be able to message or start new work
                with each other.
              </p>
            ) : (
              <ul className="divide-y divide-hairline">
                {blocks.map((b) => (
                  <li
                    key={b.id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <span className="min-w-0 truncate font-semibold text-ink">
                      {b.name}
                    </span>
                    <BlockControl
                      otherId={b.id}
                      otherName={b.name}
                      blockedByMe
                    />
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}

        {user.role !== "admin" && (
          <Section id="standing" title="Account standing">
            <p>Strikes for sharing contact details in messages, and appeals.</p>
            <Link
              href="/account/standing"
              className={buttonVariants({
                variant: "secondary",
                className: "mt-5",
              })}
            >
              See your account standing
            </Link>
          </Section>
        )}

        <Section id="sign-out" title="Sign out">
          <p className="max-w-xl">Sign out of Pitchype on this device.</p>
          <form action={signOutAction} className="mt-5">
            <Button type="submit" variant="secondary">
              <LogOut aria-hidden="true" />
              Sign out
            </Button>
          </form>
        </Section>
      </div>
      <ScrollToHash />
    </>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <SectionCard id={`${id}-title`} anchor={id} title={title} padded>
      {children}
    </SectionCard>
  );
}
