import { CircleSlash } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { requireRole } from "@/lib/auth";
import { addDays, lagosToday } from "@/lib/campaign";
import { getRehirePrefill } from "@/lib/db/rehire";
import {
  REHIRE_LIMITS,
  rehireRefusalText,
  tidyRehirePrefill,
} from "@/lib/rehire";

import { RehireForm } from "./rehire-form";
import { RehireLoading } from "./rehire-loading";

export const metadata: Metadata = { title: "Work with them again" };

type Params = Promise<{ id: string }>;

export default function RehirePage({ params }: { params: Params }) {
  return (
    <div className="max-w-3xl">
      <Suspense fallback={<RehireLoading />}>
        <Rehire params={params} />
      </Suspense>
    </div>
  );
}

// The database decides whether a hire can be offered again (`rehire_prefill`
// checks only that it is the business's own hire, the whole price was released
// and it was a fixed-price job; standing is checked later, when
// `send_rehire_offer` can refuse `offer_not_allowed`); this page only asks and
// shows what it says.
async function Rehire({ params }: { params: Params }) {
  await requireRole("business");
  const { id } = await params;
  const hireLink = `/business/engagements/${id}`;

  const result = await getRehirePrefill(id);
  if (!result.ok) {
    if (result.reason === "no_such_engagement") notFound();
    return (
      <>
        <PageHeader
          title="Work with them again"
          crumbs={[{ href: "/business/board", label: "Hiring board" }]}
        />
        <Callout
          tone="info"
          icon={CircleSlash}
          title="You can’t send an offer from this hire"
          action={
            <Link
              href={hireLink}
              className={buttonVariants({ variant: "secondary" })}
            >
              Back to the hire
            </Link>
          }
        >
          {rehireRefusalText(result.reason)}
        </Callout>
      </>
    );
  }

  // Stray spaces from the old campaign are taken off; nothing is cut, so a
  // brief or a list of lines too long for an offer stays long and the form
  // says so beside the field.
  const prefill = tidyRehirePrefill(result.value);
  const name = prefill.creatorName;

  return (
    <>
      <PageHeader
        title={`Work with ${name} again`}
        crumbs={[
          { href: "/business/board", label: "Hiring board" },
          { href: hireLink, label: name },
        ]}
        lead={`A new job for ${name}, started from “${prefill.title}”. Change anything you like. Nothing is charged until ${name} accepts and you pay.`}
      />
      <RehireForm
        engagementId={prefill.engagementId}
        creatorName={name}
        campaignType={prefill.campaignType}
        prefill={prefill}
        minDeliverBy={addDays(lagosToday(), REHIRE_LIMITS.minDaysAhead)}
      />
    </>
  );
}
