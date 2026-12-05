// pitchype.me/l/<link id>: count the click, then send the visitor to the
// creator's link. Always a 302 with no-store, so browsers don't cache the
// redirect and skip the count. Decisions are in src/lib/hub-stats.ts.

import { clientIp } from "@/lib/client-ip";
import { recordHubLinkClick } from "@/lib/db/hub";
import { handleHubLinkHit } from "@/lib/hub-stats";
import { linkNotFoundResponse } from "@/lib/link-not-found";

async function handle(
  request: Request,
  { params }: RouteContext<"/hub/l/[id]">,
): Promise<Response> {
  const { id } = await params;
  const result = await handleHubLinkHit(
    {
      linkId: id,
      method: request.method,
      ip: await clientIp(),
      headers: request.headers,
    },
    {
      secret: process.env.CLICK_HASH_SECRET,
      click: recordHubLinkClick,
      log: (line) => console.error(line),
    },
  );

  if (result.status === 404) return linkNotFoundResponse();
  return new Response(null, {
    status: 302,
    headers: { Location: result.location, "Cache-Control": "no-store" },
  });
}

export { handle as GET, handle as HEAD };
