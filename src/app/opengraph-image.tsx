import { ImageResponse } from "next/og";

import { OgPhone } from "@/components/brand/og-phone";
import { PitchypeMark } from "@/components/brand/wordmark";
import { ogFonts } from "@/lib/og-image";

// Generated at build time and served as the Open Graph image for pitchype.com
// and every page without its own. X/Twitter falls back to og:image, so
// there's no separate twitter-image. Says what the product is (campaigns,
// rate cards, creator pages, paid through escrow) beside a sample creator page.
export const alt = "Pitchype: hire creators, get paid for your work";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const WAYS = ["Campaigns", "Rate cards", "Creator pages"];

export default async function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        padding: "64px 0 64px 72px",
        background: "#f8f8f6",
        color: "#0e0e10",
        position: "relative",
        fontFamily: "Inter",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: -150,
          right: 120,
          width: 480,
          height: 480,
          borderRadius: 9999,
          background: "#fad3e6",
        }}
      />
      <div
        style={{
          position: "absolute",
          bottom: -170,
          right: -60,
          width: 380,
          height: 380,
          borderRadius: 9999,
          background: "#ddd2ff",
        }}
      />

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

        <div
          style={{
            display: "flex",
            fontFamily: "Bricolage Grotesque",
            fontSize: 78,
            lineHeight: 1.02,
            letterSpacing: -2.5,
          }}
        >
          Paid creator campaigns. Creators get paid.
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", gap: 12 }}>
            {WAYS.map((way) => (
              <div
                key={way}
                style={{
                  display: "flex",
                  padding: "10px 22px",
                  borderRadius: 999,
                  background: "#ffffff",
                  border: "2px solid #e4e4df",
                  fontSize: 26,
                }}
              >
                {way}
              </div>
            ))}
          </div>
          {/* No ₦ here: the image renderer's fonts have no naira glyph. */}
          <div
            style={{
              display: "flex",
              alignSelf: "flex-start",
              padding: "16px 26px",
              borderRadius: 22,
              background: "#0f3d2e",
              color: "#ffffff",
              fontSize: 30,
            }}
          >
            Paid when the work is approved
          </div>
        </div>
      </div>

      <div
        style={{
          position: "absolute",
          top: 64,
          right: 78,
          display: "flex",
          // Tilted a little, and cut off by the card's bottom edge.
          transform: "rotate(4deg)",
        }}
      >
        <OgPhone height={640} />
      </div>
    </div>,
    { ...size, fonts: await ogFonts() },
  );
}
