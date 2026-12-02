import type { Metadata } from "next";

import { HUB_URL } from "@/lib/site";

// The Creator Hub's pages, served only on the hub domain (pitchype.me):
// next.config.ts rewrites that host's paths here (src/lib/hub-routing.ts) and
// sends /hub/* on any other host to a 404, so these pages never appear twice.
// There is no session here; creators edit their page on pitchype.com.
export const metadata: Metadata = {
  metadataBase: new URL(HUB_URL),
  title: { absolute: "Pitchype", template: "%s" },
};

export default function HubLayout({ children }: LayoutProps<"/hub">) {
  return children;
}
