// What a business sees of a UGC campaign's results: reading the answer of
// campaign_ugc_summary() and the words around its figures. Pure, no framework
// imports, so it can be unit-tested. The counting is in the database; this
// file only checks the shape and says what the numbers read as. Reach, views
// and clicks are not part of UGC results: nothing here reads them.

export type UgcSummary = {
  hired: number;
  paid: number;
  deliverablesExpected: number;
  /** Hires with at least one submission. */
  submitted: number;
  /** Hires accepted or auto-released. */
  approved: number;
  submissions: number;
  denials: number;
  /** Denials per submission, 0 to 1; null before any submission. */
  revisionRate: number | null;
  /** Days from starting work to the first submission; null before any. */
  avgDeliveryDays: number | null;
  spentKobo: number;
  /** Spent over approved deliverables, whole kobo; null before any approval. */
  costPerDeliverableKobo: number | null;
};

type Obj = { [key: string]: unknown };

const isObj = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const count = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;

/** A number that may be null, but if present must pass `ok`. */
function nullable(
  value: unknown,
  ok: (n: number) => boolean,
): number | null | undefined {
  if (value === null) return null;
  return typeof value === "number" && Number.isFinite(value) && ok(value)
    ? value
    : undefined;
}

/**
 * The summary from database JSON, or null when any figure is missing or
 * isn't the kind of number it should be. Strict on purpose: a surprise in
 * the answer must not turn into a quiet zero on a money screen.
 */
export function parseUgcSummary(value: unknown): UgcSummary | null {
  if (!isObj(value)) return null;
  const hired = count(value.hired);
  const paid = count(value.paid);
  const deliverablesExpected = count(value.deliverables_expected);
  const submitted = count(value.submitted);
  const approved = count(value.approved);
  const submissions = count(value.submissions);
  const denials = count(value.denials);
  const spentKobo = count(value.spent_kobo);
  const revisionRate = nullable(value.revision_rate, (n) => n >= 0 && n <= 1);
  const avgDeliveryDays = nullable(value.avg_delivery_days, (n) => n >= 0);
  const costPerDeliverableKobo = nullable(
    value.cost_per_deliverable_kobo,
    (n) => Number.isSafeInteger(n) && n >= 0,
  );
  if (
    hired === null ||
    paid === null ||
    deliverablesExpected === null ||
    submitted === null ||
    approved === null ||
    submissions === null ||
    denials === null ||
    spentKobo === null ||
    revisionRate === undefined ||
    avgDeliveryDays === undefined ||
    costPerDeliverableKobo === undefined
  ) {
    return null;
  }
  return {
    hired,
    paid,
    deliverablesExpected,
    submitted,
    approved,
    submissions,
    denials,
    revisionRate,
    avgDeliveryDays,
    spentKobo,
    costPerDeliverableKobo,
  };
}

/** "33%", the share of submissions that were sent back; a dash before any. */
export function revisionRateWords(rate: number | null): string {
  return rate === null ? "–" : `${Math.round(rate * 100)}%`;
}

/** "1.5 days", "1 day", or a dash before any delivery. */
export function deliveryDaysWords(days: number | null): string {
  if (days === null) return "–";
  return `${days} ${days === 1 ? "day" : "days"}`;
}

/**
 * A hire's delivery. Every submission holds all the pieces (the submit action
 * takes them as links, an uploaded video or the approved draft, and refuses a
 * short one), so the links in it can't be counted: with live posting they hold
 * the post links too, or only those.
 */
export function deliveredWords(rounds: number, expected: number): string {
  return rounds === 0 ? "None yet" : `${expected} of ${expected}`;
}

const HIRE_STATUS_WORDS: Record<string, string> = {
  awaiting_payment: "Waiting for payment",
  funded: "Not started",
  in_progress: "In progress",
  submitted: "To review",
  denied: "Sent back",
  disputed: "In dispute",
  accepted: "Accepted",
  auto_released: "Released automatically",
};

/** A hire's status as a business reads it. */
export const hireStatusWords = (status: string) =>
  HIRE_STATUS_WORDS[status] ?? status;
