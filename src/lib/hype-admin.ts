// The admin fan-payments page (Creator Hub design §6.9): its filters, read
// from search parameters and checked here (anything invalid falls back to the
// default), and its CSV. No framework imports, so node tests cover it.

import { koboToNairaString, textCell } from "./ledger-csv.ts";
import { calendarDay, lagosDateStamp } from "./ledger-filter.ts";

export const HYPE_STATUSES = [
  "started",
  "held",
  "cleared",
  "released_early",
  "reversed",
  "abandoned",
  "needs_review",
] as const;

export type HypeStatus = (typeof HYPE_STATUSES)[number];

export type HypeFilter = {
  status: HypeStatus | null;
  creator: string | null;
  /** Lagos calendar days, YYYY-MM-DD, inclusive. */
  from: string;
  to: string;
  reference: string | null;
  page: number;
};

export type AdminHypeRow = {
  id: string;
  reference: string;
  creatorId: string;
  creatorName: string | null;
  creatorHandle: string | null;
  amountKobo: number;
  chargeKobo: number;
  feeKobo: number;
  netKobo: number;
  totalKobo: number;
  status: string;
  paidAt: string | null;
  clearsAt: string | null;
  createdAt: string;
  disputed: boolean;
};

type Params = Record<string, string | string[] | undefined>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REFERENCE = /^pit_hy_[0-9a-f]{32}$/;
const MAX_PAGE = 100_000;

function first(params: Params, name: string): string {
  const value = params[name];
  const one = Array.isArray(value) ? value[0] : value;
  return typeof one === "string" ? one.trim() : "";
}

/** The filters; the period defaults to this month in Lagos, up to today. */
export function parseHypeFilter(params: Params, now: Date): HypeFilter {
  const today = lagosDateStamp(now);
  const status = first(params, "status");
  const creator = first(params, "creator");
  const reference = first(params, "reference").toLowerCase();
  const rawPage = first(params, "page");
  const page = /^\d{1,6}$/.test(rawPage) ? Number(rawPage) : 1;
  let from = calendarDay(first(params, "from")) ?? `${today.slice(0, 8)}01`;
  let to = calendarDay(first(params, "to")) ?? today;
  if (from > to) [from, to] = [to, from];
  return {
    status: (HYPE_STATUSES as readonly string[]).includes(status)
      ? (status as HypeStatus)
      : null,
    creator: UUID.test(creator) ? creator.toLowerCase() : null,
    from,
    to,
    reference: REFERENCE.test(reference) ? reference : null,
    page: page >= 1 && page <= MAX_PAGE ? page : 1,
  };
}

function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** The period as instants: the start of `from` to the start of the day after `to`, Lagos (UTC+1, no DST). */
export function hypePeriod(filter: HypeFilter): {
  fromAt: string;
  toAt: string;
} {
  return {
    fromAt: `${filter.from}T00:00:00+01:00`,
    toAt: `${nextDay(filter.to)}T00:00:00+01:00`,
  };
}

/** The filters (and optionally a page) as a query string, without the "?". */
export function hypeFilterQuery(filter: HypeFilter, page?: number): string {
  const query = new URLSearchParams();
  if (filter.status) query.set("status", filter.status);
  if (filter.creator) query.set("creator", filter.creator);
  query.set("from", filter.from);
  query.set("to", filter.to);
  if (filter.reference) query.set("reference", filter.reference);
  if (page !== undefined && page > 1) query.set("page", String(page));
  return query.toString();
}

const COLUMNS = [
  "id",
  "reference",
  "creator_id",
  "creator_name",
  "creator_handle",
  "status",
  "disputed",
  "amount_kobo",
  "fan_paid_kobo",
  "fan_paid_naira",
  "charge_kobo",
  "our_fee_kobo",
  "creator_gets_kobo",
  "creator_gets_naira",
  "paid_at",
  "clears_at",
  "created_at",
] as const;

function utc(iso: string | null): string {
  if (iso === null) return "";
  const time = new Date(iso);
  return Number.isNaN(time.getTime()) ? "" : time.toISOString();
}

/** The filtered Hypes as CSV. Never the fan's email (the rows don't carry it). */
export function hypesToCsv(rows: AdminHypeRow[]): string {
  const lines = [COLUMNS.join(",")];
  for (const r of rows) {
    lines.push(
      [
        textCell(r.id),
        textCell(r.reference),
        textCell(r.creatorId),
        textCell(r.creatorName),
        textCell(r.creatorHandle),
        textCell(r.status),
        r.disputed ? "yes" : "no",
        String(r.amountKobo),
        String(r.totalKobo),
        koboToNairaString(r.totalKobo),
        String(r.chargeKobo),
        String(r.feeKobo),
        String(r.netKobo),
        koboToNairaString(r.netKobo),
        utc(r.paidAt),
        utc(r.clearsAt),
        utc(r.createdAt),
      ].join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}
