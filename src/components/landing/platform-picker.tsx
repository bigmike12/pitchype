"use client";

import { useState } from "react";

import { PlatformIcon } from "@/components/creators/platform-icon";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PLATFORM_RULES, PLATFORMS } from "@/lib/creator-profile";

// Radix doesn't allow an empty value, so "any" stands in for no platform and
// the form sends `platform` only when one is chosen (the directory's URL
// stays clean, as with the native select it replaces).
const ANY = "any";

/** The hero search's platform choice (a Radix select, since 2026-11-30). */
export function PlatformPicker() {
  const [platform, setPlatform] = useState(ANY);

  return (
    <div className="shrink-0 sm:w-44">
      <label htmlFor="hero-platform" className="sr-only">
        Platform
      </label>
      <Select value={platform} onValueChange={setPlatform}>
        <SelectTrigger
          id="hero-platform"
          className="h-12 border-transparent bg-surface-soft font-semibold focus-visible:border-transparent focus-visible:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-violet sm:rounded-full"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>Any platform</SelectItem>
          {PLATFORMS.map((p) => (
            <SelectItem key={p} value={p}>
              <PlatformIcon platform={p} />
              {PLATFORM_RULES[p].label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {platform !== ANY && (
        <input type="hidden" name="platform" value={platform} />
      )}
    </div>
  );
}
