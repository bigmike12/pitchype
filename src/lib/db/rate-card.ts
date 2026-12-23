// Rate cards and their requests: the only code that talks to the database
// about them (CLAUDE.md §2a). Rules and sums are in src/lib/rate-card.ts.

import "server-only";

import type { RateLineData } from "@/components/hub/types";
import type { DeliverableKind } from "@/lib/campaign";
import { isPlatform, type Platform } from "@/lib/creator-profile";
import {
  MAX_RATE_LINES,
  type RateLineInput,
  type RateRequestInput,
} from "@/lib/rate-card";
import { createAdminClient } from "@/lib/supabase/admin";
import { profilePhotoUrl } from "@/lib/storage";
import { createSessionClient } from "@/lib/supabase/server";

import { refused, type Refused, type Result } from "./refusal";

/**
 * The daily job's step: marks requests nobody answered in 5 days as lapsed and
 * tells their brands, once each. Returns how many it lapsed. Safe to run twice
 * or late (lapse_rate_requests()).
 */
export async function lapseRateRequests(): Promise<number> {
  const { data, error } = await createAdminClient().rpc("lapse_rate_requests");
  if (error) throw new Error(`rate request lapse failed (${error.code})`);
  return typeof data === "number" ? data : 0;
}

/**
 * Whether a campaign is the hidden one behind a direct hire: a rate-card order
 * or a rehire offer (any source but a campaign the business listed). Asked by
 * its owner (row level security shows a business only its own campaigns). The
 * name is the rate card's; both kinds of hire send the business back to its
 * Requests page.
 */
export async function isRateCardOrder(campaignId: string): Promise<boolean> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("campaigns")
    .select("source")
    .eq("id", campaignId)
    .maybeSingle();
  if (error) throw new Error(`campaign lookup failed (${error.code})`);
  return data !== null && data.source !== "campaign";
}

// A creator's own card ----------------------------------------------------------------
// Written with the creator's session under row level security: the policies on
// rate_card_lines let a creator touch only their own lines.

export type OwnRateLine = {
  id: string;
  platform: Platform;
  kind: DeliverableKind;
  priceKobo: number;
  turnaroundDays: number;
  note: string | null;
  position: number;
  active: boolean;
};

export async function listOwnRateLines(userId: string): Promise<OwnRateLine[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("rate_card_lines")
    .select(
      "id, platform, kind, price_kobo, turnaround_days, note, position, active",
    )
    .eq("user_id", userId)
    .order("position");
  if (error) throw new Error(`rate card lookup failed (${error.code})`);
  return data.flatMap((row) =>
    isPlatform(row.platform)
      ? [
          {
            id: row.id,
            platform: row.platform,
            kind: row.kind as DeliverableKind,
            priceKobo: Number(row.price_kobo),
            turnaroundDays: row.turnaround_days,
            note: row.note,
            position: row.position,
            active: row.active,
          },
        ]
      : [],
  );
}

/** The platforms on the creator's profile: the only ones a line may be for. */
export async function listOwnCardPlatforms(
  userId: string,
): Promise<Platform[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase
    .from("influencer_platforms")
    .select("platform")
    .eq("user_id", userId);
  if (error) throw new Error(`platforms lookup failed (${error.code})`);
  return data.flatMap((row) =>
    isPlatform(row.platform) ? [row.platform] : [],
  );
}

export type SaveRateLineResult =
  { ok: true } | { ok: false; reason: "duplicate" | "limit" | "platform" };

/**
 * Adds a line (no `id`) at the end of the card, or changes the price,
 * turnaround and note of an existing one: a line's platform and kind never
 * change, so editing can't collide with another line.
 */
export async function saveRateLine(
  userId: string,
  input: RateLineInput & { id?: string },
): Promise<SaveRateLineResult> {
  const supabase = await createSessionClient();

  if (input.id) {
    const { error } = await supabase
      .from("rate_card_lines")
      .update({
        price_kobo: input.priceKobo,
        turnaround_days: input.turnaroundDays,
        note: input.note,
      })
      .eq("id", input.id)
      .eq("user_id", userId);
    if (error) throw new Error(`rate line update failed (${error.code})`);
    return { ok: true };
  }

  const existing = await listOwnRateLines(userId);
  if (existing.length >= MAX_RATE_LINES) return { ok: false, reason: "limit" };
  if (
    existing.some((l) => l.platform === input.platform && l.kind === input.kind)
  ) {
    return { ok: false, reason: "duplicate" };
  }

  // Removing lines leaves gaps, so "last + 1" can pass the card's top position
  // (12) long before 12 lines exist. Close the gaps first, in order, so that
  // each line only ever moves to a free, lower number.
  let next =
    existing.length === 0 ? 1 : existing[existing.length - 1].position + 1;
  if (next > MAX_RATE_LINES) {
    for (const [index, line] of existing.entries()) {
      if (line.position === index + 1) continue;
      const { error } = await supabase
        .from("rate_card_lines")
        .update({ position: index + 1 })
        .eq("id", line.id)
        .eq("user_id", userId);
      if (error) throw new Error(`rate line renumber failed (${error.code})`);
    }
    next = existing.length + 1;
  }

  const { error } = await supabase.from("rate_card_lines").insert({
    user_id: userId,
    platform: input.platform,
    kind: input.kind,
    price_kobo: input.priceKobo,
    turnaround_days: input.turnaroundDays,
    note: input.note,
    position: next,
  });
  if (!error) return { ok: true };
  // 23505: another tab added the same platform and kind; 23514: the platform
  // is no longer on the profile (the trigger) or a value broke a check.
  if (error.code === "23505") return { ok: false, reason: "duplicate" };
  if (
    error.code === "23514" &&
    error.message.includes("platform on the profile")
  ) {
    return { ok: false, reason: "platform" };
  }
  throw new Error(`rate line insert failed (${error.code})`);
}

export async function removeRateLine(
  userId: string,
  id: string,
): Promise<void> {
  const supabase = await createSessionClient();
  const { error } = await supabase
    .from("rate_card_lines")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw new Error(`rate line delete failed (${error.code})`);
}

export async function setRateLineActive(
  userId: string,
  id: string,
  active: boolean,
): Promise<void> {
  const supabase = await createSessionClient();
  const { error } = await supabase
    .from("rate_card_lines")
    .update({ active })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw new Error(`rate line switch failed (${error.code})`);
}

/** Swaps a line with its neighbour (move_rate_line(), which checks ownership). */
export async function moveRateLine(
  id: string,
  direction: "up" | "down",
): Promise<void> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("move_rate_line", {
    line: id,
    dir: direction,
  });
  if (error) throw new Error(`rate line move failed (${error.code})`);
}

/**
 * A listed creator's switched-on lines, in order, for their public profile
 * (public_rate_card()); empty for a handle that isn't listed, whatever the
 * reason, so the page never hints that it exists.
 */
export async function getPublicRateCard(slug: string): Promise<RateLineData[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("public_rate_card", { h: slug });
  if (error) throw new Error(`rate card lookup failed (${error.code})`);
  if (!Array.isArray(data)) return [];
  return (data as unknown as RateLineData[]).filter((line) =>
    isPlatform(line.platform),
  );
}

// Requests ----------------------------------------------------------------------------
// A brand's request to a creator for one line of their card, and the creator's
// answer. The rules and the money-free state changes are in the database
// functions (20261207102000, 20261207102100); these wrap them.

export type RateRequest = {
  id: string;
  status: "pending" | "accepted" | "declined" | "lapsed" | "withdrawn";
  /** "2 Instagram reels". */
  lineLabel: string;
  platform: Platform;
  kind: DeliverableKind;
  quantity: number;
  unitPriceKobo: number;
  turnaroundDays: number;
  brief: string;
  /** The brand asked for a draft to approve before the creator posts (frozen when it was sent). */
  draftsRequired: boolean;
  declineReason: string | null;
  expiresAt: string;
  createdAt: string;
  decidedAt: string | null;
  engagementId: string | null;
  /** The other person: the brand for a creator, the creator for a brand. */
  counterpart: { name: string; handle: string | null; photoUrl: string | null };
  /** For an accepted request, the hire it made, so the page can say if payment is still open. */
  hire: { status: string; payBy: string } | null;
};

type RequestRow = {
  id: string;
  status: RateRequest["status"];
  line: string;
  platform: Platform;
  kind: DeliverableKind;
  quantity: number;
  unitPriceKobo: number;
  turnaroundDays: number;
  brief: string;
  declineReason: string | null;
  expiresAt: string;
  createdAt: string;
  decidedAt: string | null;
  engagementId: string | null;
  counterpart: {
    name: string;
    handle: string | null;
    photo: { mediaKey: string; photoVersion: number | null } | null;
  };
};

/** The signed-in person's requests as brand or creator, newest first (my_rate_requests()). */
export async function listMyRateRequests(): Promise<RateRequest[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("my_rate_requests");
  if (error) throw new Error(`rate requests lookup failed (${error.code})`);
  const rows = (Array.isArray(data) ? data : []) as unknown as RequestRow[];

  // The switch is read from the table (the people on a request can read it),
  // not added to the list function, so that function stays as it was.
  const switches = new Map<string, boolean>();
  if (rows.length > 0) {
    const asked = await supabase
      .from("rate_card_requests")
      .select("id, drafts_required")
      .in(
        "id",
        rows.map((r) => r.id),
      );
    if (asked.error) {
      throw new Error(
        `rate request switch lookup failed (${asked.error.code})`,
      );
    }
    for (const row of asked.data) switches.set(row.id, row.drafts_required);
  }

  const hireIds = rows.flatMap((r) => (r.engagementId ? [r.engagementId] : []));
  const hires = new Map<string, { status: string; payBy: string }>();
  if (hireIds.length > 0) {
    const found = await supabase
      .from("engagements")
      .select("id, status, pay_by")
      .in("id", hireIds);
    if (found.error) {
      throw new Error(`rate request hires lookup failed (${found.error.code})`);
    }
    for (const e of found.data) {
      hires.set(e.id, { status: e.status, payBy: e.pay_by });
    }
  }

  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    lineLabel: r.line,
    platform: r.platform,
    kind: r.kind,
    quantity: r.quantity,
    unitPriceKobo: Number(r.unitPriceKobo),
    turnaroundDays: r.turnaroundDays,
    brief: r.brief,
    draftsRequired: switches.get(r.id) ?? false,
    declineReason: r.declineReason,
    expiresAt: r.expiresAt,
    createdAt: r.createdAt,
    decidedAt: r.decidedAt,
    engagementId: r.engagementId,
    counterpart: {
      name: r.counterpart.name,
      handle: r.counterpart.handle,
      photoUrl: r.counterpart.photo
        ? profilePhotoUrl(
            r.counterpart.photo.mediaKey,
            r.counterpart.photo.photoVersion,
          )
        : null,
    },
    hire: r.engagementId ? (hires.get(r.engagementId) ?? null) : null,
  }));
}

/** A brand sends a request for a line. Refusals come back as a typed reason. */
export async function sendRateRequest(
  input: RateRequestInput,
): Promise<Result<{ id: string }>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("send_rate_request", {
    line: input.lineId,
    qty: input.quantity,
    brief: input.brief,
    require_draft: input.draftsRequired,
  });
  if (error) return refused(error, "rate request send");
  return { ok: true, value: { id: data } };
}

/** A creator accepts: the request becomes a hire waiting for the brand's payment. */
export async function acceptRateRequest(
  id: string,
): Promise<Result<{ engagementId: string }>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("accept_rate_request", {
    request: id,
  });
  if (error) return refused(error, "rate request accept");
  return { ok: true, value: { engagementId: data } };
}

export async function declineRateRequest(
  id: string,
  reason: string | null,
): Promise<{ ok: true } | Refused> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("decline_rate_request", {
    request: id,
    reason: reason ?? undefined,
  });
  if (error) return refused(error, "rate request decline");
  return { ok: true };
}

export async function withdrawRateRequest(
  id: string,
): Promise<{ ok: true } | Refused> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("withdraw_rate_request", {
    request: id,
  });
  if (error) return refused(error, "rate request withdraw");
  return { ok: true };
}
