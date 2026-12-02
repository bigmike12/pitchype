// The hub page's view beacon (src/components/hub/view-beacon.tsx): counts one
// visit per visitor per Lagos day, so the page itself can stay cached. Always
// 204, whatever happened: there is nothing for the visitor to see.

import { clientIp } from "@/lib/client-ip";
import { recordHubView } from "@/lib/db/hub";
import { checkHandleShape, normaliseHandle } from "@/lib/handles";
import { hubVisitorHash, isLikelyBot } from "@/lib/hub-stats";

const NO_CONTENT = () =>
  new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.CLICK_HASH_SECRET;
  if (!secret || isLikelyBot(request.method, request.headers)) {
    return NO_CONTENT();
  }

  let handle: string;
  try {
    const body: unknown = await request.json();
    const raw =
      typeof body === "object" && body !== null && "handle" in body
        ? body.handle
        : null;
    if (typeof raw !== "string") return NO_CONTENT();
    handle = normaliseHandle(raw);
  } catch {
    return NO_CONTENT();
  }
  if (checkHandleShape(handle) !== null) return NO_CONTENT();

  try {
    await recordHubView(
      handle,
      hubVisitorHash(
        secret,
        await clientIp(),
        request.headers.get("user-agent") ?? "",
      ),
    );
  } catch (error) {
    console.error(
      "hub view not recorded",
      error instanceof Error ? error.message : error,
    );
  }
  return NO_CONTENT();
}
