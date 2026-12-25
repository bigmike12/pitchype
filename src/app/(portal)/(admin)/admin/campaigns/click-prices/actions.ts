"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import { removeClickPrice, setClickPrice } from "@/lib/db/click-prices";
import { listNiches } from "@/lib/db/creators";
import { text } from "@/lib/form-data";
import { KOBO_PER_NAIRA } from "@/lib/money";
import { refusalText } from "@/lib/refusals";

export type ClickPriceState = {
  status: "idle" | "error" | "success";
  message?: string;
  /** What was typed, so a refused save keeps it. */
  values?: { niche: string; min: string; suggested: string };
};

/** Naira as typed, in kobo; null unless it's a whole number. */
function kobo(raw: string): number | null {
  const cleaned = raw.replace(/[₦,\s]/g, "");
  if (!/^\d{1,9}$/.test(cleaned)) return null;
  return Number(cleaned) * KOBO_PER_NAIRA;
}

export async function saveClickPriceAction(
  _previous: ClickPriceState,
  form: FormData,
): Promise<ClickPriceState> {
  await requireRole("admin");
  const values = {
    niche: text(form, "niche"),
    min: text(form, "min"),
    suggested: text(form, "suggested"),
  };
  // "general" is the price for every niche without its own.
  const general = values.niche === "general";
  if (!general) {
    const niches = await listNiches();
    if (!niches.some((n) => n.slug === values.niche)) {
      return { status: "error", message: "Choose a niche.", values };
    }
  }
  const minKobo = kobo(values.min);
  const suggestedKobo = kobo(values.suggested);
  const saved =
    minKobo !== null &&
    suggestedKobo !== null &&
    (await setClickPrice({
      niche: general ? null : values.niche,
      minKobo,
      suggestedKobo,
    }));
  if (!saved) {
    return {
      status: "error",
      message: refusalText("click_price_invalid"),
      values,
    };
  }
  refresh();
  return { status: "success", message: "Saved." };
}

export async function removeClickPriceAction(form: FormData): Promise<void> {
  await requireRole("admin");
  await removeClickPrice(text(form, "niche"));
  refresh();
}
