// A phone showing a creator page, for the generated social cards
// (src/app/opengraph-image.tsx, src/app/hub/opengraph-image.tsx). Shapes
// only, with no names, logos or numbers: a sample picture, never a real or
// invented creator. Drawn for next/og, so flex layout and inline styles only.
// Colours are the brand's own, as in the other generated cards.

export function OgPhone({ height = 640 }: { height?: number }) {
  const width = Math.round(height * 0.5);
  const pill = (background: string, w: string) => (
    <div
      style={{
        display: "flex",
        width: w,
        height: 46,
        borderRadius: 23,
        background,
      }}
    />
  );
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width,
        height,
        padding: 12,
        borderRadius: 52,
        background: "#0e0e10",
        boxShadow: "0 30px 60px rgba(14, 14, 16, 0.22)",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          flex: 1,
          borderRadius: 40,
          background: "#f6f4ff",
          overflow: "hidden",
        }}
      >
        {/* The hero picture, fading into the page like the real one. */}
        <div
          style={{
            display: "flex",
            width: "100%",
            height: "46%",
            background:
              "linear-gradient(160deg, #ddd2ff 0%, #fad3e6 55%, #ffd6bf 100%)",
          }}
        />
        <div
          style={{
            display: "flex",
            width: 76,
            height: 76,
            marginTop: -40,
            borderRadius: 38,
            background: "#c2ecd9",
            border: "5px solid #f6f4ff",
          }}
        />
        <div
          style={{
            display: "flex",
            width: "46%",
            height: 22,
            marginTop: 14,
            borderRadius: 11,
            background: "#0e0e10",
          }}
        />
        <div
          style={{
            display: "flex",
            width: "30%",
            height: 14,
            marginTop: 10,
            borderRadius: 7,
            background: "#b9b9c0",
          }}
        />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
            width: "100%",
            marginTop: 26,
          }}
        >
          {pill("#ff6b57", "78%")}
          {pill("#ffffff", "78%")}
          {pill("#ffffff", "78%")}
        </div>
      </div>
    </div>
  );
}
