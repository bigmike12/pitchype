"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type ProfileTab = {
  /** Also the URL hash while the tab is open. Never the id of a section. */
  value: string;
  label: string;
  /** A small count after the label ("Your work 3"). */
  count?: number;
  /** Ids of the sections inside, so a link like /profile#cover opens this tab. */
  anchors: string[];
  content: ReactNode;
};

// The open tab lives in the URL hash, so a reload, a shared link and the
// links from the home checklist (/profile#platforms) all land on the right
// tab. No history entry is added when someone switches tabs.
function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

export function ProfileTabs({ tabs }: { tabs: ProfileTab[] }) {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash.slice(1),
    () => "",
  );
  const current =
    tabs.find((tab) => tab.value === hash || tab.anchors.includes(hash)) ??
    tabs[0];

  // A link to one section (#cover): once its tab is open, bring it into view.
  useEffect(() => {
    if (hash) document.getElementById(hash)?.scrollIntoView();
  }, [hash]);

  return (
    <Tabs
      value={current.value}
      onValueChange={(value) => {
        window.history.replaceState(null, "", `#${value}`);
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      }}
    >
      {/* Stays under the top bar while a long tab scrolls. */}
      <div className="sticky top-0 z-10 -mx-1 bg-surface/95 px-1 py-2 backdrop-blur-sm">
        <TabsList aria-label="Parts of your profile">
          {tabs.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label}
              {tab.count !== undefined && (
                <span className="rounded-full bg-surface-card px-1.5 text-xs tabular-nums group-data-[state=active]:bg-brand-lilac">
                  {tab.count}
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {tabs.map((tab) => (
        // Every tab stays mounted and the inactive ones are hidden, so
        // something typed in one form survives a look at another tab.
        <TabsContent
          key={tab.value}
          value={tab.value}
          forceMount
          className="mt-4 space-y-6 data-[state=inactive]:hidden"
        >
          {tab.content}
        </TabsContent>
      ))}
    </Tabs>
  );
}
