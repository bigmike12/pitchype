import { ImageResponse } from "next/og";

import { OgPhone } from "@/components/brand/og-phone";
import { PitchypeMark } from "@/components/brand/wordmark";
import { ogFonts } from "@/lib/og-image";
import { HUB_URL } from "@/lib/site";

// The card a link to pitchype.me itself unfurls into (the claim page): what
// the page is for, and the address a creator would get, beside a sample page.
// Without it the claim page borrowed pitchype.com's marketplace card.
export const alt = "Your own page on Pitchype";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function HubClaimOpengraphImage() {
  const domain = HUB_URL.replace(/^https?:\/\//, "");
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        padding: "64px 0 64px 72px",
        position: "relative",
        color: "#0e0e10",
        fontFamily: "Inter",
        background:
          "linear-gradient(135deg, #f6f4ff 0%, #e6dfff 40%, #ffe2d4 75%, #d6f4e8 100%)",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          width: 690,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 16,
            fontSize: 44,
            fontFamily: "Bricolage Grotesque",
          }}
        >
          <PitchypeMark size={52} />
          pitchype
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div
            style={{
              display: "flex",
              fontFamily: "Bricolage Grotesque",
              fontSize: 82,
              lineHeight: 1.02,
              letterSpacing: -2.5,
            }}
          >
            One link for everything you share
          </div>
          <div style={{ display: "flex", fontSize: 32, color: "#3d3d45" }}>
            Your links, your socials, your prices and tips from fans.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignSelf: "flex-start",
            padding: "16px 28px",
            borderRadius: 999,
            background: "#ffffff",
            fontSize: 34,
          }}
        >
          {`${domain}/yourname`}
        </div>
      </div>

      <div
        style={{
          position: "absolute",
          top: 64,
          right: 78,
          display: "flex",
          transform: "rotate(4deg)",
        }}
      >
        <OgPhone height={640} />
      </div>
    </div>,
    { ...size, fonts: await ogFonts() },
  );
}
