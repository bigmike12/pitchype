import { connection } from "next/server";

import { listHubHandles } from "@/lib/db/hub";
import { HUB_URL } from "@/lib/site";

const escapeXml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// pitchype.me/sitemap.xml: the claim page and every visible hub that allows
// indexing. Built per request so a newly published hub shows up at once.
export async function GET() {
  await connection();
  let hubs: { handle: string; updatedAt: string }[] = [];
  try {
    hubs = await listHubHandles();
  } catch (error) {
    // A database hiccup shouldn't take the whole sitemap down.
    console.error(
      "hub sitemap: lookup failed",
      error instanceof Error ? error.message : error,
    );
  }
  const urls = [
    `<url><loc>${escapeXml(`${HUB_URL}/`)}</loc></url>`,
    ...hubs.map(
      (hub) =>
        `<url><loc>${escapeXml(`${HUB_URL}/${hub.handle}`)}</loc><lastmod>${new Date(hub.updatedAt).toISOString()}</lastmod></url>`,
    ),
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  return new Response(body, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
