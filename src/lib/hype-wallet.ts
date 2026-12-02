// Words for Hypes on the creator's wallet and Hypes pages. No framework
// imports, so it can be unit-tested.

import { formatNaira } from "./money.ts";

export type HypeStatusShown =
  "held" | "cleared" | "released_early" | "reversed";

/** Why a payout was refused while a reversed Hype left money owed. */
export function debtOutstandingText(debtKobo: number): string {
  return `You owe ${formatNaira(debtKobo)} from a reversed Hype. Clear it first.`;
}

/** The offer to release held Hypes now, less the early-release fee. */
export function earlyReleaseLine(preview: {
  heldKobo: number;
  releasedKobo: number;
}): string {
  return `${formatNaira(preview.heldKobo)} is on hold. Release it now for ${formatNaira(preview.releasedKobo)}.`;
}

/** Where a Hype stands, in the creator's words. */
export function hypeStatusWords(
  status: HypeStatusShown,
  disputed: boolean,
): string {
  switch (status) {
    case "held":
      return disputed ? "On hold while the fan’s bank checks it" : "On hold";
    case "cleared":
      return "Available";
    case "released_early":
      return "Released early";
    case "reversed":
      return "Reversed by the fan’s bank";
  }
}
