"use server";

import { refresh } from "next/cache";

import { requireRole } from "@/lib/auth";
import { refreshHubOf } from "@/lib/db/hub";
import {
  listOwnCardPlatforms,
  moveRateLine,
  removeRateLine,
  saveRateLine,
  setRateLineActive,
} from "@/lib/db/rate-card";
import { isUuid, text, type FormState } from "@/lib/form-data";
import { kindLabel } from "@/lib/campaign";
import { PLATFORM_RULES } from "@/lib/creator-profile";
import {
  parseRateLine,
  MAX_RATE_LINES,
  type RateLineField,
} from "@/lib/rate-card";

export type RateLineState = FormState<RateLineField>;

const SAVE_FAILED =
  "We couldn’t save that just now. Please try again in a minute.";

// Every action checks the session and role itself and only touches the
// signed-in creator's own lines: the user id comes from the session, and the
// database's policies hold the same line.

export async function saveRateLineAction(
  _previous: RateLineState,
  form: FormData,
): Promise<RateLineState> {
  const user = await requireRole("influencer");
  const parsed = parseRateLine(form, await listOwnCardPlatforms(user.id));
  if (!parsed.ok) {
    return { status: "error", errors: parsed.errors, values: typed(form) };
  }

  const id = text(form, "id");
  const editing = id !== "";
  if (editing && !isUuid(id)) return { status: "error", message: SAVE_FAILED };

  let result;
  try {
    result = await saveRateLine(user.id, {
      ...parsed.value,
      id: editing ? id : undefined,
    });
  } catch (error) {
    logFailure("save", error);
    return { status: "error", message: SAVE_FAILED, values: typed(form) };
  }
  if (!result.ok) {
    const message = {
      duplicate: `You already have a price for ${PLATFORM_RULES[parsed.value.platform].label} ${kindLabel(parsed.value.kind, 2)}. Edit that one.`,
      limit: `A rate card holds ${MAX_RATE_LINES} lines at most. Remove one to add another.`,
      platform: "Add that account to your profile first.",
    }[result.reason];
    return { status: "error", message, values: typed(form) };
  }

  await refreshHubOf(user.id);
  refresh();
  // Cleared after an add so the next one starts blank; kept after an edit.
  return {
    status: "success",
    message: editing ? "Saved." : "Added to your rate card.",
    values: editing ? typed(form) : undefined,
  };
}

export async function removeRateLineAction(form: FormData): Promise<void> {
  const user = await requireRole("influencer");
  const id = text(form, "lineId");
  if (!isUuid(id)) return;
  await removeRateLine(user.id, id);
  await refreshHubOf(user.id);
  refresh();
}

export async function toggleRateLineAction(form: FormData): Promise<void> {
  const user = await requireRole("influencer");
  const id = text(form, "lineId");
  const active = text(form, "active");
  if (!isUuid(id) || (active !== "true" && active !== "false")) return;
  await setRateLineActive(user.id, id, active === "true");
  await refreshHubOf(user.id);
  refresh();
}

/** Moves a line one place earlier ("up") or later ("down"). */
export async function moveRateLineAction(form: FormData): Promise<void> {
  const user = await requireRole("influencer");
  const id = text(form, "lineId");
  const direction = text(form, "direction");
  if (!isUuid(id) || (direction !== "up" && direction !== "down")) return;
  await moveRateLine(id, direction);
  await refreshHubOf(user.id);
  refresh();
}

/** What was typed, to show again after a refusal. */
function typed(form: FormData): RateLineState["values"] {
  return {
    price: text(form, "price").trim(),
    turnaround: text(form, "turnaround").trim(),
    note: text(form, "note").trim(),
  };
}

function logFailure(what: string, error: unknown) {
  console.error(
    `rate card: ${what} failed`,
    error instanceof Error ? error.message : error,
  );
}
