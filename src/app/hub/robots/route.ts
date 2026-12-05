import { HUB_URL } from "@/lib/site";

// pitchype.me/robots.txt (rewritten here; src/lib/hub-routing.ts). Hub pages
// are public; link clicks and the API are not for crawlers.
export function GET() {
  const body = [
    "User-Agent: *",
    "Allow: /",
    "Disallow: /l/",
    "Disallow: /hype/",
    "Disallow: /api/",
    "",
    `Sitemap: ${HUB_URL}/sitemap.xml`,
    "",
  ].join("\n");
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
