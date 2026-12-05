import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { HubPage } from "@/components/hub/hub-page";
import { HubQr } from "@/components/hub/hub-qr";
import type { HubPageData } from "@/components/hub/types";
import { ViewBeacon } from "@/components/hub/view-beacon";
import { findSlugRedirect } from "@/lib/db/creators";
import { getHubPage } from "@/lib/db/hub";
import { isHubAddress, normaliseHandle } from "@/lib/handles";
import { hubDescription, hubJsonLd, jsonLdScript } from "@/lib/hub-seo";
import { HUB_URL } from "@/lib/site";

type Params = PageProps<"/hub/[handle]">["params"];

/**
 * The visible hub for this address, after following an old handle to the
 * new one. Anything else is the same 404, whether or not the handle exists.
 */
async function hubOr404(params: Params): Promise<HubPageData> {
  const { handle: raw } = await params;
  const handle = normaliseHandle(decodeURIComponent(raw));
  if (!isHubAddress(handle)) notFound();
  if (handle !== raw) permanentRedirect(`/${handle}`);

  const data = await getHubPage(handle);
  if (data) return data;
  const target = await findSlugRedirect(handle);
  if (target) permanentRedirect(`/${target}`);
  notFound();
}

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const data = await hubOr404(params);
  const title = `${data.displayName} (@${data.handle}) · Pitchype`;
  const description = hubDescription(data);
  const url = `${HUB_URL}/${data.handle}`;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: { type: "profile", title, description, url },
    twitter: { card: "summary_large_image", title, description },
    robots: data.allowIndexing ? undefined : { index: false },
  };
}

export default async function HubHandlePage({ params }: { params: Params }) {
  const data = await hubOr404(params);
  return (
    <main id="main">
      {data.allowIndexing && (
        <script
          type="application/ld+json"
          // Our own data, with "<" escaped (jsonLdScript), as the tag needs.
          dangerouslySetInnerHTML={{
            __html: jsonLdScript(hubJsonLd(data, `${HUB_URL}/${data.handle}`)),
          }}
        />
      )}
      <HubPage data={data} mode="public" />
      <HubQr url={`${HUB_URL}/${data.handle}`} />
      <ViewBeacon handle={data.handle} />
    </main>
  );
}
