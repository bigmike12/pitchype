import { ImageResponse } from "next/og";

import { PitchypeMark } from "@/components/brand/wordmark";
import { getHubPage } from "@/lib/db/hub";
import { HUB_THEMES } from "@/lib/hub";
import { asPngDataUrl, ogFonts } from "@/lib/og-image";
import { HUB_URL } from "@/lib/site";

// The card a link to pitchype.me/<handle> unfurls into: the creator's name,
// handle and the start of their bio on their own colours, beside the picture
// that tops their page (the 4:5 background they cropped, else the cover, else
// the photo), fading into the page like the real one. A hub that isn't
// showing gets a plain Pitchype card, never an error that would hint it exists.
export const alt = "A creator’s page on Pitchype";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const BIO_LENGTH = 110;

export default async function HubOpengraphImage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const [data, fonts] = await Promise.all([getHubPage(handle), ogFonts()]);
  const theme = HUB_THEMES[data?.theme ?? "porcelain"];
  const background = data?.colours?.background ?? theme.backgrounds[0];
  const ink = data?.colours?.text ?? theme.ink;
  const accent = data ? theme.accents[data.accent].accent : "#ff6b57";
  const picture = data
    ? await asPngDataUrl(
        data.hubBackgroundUrl ?? data.coverUrl ?? data.photoUrl,
        720,
        900,
      )
    : null;
  const domain = HUB_URL.replace(/^https?:\/\//, "");
  const bio =
    data?.bio && data.bio.length > BIO_LENGTH
      ? `${data.bio.slice(0, BIO_LENGTH - 1).trimEnd()}…`
      : data?.bio;

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        position: "relative",
        padding: "64px 0 64px 80px",
        background,
        color: ink,
        fontFamily: "Inter",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          width: 640,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div
            style={{
              display: "flex",
              fontFamily: "Bricolage Grotesque",
              fontSize: data && data.displayName.length > 18 ? 64 : 84,
              lineHeight: 1.02,
              letterSpacing: -2.5,
            }}
          >
            {data ? data.displayName : "Your own page on Pitchype"}
          </div>
          {data && (
            <div style={{ display: "flex", fontSize: 34, opacity: 0.7 }}>
              {`@${data.handle}`}
            </div>
          )}
          {bio && (
            <div
              style={{
                display: "flex",
                marginTop: 12,
                fontSize: 30,
                lineHeight: 1.3,
                opacity: 0.85,
              }}
            >
              {bio}
            </div>
          )}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            fontSize: 32,
            opacity: 0.75,
          }}
        >
          <PitchypeMark size={38} />
          {data ? `${domain}/${data.handle}` : domain}
        </div>
      </div>

      <div
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          width: 440,
          display: "flex",
        }}
      >
        {picture ? (
          <img
            src={picture}
            width={440}
            height={630}
            style={{ objectFit: "cover" }}
            alt=""
          />
        ) : (
          <div
            style={{
              display: "flex",
              width: 440,
              height: 630,
              background: `linear-gradient(160deg, ${accent} 0%, ${background} 100%)`,
              opacity: 0.55,
            }}
          />
        )}
        {/* The picture fades into the page on its left and at its foot. */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            background: `linear-gradient(to right, ${background} 0%, transparent 38%), linear-gradient(to top, ${background} 0%, transparent 34%)`,
          }}
        />
      </div>
    </div>,
    { ...size, fonts },
  );
}
