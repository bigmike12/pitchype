// A brand's mark in a round tile of its own colour, for the Hub's social row
// (size "tile", 44px: a full touch target) and its link rows ("small",
// 28px). "website" has no brand: it's the creator's accent with a globe. The
// mark is decorative; the link around it carries the platform's name.

import { Globe } from "lucide-react";

import { cn } from "@/lib/utils";

import { BRAND_MARKS, type BrandName } from "./brand-marks";

const TILE = { tile: "size-11", small: "size-7" } as const;
const GLYPH = { tile: "size-6", small: "size-4" } as const;

export function BrandMark({
  name,
  size,
}: {
  name: BrandName | "website";
  size: keyof typeof TILE;
}) {
  if (name === "website") {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-full bg-(--hub-accent) text-(--hub-accent-text)",
          TILE[size],
        )}
      >
        <Globe className={GLYPH[size]} />
      </span>
    );
  }
  const mark = BRAND_MARKS[name];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full",
        mark.darkTile && "ring-1 ring-(--hub-hairline)",
        TILE[size],
      )}
      style={{ background: mark.background }}
    >
      <svg viewBox="0 0 24 24" className={GLYPH[size]} fill={mark.glyph}>
        <path d={mark.path} />
      </svg>
    </span>
  );
}
