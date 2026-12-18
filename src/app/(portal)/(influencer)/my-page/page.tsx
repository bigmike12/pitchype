import { ExternalLink, EyeOff, MousePointerClick, Users } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { StatCard } from "@/components/ui/stat-card";
import { requireRole } from "@/lib/auth";
import { listOwnSamples } from "@/lib/db/creators";
import { getMyHub, getMyHubStats, type HubStats } from "@/lib/db/hub";
import { HUB_URL } from "@/lib/site";

import { SamplesManager } from "../profile/samples-manager";
import { HubEditor } from "./editor";
import { HandleForm } from "./handle-form";
import { MyPageSkeleton } from "./skeleton";

export const metadata: Metadata = { title: "My page" };

export default function MyPage() {
  return (
    <Suspense fallback={<MyPageSkeleton />}>
      <Editor />
    </Suspense>
  );
}

async function Editor() {
  const user = await requireRole("influencer");
  const [hub, stats] = await Promise.all([getMyHub(user.id), getMyHubStats()]);
  if (!hub) redirect("/onboarding");
  const ownSamples = await listOwnSamples(user.id, hub.mediaKey);
  const address = hub.handle ? `${HUB_URL}/${hub.handle}` : null;

  return (
    <>
      <PageHeader
        title="My page"
        lead={
          address && hub.published ? (
            <a
              href={address}
              target="_blank"
              rel="noopener noreferrer"
              className="link inline-flex items-center gap-1.5 text-base"
            >
              {address.replace(/^https?:\/\//, "")}
              <ExternalLink aria-hidden="true" className="size-4" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : (
            "One link for everything you share. Fans can send you Hypes here."
          )
        }
      />
      {hub.hiddenReason && (
        <Callout
          tone="danger"
          icon={EyeOff}
          title="Your page is hidden"
          className="mb-5"
        >
          An admin hid your profile, so your page isn’t showing either:{" "}
          {hub.hiddenReason}
        </Callout>
      )}
      {(!hub.handle || hub.handleChangeAvailable) && (
        <SectionCard
          title={hub.handle ? "Your handle" : "Choose your handle"}
          id="hub-handle"
          padded
          className="mb-5"
        >
          {hub.handle && (
            <p className="mb-3 text-sm text-muted">
              Now: <span className="font-medium text-ink">@{hub.handle}</span>
            </p>
          )}
          <HandleForm mode={hub.handle ? "change" : "first"} />
        </SectionCard>
      )}
      {(hub.published || stats.views30 > 0) && <Overview stats={stats} />}
      <HubEditor hub={hub} samples={<SamplesManager samples={ownSamples} />} />
    </>
  );
}

const count = (n: number) => n.toLocaleString("en-NG");

/** Visitors and link clicks: each visitor counted once a day. */
function Overview({ stats }: { stats: HubStats }) {
  const clicks7 = stats.links.reduce((sum, link) => sum + link.clicks7, 0);
  const clicks30 = stats.links.reduce((sum, link) => sum + link.clicks30, 0);
  return (
    <section aria-labelledby="hub-overview-title" className="mb-5">
      <h2 id="hub-overview-title" className="sr-only">
        How your page is doing
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard
          label="Visitors, last 7 days"
          value={count(stats.views7)}
          detail={`${count(stats.views30)} in the last 30 days`}
          icon={Users}
          tone="lilac"
        />
        <StatCard
          label="Link clicks, last 7 days"
          value={count(clicks7)}
          detail={`${count(clicks30)} in the last 30 days`}
          icon={MousePointerClick}
          tone="mint"
        />
      </div>
      {clicks30 > 0 && (
        <details className="mt-3">
          <summary className="link inline-flex min-h-11 cursor-pointer items-center text-sm lg:min-h-8">
            Clicks on each link
          </summary>
          <ul className="mt-2 divide-y divide-hairline rounded-card border border-hairline bg-white text-sm">
            {stats.links.map((link) => (
              <li
                key={link.id}
                className="flex items-baseline justify-between gap-4 px-4 py-2.5"
              >
                <span className="min-w-0 break-words text-ink">
                  {link.title}
                </span>
                <span className="shrink-0 text-muted tabular-nums">
                  {count(link.clicks7)} in 7 days · {count(link.clicks30)} in 30
                  days
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
