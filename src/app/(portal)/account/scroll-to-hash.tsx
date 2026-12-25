"use client";

import { useEffect } from "react";

// The sections stream in after the browser and the router have already looked
// for the one a link names (/account#websites), so look again once they're
// there.
export function ScrollToHash() {
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);
  return null;
}
