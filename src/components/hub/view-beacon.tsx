"use client";

import { useEffect } from "react";

/**
 * Counts one view of the public hub page after it loads, without making the
 * cached page dynamic. sendBeacon survives the visitor leaving at once.
 */
export function ViewBeacon({ handle }: { handle: string }) {
  useEffect(() => {
    const body = new Blob([JSON.stringify({ handle })], {
      type: "application/json",
    });
    navigator.sendBeacon?.("/api/hub/view", body);
  }, [handle]);
  return null;
}
