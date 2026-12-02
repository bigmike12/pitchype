// The Hype box on a creator's hub (design §6.3): a fan picks an amount and
// sends the creator money. On the public page it's the working checkout; in
// the editor's preview it's an inert picture of it.

import { HYPE_PRESETS_NAIRA } from "@/lib/hype-form";
import { formatNaira } from "@/lib/money";

import { HypeCheckout } from "./hype-checkout";

export function HypeBox({
  displayName,
  handle,
  mode,
}: {
  displayName: string;
  handle: string;
  mode: "public" | "preview";
}) {
  return (
    <section
      aria-labelledby="hub-hype-title"
      className="rounded-(--hub-radius) border border-(--hub-hairline) bg-(--hub-card) p-5"
    >
      <h2 id="hub-hype-title" className="text-lg font-semibold">
        Send {displayName} a Hype
      </h2>
      <p className="mt-1 text-sm text-(--hub-muted)">
        A tip to say thanks. No account needed.
      </p>
      {mode === "public" ? (
        <HypeCheckout handle={handle} />
      ) : (
        <>
          <ul className="mt-4 flex flex-wrap gap-2">
            {HYPE_PRESETS_NAIRA.map((naira) => (
              <li
                key={naira}
                className="rounded-(--hub-radius) border border-(--hub-hairline) px-3.5 py-2 text-sm font-semibold"
              >
                {formatNaira(naira * 100)}
              </li>
            ))}
            <li className="rounded-(--hub-radius) border border-(--hub-hairline) px-3.5 py-2 text-sm font-semibold">
              Other
            </li>
          </ul>
          <button
            type="button"
            disabled
            aria-disabled="true"
            className="mt-4 h-12 w-full rounded-(--hub-radius) bg-(--hub-accent) font-semibold text-(--hub-accent-text) opacity-70"
          >
            Send a Hype
          </button>
        </>
      )}
    </section>
  );
}
