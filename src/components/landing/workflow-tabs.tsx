"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * The workflow's tab bar: plain links to each step, so it works without
 * JavaScript; with it, the step in view is marked current as the page
 * scrolls. A step is current once its top passes the middle of the screen.
 * On phones the bar is one swipeable row that keeps the current tab in view.
 */
export function WorkflowTabs({
  steps,
}: {
  steps: { id: string; tab: string }[];
}) {
  const [current, setCurrent] = useState(0);
  const bar = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const markers = Array.from(
      document.querySelectorAll<HTMLElement>("[data-workflow-step]"),
    );
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = window.innerHeight / 2;
      let active = 0;
      markers.forEach((marker, index) => {
        if (marker.getBoundingClientRect().top <= line) active = index;
      });
      setCurrent(active);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  // Keep the current tab visible in the swipeable row, without moving the page.
  useEffect(() => {
    const list = bar.current;
    const tab = list?.children[current] as HTMLElement | undefined;
    if (!list || !tab || list.scrollWidth <= list.clientWidth) return;
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    list.scrollTo({
      left: tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2,
      behavior: reduce ? "auto" : "smooth",
    });
  }, [current]);

  return (
    <nav aria-label="Steps" className="mt-3 px-2 sm:mt-4 sm:px-4">
      <ul
        ref={bar}
        className="relative mx-auto flex w-fit max-w-full snap-x gap-1 overflow-x-auto rounded-full bg-ink p-1.5 shadow-pop [scrollbar-width:none]"
      >
        {steps.map((step, index) => {
          const active = index === current;
          return (
            <li key={step.id} className="shrink-0 snap-center">
              <a
                href={`#step-${step.id}`}
                aria-current={active ? "step" : undefined}
                className={cn(
                  "flex h-10 items-center gap-2 rounded-full pr-4 pl-1.5 text-sm font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-safe:transition-colors",
                  active
                    ? "bg-surface text-ink"
                    : "text-white/75 hover:bg-white/10 hover:text-white",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-7 place-items-center rounded-full text-xs font-semibold tabular-nums",
                    active ? "bg-brand-coral text-ink" : "bg-white/15",
                  )}
                >
                  {index + 1}
                </span>
                {step.tab}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
