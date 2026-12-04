import { ImageResponse } from "next/og";

import { PitchypeMark } from "@/components/brand/wordmark";
import { getHubPage } from "@/lib/db/hub";
import { HUB_THEMES } from "@/lib/hub";
import { asPngDataUrl, ogFonts } from "@/lib/og-image";
import { HUB_URL } from "@/lib/site";

// The card a link to pitchype.me/<handle> unfurls into: the creator's photo,
// name and handle on their theme's colours. A hub that isn't showing gets a
// plain Pitchype card, never an error that would hint it exists.
export const alt = "A creator’s page on Pitchype";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function HubOpengraphImage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const [data, fonts] = await Promise.all([getHubPage(handle), ogFonts()]);
  const theme = HUB_THEMES[data?.theme ?? "porcelain"];
  const photo = data ? await asPngDataUrl(data.photoUrl, 280, 280) : null;
  const domain = HUB_URL.replace(/^https?:\/\//, "");

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 28,
        background: theme.backgrounds[0],
        color: theme.ink,
        fontFamily: "Inter",
      }}
    >
      {photo && (
        <img
          src={photo}
          width={240}
          height={240}
          style={{ borderRadius: 999, objectFit: "cover" }}
          alt=""
        />
      )}
      <div
        style={{
          display: "flex",
          fontFamily: "Bricolage Grotesque",
          fontSize: 80,
          letterSpacing: -2.5,
        }}
      >
        {data ? data.displayName : "Your own page on Pitchype"}
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 14,
          fontSize: 32,
          color: theme.muted,
        }}
      >
        <PitchypeMark size={36} />
        {data ? `${domain}/${data.handle}` : domain}
      </div>
    </div>,
    { ...size, fonts },
  );
}
