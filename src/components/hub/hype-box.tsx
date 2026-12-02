// The Hype box on a creator's hub (design §6.3): a fan picks an amount and
// sends the creator money. This is the display; paying is wired in by the
// Hype checkout (src/app/hub/[handle]/actions.ts).

const PRESETS_NAIRA = [500, 1_000, 2_000, 5_000];

export function HypeBox({ displayName }: { displayName: string }) {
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
      <ul className="mt-4 flex flex-wrap gap-2">
        {PRESETS_NAIRA.map((naira) => (
          <li
            key={naira}
            className="rounded-(--hub-radius) border border-(--hub-hairline) px-3.5 py-2 text-sm font-semibold"
          >
            ₦{naira.toLocaleString("en-NG")}
          </li>
        ))}
      </ul>
      <button
        type="button"
        disabled
        aria-disabled="true"
        className="mt-4 h-12 w-full rounded-(--hub-radius) bg-(--hub-accent) font-semibold text-(--hub-accent-text) opacity-70"
      >
        Send a Hype
      </button>
    </section>
  );
}
