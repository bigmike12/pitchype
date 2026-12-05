"use client";

// The signed-in portal's frame. From 1024px the sidebar can fold to an icon
// rail; the choice is remembered on this device. The collapsed state lives
// here, so the sidebar's links and the grid column change together.

import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Link from "next/link";
import {
  createContext,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { PitchypeMark, Wordmark } from "@/components/brand/wordmark";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "pitchype.sidebar";
// Other tabs hear the change through `storage`; this tab through this event.
const CHANGE_EVENT = "pitchype:sidebar";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

function readCollapsed() {
  return localStorage.getItem(STORAGE_KEY) === "collapsed";
}

type SidebarCollapse = { collapsed: boolean; toggle: () => void };

const SidebarCollapseContext = createContext<SidebarCollapse>({
  collapsed: false,
  toggle: () => {},
});

export function useSidebarCollapse(): SidebarCollapse {
  return useContext(SidebarCollapseContext);
}

export function PortalFrame({
  sidebar,
  topBar,
  children,
}: {
  sidebar: ReactNode;
  topBar: ReactNode;
  children: ReactNode;
}) {
  // Starts expanded on the server and on the first paint, then takes the
  // saved choice; React re-renders once this device has read it.
  const collapsed = useSyncExternalStore(subscribe, readCollapsed, () => false);

  function toggle() {
    localStorage.setItem(STORAGE_KEY, collapsed ? "expanded" : "collapsed");
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }

  return (
    <SidebarCollapseContext.Provider value={{ collapsed, toggle }}>
      <div
        className={cn(
          "min-h-dvh bg-canvas lg:grid lg:h-dvh lg:overflow-hidden motion-safe:transition-[grid-template-columns] lg:grid-cols-[15.5rem_minmax(0,1fr)]",
          collapsed && "lg:grid-cols-[4.5rem_minmax(0,1fr)]",
        )}
      >
        <a
          href="#main"
          className="sr-only rounded-lg bg-ink px-4 py-3 font-semibold text-white focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
        >
          Skip to content
        </a>

        <aside className="sticky top-0 hidden h-dvh flex-col bg-canvas/95 backdrop-blur-md lg:flex">
          {/* The logo and the fold button share this row: the button sits
              to its right, and below it on the narrow rail. */}
          <div
            className={cn(
              "flex h-16 shrink-0 items-center",
              collapsed
                ? "flex-col justify-center gap-0.5"
                : "justify-between px-5",
            )}
          >
            <Link
              href="/home"
              aria-label="Pitchype home"
              className="-m-1 rounded-lg p-1"
            >
              {collapsed ? <PitchypeMark className="size-7" /> : <Wordmark />}
            </Link>
            <button
              type="button"
              onClick={toggle}
              aria-label={collapsed ? "Expand menu" : "Collapse menu"}
              title={collapsed ? "Expand menu" : "Collapse menu"}
              className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-ink/[0.04] hover:text-ink"
            >
              {collapsed ? (
                <PanelLeftOpen className="size-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="size-4" aria-hidden="true" />
              )}
            </button>
          </div>
          {sidebar}
        </aside>

        <div className="flex min-h-dvh min-w-0 flex-col bg-surface lg:my-2 lg:mr-2 lg:h-[calc(100dvh-1rem)] lg:overflow-clip lg:rounded-frame lg:shadow-[0_0_0_1px_var(--color-hairline),var(--shadow-card)]">
          <header className="z-30 flex h-14 shrink-0 items-center gap-3 border-b border-hairline px-4 glass sm:px-6 lg:h-[3.75rem] lg:px-8">
            <Link
              href="/home"
              aria-label="Pitchype home"
              className="-m-1 rounded-lg p-1 lg:hidden"
            >
              <Wordmark />
            </Link>
            {topBar}
          </header>
          {/* Desktop: only this area scrolls, under the fixed sidebar and header. */}
          <main
            id="main"
            className="flex-1 px-4 py-6 enter md:px-6 lg:min-h-0 lg:overflow-y-auto lg:px-8 lg:py-7"
          >
            {children}
          </main>
        </div>
      </div>
    </SidebarCollapseContext.Provider>
  );
}
