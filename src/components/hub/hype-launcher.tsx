"use client";

// The floating Hype button on a public hub page (design 2026-12-03 §5.4): it
// sits at the bottom-right and opens the checkout in a native <dialog>, a
// bottom sheet on phones and a centred card from sm up. showModal() traps
// focus, closes on Esc and gives focus back to the button. The dialog keeps
// its own open state, so a checkout error re-renders inside it.

import { Heart, X } from "lucide-react";
import { useRef, type ReactNode } from "react";

export function HypeLauncher({
  displayName,
  children,
}: {
  displayName: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className="fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 inline-flex h-12 items-center gap-2 rounded-full bg-(--hub-accent) px-5 font-semibold text-(--hub-accent-text) shadow-[0_8px_24px_rgb(14_14_16/0.25)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--hub-ink) motion-safe:transition-transform motion-safe:hover:-translate-y-px"
      >
        <Heart aria-hidden="true" className="size-5" />
        Hype
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="hub-hype-title"
        // A click on the dialog element itself is a click on its backdrop:
        // the content fills it, with the padding on the inner box.
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
        className="hub-hype-dialog w-full bg-(--hub-card) p-0 text-(--hub-ink) max-sm:mt-auto max-sm:mb-0 max-sm:max-h-[90dvh] max-sm:max-w-none max-sm:rounded-t-[1.5rem] sm:m-auto sm:max-w-[26rem] sm:rounded-[min(var(--hub-radius),1.75rem)]"
      >
        <div className="p-5">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2
                id="hub-hype-title"
                className="text-lg font-semibold break-words"
              >
                Send {displayName} a Hype
              </h2>
              <p className="mt-1 text-sm text-(--hub-muted)">
                A tip to say thanks. No account needed.
              </p>
            </div>
            <button
              type="button"
              aria-label="Close"
              onClick={() => dialog.current?.close()}
              className="-mt-1 -mr-1 inline-flex size-10 shrink-0 items-center justify-center rounded-full text-(--hub-muted) hover:text-(--hub-ink) focus-visible:outline-2 focus-visible:outline-(--hub-accent)"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}
