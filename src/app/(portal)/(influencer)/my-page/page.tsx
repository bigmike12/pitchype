import { ExternalLink, EyeOff } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { requireRole } from "@/lib/auth";
import { getMyHub } from "@/lib/db/hub";
import { HUB_URL } from "@/lib/site";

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
  const hub = await getMyHub(user.id);
  if (!hub) redirect("/onboarding");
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
      <HubEditor hub={hub} />
    </>
  );
}
