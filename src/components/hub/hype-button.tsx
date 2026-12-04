// Hype on a creator's hub (designs 2026-12-02 §6.3, 2026-12-03 §5.4): on the
// public page a floating button that opens the working checkout; in the
// editor's preview an inert picture of the button at the bottom of the frame.

import { Heart } from "lucide-react";

import { HypeCheckout } from "./hype-checkout";
import { HypeLauncher } from "./hype-launcher";

export function HypeButton({
  displayName,
  handle,
  mode,
}: {
  displayName: string;
  handle: string;
  mode: "public" | "preview";
}) {
  if (mode === "public") {
    return (
      <HypeLauncher displayName={displayName}>
        <HypeCheckout handle={handle} />
      </HypeLauncher>
    );
  }
  return (
    <div className="pointer-events-none sticky bottom-4 flex justify-end px-4">
      <span
        aria-hidden="true"
        className="inline-flex h-12 items-center gap-2 rounded-full bg-(--hub-accent) px-5 font-semibold text-(--hub-accent-text) shadow-[0_8px_24px_rgb(14_14_16/0.25)]"
      >
        <Heart className="size-5" />
        Hype
      </span>
    </div>
  );
}
