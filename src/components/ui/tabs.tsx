"use client";

import { Tabs as TabsPrimitive } from "radix-ui";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

// shadcn/ui's tabs, restyled to our tokens: the same `surface-soft` track and
// white current pill as `FilterTabs`, but these switch panels on one page
// instead of linking to another. Radix brings the roles, arrow-key movement
// and the link between each tab and its panel. The track scrolls sideways on
// a phone when the tabs don't fit.

const Tabs = TabsPrimitive.Root;

function TabsList({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        "inline-flex max-w-full gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-control bg-surface-soft p-1 ring-1 ring-hairline",
        className,
      )}
      {...props}
    />
  );
}

function TabsTrigger({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "group inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-[0.5rem] px-3 text-sm font-medium whitespace-nowrap text-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ink motion-safe:transition-colors lg:min-h-8",
        "data-[state=active]:bg-white data-[state=active]:font-semibold data-[state=active]:text-ink data-[state=active]:shadow-card data-[state=active]:ring-1 data-[state=active]:ring-hairline",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("outline-none", className)}
      {...props}
    />
  );
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
