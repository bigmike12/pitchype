import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import {
  HeaderSkeleton,
  PageLoading,
  PanelSkeleton,
} from "@/components/ui/skeleton";
import { requireRole } from "@/lib/auth";
import { listPlatformDomains } from "@/lib/db/platform-domains";

import { AddPlatformForm } from "./add-form";
import { removePlatformAction } from "./actions";

export const metadata: Metadata = { title: "Platform links" };

export default function PlatformLinksPage() {
  return (
    <div className="max-w-4xl">
      <Suspense
        fallback={
          <PageLoading label="Loading the list…">
            <HeaderSkeleton />
            <PanelSkeleton lines={4} />
          </PageLoading>
        }
      >
        <PlatformLinks />
      </Suspense>
    </div>
  );
}

async function PlatformLinks() {
  await requireRole("admin");
  const domains = await listPlatformDomains();
  return (
    <>
      <PageHeader
        title="Platform links"
        lead="A business can’t verify a page on someone else’s platform. A campaign linking to one of these domains is accepted, but always waits for you in Campaigns to review. Any other link has to be on a website the business has verified."
      />
      <p className="mb-4 text-sm">
        <Link href="/admin/campaigns" className="link">
          Back to campaigns to review
        </Link>
      </p>
      <SectionCard id="platform-list-title" title="Allowed platforms" padded>
        <ul className="divide-y divide-hairline">
          {domains.map((d) => (
            <li key={d.domain} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1 break-words text-ink">
                {d.domain}
                {d.note && (
                  <span className="ml-2 text-sm text-muted">{d.note}</span>
                )}
              </span>
              <form action={removePlatformAction}>
                <input type="hidden" name="domain" value={d.domain} />
                <Button type="submit" variant="ghost">
                  Remove
                </Button>
              </form>
            </li>
          ))}
        </ul>
      </SectionCard>
      <div className="mt-6">
        <SectionCard id="platform-add-title" title="Add a platform" padded>
          <AddPlatformForm />
        </SectionCard>
      </div>
    </>
  );
}
