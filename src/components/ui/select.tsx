"use client";

import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { Select as SelectPrimitive } from "radix-ui";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

// shadcn/ui's select, restyled to our tokens and trimmed to the parts we use:
// the list is a white card over the page (hairline and the `pop` shadow),
// like the dropdown menu. Radix brings the keyboard model (arrows, type to
// jump, Escape), focus return and a hidden native select inside forms, so a
// `name` submits like any field. It needs JavaScript to open; with none, the
// trigger shows the current value and does nothing.

const Select = SelectPrimitive.Root;
const SelectValue = SelectPrimitive.Value;

function SelectTrigger({
  className,
  children,
  ...props
}: ComponentProps<typeof SelectPrimitive.Trigger>) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={cn(
        "flex h-11 w-full items-center justify-between gap-2 rounded-control border border-field bg-surface px-4 text-left text-base text-ink whitespace-nowrap outline-none select-none focus-visible:border-ink focus-visible:shadow-[0_0_0_4px_rgb(91_61_245/0.12)] disabled:cursor-not-allowed disabled:opacity-60 data-placeholder:text-muted motion-safe:transition-[border-color,box-shadow] [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      <span className="flex min-w-0 items-center gap-2 truncate">
        {children}
      </span>
      <SelectPrimitive.Icon asChild>
        <ChevronDownIcon className="size-4 text-muted" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
}

function SelectContent({
  className,
  children,
  position = "popper",
  sideOffset = 8,
  container,
  ...props
}: ComponentProps<typeof SelectPrimitive.Content> & {
  /** Where the list is drawn. A list opened inside a native <dialog> must be drawn inside it, or the browser's top layer hides it. */
  container?: HTMLElement;
}) {
  return (
    <SelectPrimitive.Portal container={container}>
      <SelectPrimitive.Content
        data-slot="select-content"
        position={position}
        sideOffset={sideOffset}
        collisionPadding={16}
        className={cn(
          "z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) overflow-hidden rounded-card bg-surface p-1.5 text-body shadow-[0_0_0_1px_var(--color-hairline),var(--shadow-pop)]",
          className,
        )}
        {...props}
      >
        <SelectPrimitive.Viewport>{children}</SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
}

function SelectItem({
  className,
  children,
  ...props
}: ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "relative flex min-h-11 cursor-pointer items-center gap-2 rounded-[0.625rem] pr-9 pl-3 text-sm font-medium text-body outline-none select-none focus:bg-surface-soft focus:text-ink data-disabled:pointer-events-none data-disabled:opacity-50 data-[state=checked]:text-ink [&_svg]:size-4 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      <SelectPrimitive.ItemText>
        <span className="flex items-center gap-2">{children}</span>
      </SelectPrimitive.ItemText>
      <span className="absolute right-3 flex items-center">
        <SelectPrimitive.ItemIndicator>
          <CheckIcon className="text-brand-violet" />
        </SelectPrimitive.ItemIndicator>
      </span>
    </SelectPrimitive.Item>
  );
}

export { Select, SelectContent, SelectItem, SelectTrigger, SelectValue };
