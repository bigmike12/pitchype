// Rehire offers ("Work with them again"): the only code that calls the rehire
// functions in the database (CLAUDE.md §2a). The rules and words are in
// src/lib/rehire.ts; the state changes and every check that matters are in the
// database functions (20261221100100, 20261221100200). Written like the rate
// card's requests in db/rate-card.ts.

import "server-only";

import type { Deliverable } from "@/lib/campaign";
import type { CheckedRehireOffer, RehireOfferState } from "@/lib/rehire";
import { profilePhotoUrl } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";
import type { UgcTerms } from "@/lib/ugc";

import { refused, type Refused, type Result } from "./refusal";

/**
 * The daily job's step: marks offers nobody answered in 5 days as lapsed and
 * tells their businesses, once each. Returns how many it lapsed. Safe to run
 * twice or late (lapse_rehire_offers()).
 */
export async function lapseRehireOffers(): Promise<number> {
  const { data, error } = await createAdminClient().rpc("lapse_rehire_offers");
  if (error) throw new Error(`rehire offer lapse failed (${error.code})`);
  return typeof data === "number" ? data : 0;
}

// The form's starting point ------------------------------------------------------------

/** An earlier hire's own fields, all editable, for the "Work with them again" form. */
export type RehirePrefill = {
  engagementId: string;
  creatorName: string;
  campaignType: "influencer" | "ugc";
  title: string;
  brief: string;
  priceKobo: number;
  deliverables: Deliverable[];
  /** A content offer's rights terms; null for an influencer offer. */
  terms: UgcTerms | null;
};

type PrefillRow = {
  engagement_id: string;
  creator_name: string;
  campaign_type: "influencer" | "ugc";
  title: string;
  brief: string;
  price_kobo: number;
  deliverables: Deliverable[];
  terms: UgcTerms | null;
};

/**
 * What an offer can start from, for one of the business's own hires
 * (rehire_prefill()). Refused (hire_not_rehireable) when the hire didn't
 * finish with the whole price released to the creator, so a page can hide the
 * button; a hire that isn't theirs reads as not found.
 */
export async function getRehirePrefill(
  engagementId: string,
): Promise<Result<RehirePrefill>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("rehire_prefill", {
    engagement: engagementId,
  });
  if (error) return refused(error, "rehire prefill");
  const row = data as unknown as PrefillRow;
  return {
    ok: true,
    value: {
      engagementId: row.engagement_id,
      creatorName: row.creator_name,
      campaignType: row.campaign_type,
      title: row.title,
      brief: row.brief,
      priceKobo: Number(row.price_kobo),
      deliverables: row.deliverables,
      terms: row.terms,
    },
  };
}

// Offers ------------------------------------------------------------------------------

export type RehireOffer = {
  id: string;
  status: RehireOfferState;
  campaignType: "influencer" | "ugc";
  title: string;
  brief: string;
  priceKobo: number;
  deliverBy: string;
  note: string | null;
  deliverables: Deliverable[];
  terms: UgcTerms | null;
  /** The business asked for a draft to approve before the creator posts (frozen when it was sent). */
  draftsRequired: boolean;
  declineReason: string | null;
  expiresAt: string;
  createdAt: string;
  decidedAt: string | null;
  sourceEngagementId: string;
  engagementId: string | null;
  /** The other person: the business for a creator, the creator for a business. */
  counterpart: { name: string; handle: string | null; photoUrl: string | null };
  /** For an accepted offer, the hire it made, so the page can say if payment is still open. */
  hire: { status: string; payBy: string } | null;
};

type OfferRow = Omit<
  RehireOffer,
  "counterpart" | "hire" | "priceKobo" | "draftsRequired"
> & {
  priceKobo: number;
  counterpart: {
    name: string;
    handle: string | null;
    photo: { mediaKey: string; photoVersion: number | null } | null;
  };
};

/** The signed-in person's offers as business or creator, newest first (my_rehire_offers()). */
export async function myRehireOffers(): Promise<RehireOffer[]> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("my_rehire_offers");
  if (error) throw new Error(`rehire offers lookup failed (${error.code})`);
  const rows = (Array.isArray(data) ? data : []) as unknown as OfferRow[];

  // The switch is read from the table (the people on an offer can read it), not
  // added to the list function, so that function stays as it was.
  const switches = new Map<string, boolean>();
  if (rows.length > 0) {
    const asked = await supabase
      .from("rehire_offers")
      .select("id, drafts_required")
      .in(
        "id",
        rows.map((r) => r.id),
      );
    if (asked.error) {
      throw new Error(
        `rehire offer switch lookup failed (${asked.error.code})`,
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
      throw new Error(`rehire offer hires lookup failed (${found.error.code})`);
    }
    for (const e of found.data) {
      hires.set(e.id, { status: e.status, payBy: e.pay_by });
    }
  }

  return rows.map(({ counterpart, ...r }) => ({
    ...r,
    priceKobo: Number(r.priceKobo),
    draftsRequired: switches.get(r.id) ?? false,
    counterpart: {
      name: counterpart.name,
      handle: counterpart.handle,
      photoUrl: counterpart.photo
        ? profilePhotoUrl(
            counterpart.photo.mediaKey,
            counterpart.photo.photoVersion,
          )
        : null,
    },
    hire: r.engagementId ? (hires.get(r.engagementId) ?? null) : null,
  }));
}

/**
 * A business sends an offer from one of its settled hires. The creator comes
 * from the hire; the database re-checks everything the creator will be asked
 * to agree to, so an offer that can't be accepted is never stored.
 */
export async function sendRehireOffer(
  input: CheckedRehireOffer & { engagementId: string },
): Promise<Result<{ id: string }>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("send_rehire_offer", {
    source_engagement: input.engagementId,
    offer_title: input.title,
    offer_brief: input.brief,
    offer_price_kobo: input.priceKobo,
    offer_deliver_by: input.deliverBy,
    // The function turns a blank note into none, so "" is the way to say none.
    offer_note: input.note ?? "",
    offer_deliverables: input.deliverables.map((d) => ({
      platform: d.platform,
      kind: d.kind,
      quantity: d.quantity,
    })),
    offer_terms: input.terms,
    offer_require_draft: input.draftsRequired,
  });
  if (error) return refused(error, "rehire offer send");
  return { ok: true, value: { id: data } };
}

/**
 * A creator accepts: the offer becomes a hire waiting for the business's
 * payment. A content offer needs `acceptUsageTerms` ticked.
 */
export async function acceptRehireOffer(
  offerId: string,
  acceptUsageTerms: boolean,
): Promise<Result<{ engagementId: string }>> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("accept_rehire_offer", {
    offer: offerId,
    accept_usage_terms: acceptUsageTerms,
  });
  if (error) return refused(error, "rehire offer accept");
  return { ok: true, value: { engagementId: data } };
}

export async function declineRehireOffer(
  offerId: string,
  reason?: string | null,
): Promise<{ ok: true } | Refused> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("decline_rehire_offer", {
    offer: offerId,
    reason: reason ?? undefined,
  });
  if (error) return refused(error, "rehire offer decline");
  return { ok: true };
}

export async function withdrawRehireOffer(
  offerId: string,
): Promise<{ ok: true } | Refused> {
  const supabase = await createSessionClient();
  const { error } = await supabase.rpc("withdraw_rehire_offer", {
    offer: offerId,
  });
  if (error) return refused(error, "rehire offer withdraw");
  return { ok: true };
}
