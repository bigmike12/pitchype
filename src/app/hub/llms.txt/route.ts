import { buildHubLlmsTxt } from "@/lib/llms";

// pitchype.me/llms.txt (rewritten here; src/lib/hub-routing.ts): a plain-text
// description of the creator pages for AI assistants. The marketplace's own
// file is pitchype.com/llms.txt.
export function GET() {
  return new Response(buildHubLlmsTxt(), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
