"use client";

// Toasts (shadcn/ui's Sonner, restyled to our tokens): a short note that an
// action worked or didn't, floating at the top of the screen. FormMessage
// raises them for every form (form-message.tsx); anything else calls
// toast.success() or toast.error() from "sonner". Mounted once, in the root
// layout. Sonner announces each toast in its own live region and stills its
// movement under prefers-reduced-motion.

import { CircleCheck, CircleX, Info } from "lucide-react";
import { Toaster as Sonner } from "sonner";

export function Toaster() {
  return (
    <Sonner
      position="top-right"
      // Under the portal's 64px top bar and the marketing header.
      offset={{ top: 72 }}
      mobileOffset={{ top: 72 }}
      gap={8}
      icons={{
        success: <CircleCheck className="size-5 text-success" />,
        error: <CircleX className="size-5 text-danger" />,
        info: <Info className="size-5 text-muted" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "panel flex w-full items-start gap-3 rounded-card p-4 text-sm text-ink shadow-pop sm:w-[24rem]",
          icon: "mt-px shrink-0",
          content: "min-w-0 flex-1",
          title: "font-medium",
          description: "mt-0.5 text-muted",
        },
      }}
    />
  );
}
