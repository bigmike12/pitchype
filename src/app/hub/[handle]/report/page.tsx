import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ReportForm } from "@/components/creators/report-form";
import { getHubPage } from "@/lib/db/hub";
import { checkHandleShape, normaliseHandle } from "@/lib/handles";

// pitchype.me/<handle>/report: the marketplace's report form for a Hub
// (design §7.2). The report is an ordinary profile_reports row, so it reaches
// /admin/reports with the creator's Hub links beside it.

export const metadata: Metadata = {
  title: { absolute: "Report a page · Pitchype" },
  robots: { index: false },
};

export default async function HubReportPage({
  params,
}: PageProps<"/hub/[handle]/report">) {
  const { handle: raw } = await params;
  const handle = normaliseHandle(decodeURIComponent(raw));
  if (checkHandleShape(handle) !== null) notFound();
  const data = await getHubPage(handle);
  if (!data) notFound();

  return (
    <main
      id="main"
      className="hub-theme-porcelain min-h-dvh px-5 pt-12 pb-10 text-(--hub-ink)"
    >
      <div className="mx-auto w-full max-w-[30rem]">
        <a
          href={`/${data.handle}`}
          className="link inline-flex min-h-11 items-center gap-2 text-sm"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to @{data.handle}
        </a>
        <h1 className="mt-4 text-display-md">
          Report {data.displayName}’s page
        </h1>
        <p className="mt-2 text-(--hub-muted)">
          Tell us what’s wrong. Our team reads every report; the creator isn’t
          told who sent it.
        </p>
        <div className="mt-6">
          <ReportForm slug={data.handle} open />
        </div>
      </div>
    </main>
  );
}
