// A creator's tracked link: record the hit, then send the visitor to the
// business's page. Always a 302 with no-store, so browsers don't cache the
// redirect and skip the count. Decisions are in ./redirect.ts.

import { lookupDestination, recordClick } from "@/lib/db/clicks";
import { linkNotFoundResponse } from "@/lib/link-not-found";

import { handleLinkHit } from "./redirect";

async function handle(
  request: Request,
  { params }: { params: Promise<{ code: string }> },
): Promise<Response> {
  const { code } = await params;
  // As in src/lib/client-ip.ts: Vercel sets x-forwarded-for with the client
  // first; self-hosted, the proxy in front must set it.
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";

  const result = await handleLinkHit(
    { code, method: request.method, ip, headers: request.headers },
    {
      secret: process.env.CLICK_HASH_SECRET,
      record: recordClick,
      lookup: lookupDestination,
      log: (line) => console.error(line),
    },
  );

  if (result.status === 404) return linkNotFoundResponse();
  return new Response(null, {
    status: 302,
    headers: {
      Location: result.location,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer-when-downgrade",
    },
  });
}

export { handle as GET, handle as HEAD };
