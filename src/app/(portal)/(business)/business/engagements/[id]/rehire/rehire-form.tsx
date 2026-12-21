"use client";

import { Plus, Trash2 } from "lucide-react";
import { useActionState, useState } from "react";

import { DraftsField } from "@/components/drafts/drafts-field";
import { RightsFields } from "@/components/ugc/rights-fields";
import { Button } from "@/components/ui/button";
import {
  controlClasses,
  FieldLabel,
  FieldMessages,
  selectClasses,
  TextAreaField,
  TextField,
  describedBy,
} from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SelectInput } from "@/components/ui/select-input";
import {
  DELIVERABLE_KINDS,
  MAX_QUANTITY,
  kindLabel,
  parsePrice,
  type Deliverable,
} from "@/lib/campaign";
import { PLATFORM_RULES, PLATFORMS, isPlatform } from "@/lib/creator-profile";
import { BUSINESS_FEE_BPS, MIN_FEE_KOBO } from "@/lib/fees";
import { formatNaira, KOBO_PER_NAIRA } from "@/lib/money";
import {
  MAX_OFFER_DELIVERABLES,
  REHIRE_LIMITS,
  carriedTermsWords,
  rehireFeePreview,
  rehirePrefillNotes,
  unplacedErrors,
} from "@/lib/rehire";
import {
  UGC_MAX_DELIVERABLES,
  UGC_OBJECTIVE_MAX,
  UGC_PRODUCT_MAX,
  type UgcTerms,
} from "@/lib/ugc";
import { cn } from "@/lib/utils";

import { sendRehireOfferAction, type SendRehireOfferState } from "./actions";

type Row = { key: number; platform: string; kind: string; quantity: string };

// The inputs each kind of offer has on screen. An error for any other field
// (a content offer carries its script and lists from the old brief) is still
// said, in one place above the send button.
const SHARED_FIELDS = ["title", "brief", "price", "deliverBy", "note"];
const INFLUENCER_FIELDS = [...SHARED_FIELDS, "deliverables"];
const UGC_FIELDS = [
  ...SHARED_FIELDS,
  "product",
  "objective",
  "deliverables_per_creator",
  "rights",
  "rights_months",
  "rights_territory",
];

/**
 * The offer: an earlier hire's own words and price, all of it editable, a new
 * delivery day and a note. Nothing is charged until the creator accepts and the
 * business pays. The database checks everything again when the offer is sent.
 */
export function RehireForm({
  engagementId,
  creatorName,
  campaignType,
  prefill,
  minDeliverBy,
}: {
  engagementId: string;
  creatorName: string;
  campaignType: "influencer" | "ugc";
  /** The earlier campaign's words, already tidied (stray spaces removed). */
  prefill: {
    title: string;
    brief: string;
    priceKobo: number;
    deliverables: Deliverable[];
    terms: UgcTerms | null;
  };
  /** Lagos today plus the days an offer needs, as "YYYY-MM-DD". */
  minDeliverBy: string;
}) {
  const [state, formAction, pending] = useActionState<
    SendRehireOfferState,
    FormData
  >(sendRehireOfferAction, { status: "idle" });
  const errors = state.errors ?? {};
  const values = state.values ?? {};
  // After a refused send: what was typed. Otherwise the earlier campaign's.
  const typed = (name: string, fallback: string) => values[name] ?? fallback;

  const [brief, setBrief] = useState(typed("brief", prefill.brief));
  const [price, setPrice] = useState(
    typed(
      "price",
      (prefill.priceKobo / KOBO_PER_NAIRA).toLocaleString("en-NG"),
    ),
  );
  const [rows, setRows] = useState<Row[]>(() =>
    prefill.deliverables.map((d, key) => ({
      key,
      platform: d.platform,
      kind: d.kind,
      quantity: String(d.quantity),
    })),
  );
  const [nextKey, setNextKey] = useState(rows.length);

  const terms = prefill.terms;
  const ugc = campaignType === "ugc" && terms !== null;
  const notes = rehirePrefillNotes({ brief, deliverables: rows });
  const parsedPrice = parsePrice(price);
  const fees =
    "kobo" in parsedPrice ? rehireFeePreview(parsedPrice.kobo) : null;
  const elsewhere = unplacedErrors(
    errors,
    ugc ? UGC_FIELDS : INFLUENCER_FIELDS,
  );

  function updateRow(key: number, change: Partial<Row>) {
    setRows((current) =>
      current.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...change };
        // A new platform may not have the old type (no stories on X).
        if (change.platform && isPlatform(change.platform)) {
          const kinds = DELIVERABLE_KINDS[change.platform] as readonly string[];
          if (!kinds.includes(next.kind)) next.kind = kinds[0];
        }
        return next;
      }),
    );
  }

  const briefProblem = errors.brief ?? notes.brief ?? undefined;
  const deliverablesProblem =
    errors.deliverables ?? notes.deliverables ?? undefined;

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="engagementId" value={engagementId} />
      <input type="hidden" name="campaignType" value={campaignType} />

      <section
        aria-labelledby="offer-job"
        className="space-y-5 rounded-card p-4 panel sm:p-5"
      >
        <h2 id="offer-job" className="text-[0.9375rem] font-semibold text-ink">
          The job
        </h2>
        <TextField
          label="Title"
          name="title"
          required
          minLength={5}
          maxLength={100}
          defaultValue={typed("title", prefill.title)}
          error={errors.title}
        />
        {ugc && terms && (
          <>
            <TextField
              label="What is the content for?"
              name="product"
              required
              minLength={2}
              maxLength={UGC_PRODUCT_MAX}
              defaultValue={typed("product", terms.product)}
              error={errors.product}
            />
            <TextAreaField
              label="What should it achieve?"
              name="objective"
              required
              rows={3}
              maxLength={UGC_OBJECTIVE_MAX}
              defaultValue={typed("objective", terms.objective)}
              error={errors.objective}
            />
          </>
        )}
        <div>
          <FieldLabel
            htmlFor="offer-brief"
            aside={
              <span
                className={cn(
                  brief.length > REHIRE_LIMITS.briefMax
                    ? "font-medium text-danger"
                    : "text-muted",
                )}
              >
                {brief.length.toLocaleString("en-NG")}/
                {REHIRE_LIMITS.briefMax.toLocaleString("en-NG")}
              </span>
            }
          >
            Brief
          </FieldLabel>
          {/* No maxLength: a longer old brief is kept for the business to
              shorten, never cut for them. */}
          <textarea
            id="offer-brief"
            name="brief"
            required
            rows={6}
            value={brief}
            onChange={(event) => setBrief(event.target.value)}
            aria-invalid={briefProblem ? true : undefined}
            aria-describedby={describedBy("offer-brief", true, briefProblem)}
            className={cn(
              "mt-2 block w-full rounded-control border bg-surface px-4 py-3 text-base text-ink shadow-[0_1px_2px_rgb(14_14_16/0.04)] focus-visible:border-ink focus-visible:shadow-[0_0_0_4px_rgb(91_61_245/0.12)] motion-safe:transition-[border-color,box-shadow]",
              briefProblem ? "border-danger" : "border-field",
            )}
          />
          <FieldMessages
            id="offer-brief"
            hint={`${REHIRE_LIMITS.briefMin} to ${REHIRE_LIMITS.briefMax.toLocaleString("en-NG")} characters. No phone numbers, emails or links to other apps: you and ${creatorName} talk through Pitchype.`}
            error={briefProblem}
          />
        </div>

        {!ugc && (
          <div>
            <h3 id="offer-lines" className="font-semibold text-ink">
              What they make
            </h3>
            <p className="mt-1 text-sm text-muted">
              Each line is one thing {creatorName} posts. Up to{" "}
              {MAX_OFFER_DELIVERABLES} lines.
            </p>
            <ul
              role="group"
              aria-labelledby="offer-lines"
              aria-describedby={describedBy(
                "deliverables",
                false,
                deliverablesProblem,
              )}
              className="mt-3 space-y-3"
            >
              {rows.map((row, index) => {
                const kinds = isPlatform(row.platform)
                  ? DELIVERABLE_KINDS[row.platform]
                  : [];
                const line = index + 1;
                return (
                  <li
                    key={row.key}
                    className="grid grid-cols-[1fr_1fr] gap-3 rounded-card bg-canvas p-3 ring-1 ring-hairline sm:grid-cols-[1fr_1fr_6rem_auto] sm:items-center"
                  >
                    <SelectInput
                      name="deliverablePlatform"
                      aria-label={`Platform, line ${line}`}
                      value={row.platform}
                      onValueChange={(platform) =>
                        updateRow(row.key, { platform })
                      }
                      options={PLATFORMS.map((p) => ({
                        value: p,
                        label: PLATFORM_RULES[p].label,
                      }))}
                      className={selectClasses({})}
                    />
                    <SelectInput
                      name="deliverableKind"
                      aria-label={`Type, line ${line}`}
                      value={row.kind}
                      onValueChange={(kind) => updateRow(row.key, { kind })}
                      options={kinds.map((k) => ({
                        value: k,
                        label: kindLabel(k, 2),
                      }))}
                      className={selectClasses({})}
                    />
                    <input
                      name="deliverableQuantity"
                      aria-label={`How many, line ${line}`}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={MAX_QUANTITY}
                      value={row.quantity}
                      onChange={(e) =>
                        updateRow(row.key, { quantity: e.target.value })
                      }
                      className={controlClasses({})}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={rows.length === 1}
                      onClick={() =>
                        setRows((current) =>
                          current.filter((r) => r.key !== row.key),
                        )
                      }
                      className="justify-self-start text-danger"
                    >
                      <Trash2 aria-hidden="true" />
                      Remove<span className="sr-only"> line {line}</span>
                    </Button>
                  </li>
                );
              })}
            </ul>
            <FieldMessages id="deliverables" error={deliverablesProblem} />
            {rows.length < MAX_OFFER_DELIVERABLES && (
              <Button
                type="button"
                variant="secondary"
                className="mt-4"
                onClick={() => {
                  setRows((current) => [
                    ...current,
                    {
                      key: nextKey,
                      platform: "instagram",
                      kind: "story",
                      quantity: "1",
                    },
                  ]);
                  setNextKey((k) => k + 1);
                }}
              >
                <Plus aria-hidden="true" />
                Add a line
              </Button>
            )}
          </div>
        )}

        {ugc && terms && (
          <div className="space-y-4">
            <TextField
              label="Pieces of content"
              name="deliverables_per_creator"
              required
              type="number"
              inputMode="numeric"
              min={1}
              max={UGC_MAX_DELIVERABLES}
              className="max-w-40"
              defaultValue={typed(
                "deliverables_per_creator",
                String(terms.deliverables_per_creator),
              )}
              error={errors.deliverables_per_creator}
            />
            {/* The rest of the content brief goes with the offer as it was. */}
            <input
              type="hidden"
              name="content_format"
              value={terms.content_format}
            />
            <input
              type="hidden"
              name="max_video_seconds"
              value={terms.max_video_seconds ?? ""}
            />
            {/* The platforms creators also post on go with the offer as they
                were (editing them here is not built), under the UGC form's own
                field name. */}
            {terms.post_on.map((platform) => (
              <input
                key={`postOn-${platform}`}
                type="hidden"
                name="postOn"
                value={platform}
              />
            ))}
            <input type="hidden" name="script_mode" value={terms.script_mode} />
            <input type="hidden" name="script" value={terms.script ?? ""} />
            <input
              type="hidden"
              name="equipment_note"
              value={terms.equipment_note ?? ""}
            />
            <input
              type="hidden"
              name="samples_required"
              value={terms.samples_required ? "yes" : "no"}
            />
            {(
              [
                ["usage_platforms", terms.usage_platforms],
                ["talking_points", terms.talking_points],
                ["dos", terms.dos],
                ["donts", terms.donts],
                ["languages", terms.languages],
              ] as const
            ).flatMap(([name, items]) =>
              items.map((item, index) => (
                <input
                  key={`${name}-${index}`}
                  type="hidden"
                  name={name}
                  value={item}
                />
              )),
            )}
            <p className="text-sm text-muted">
              Same as before: {carriedTermsWords(terms).join("; ")}.{" "}
              {creatorName} sees all of it with the offer.
            </p>
          </div>
        )}

        {/* Keyed by the tick that came back with a refusal: a form action resets the
            form, and a checkbox that keeps its old state would show unticked. */}
        <DraftsField
          key={values.draftsRequired ?? "off"}
          defaultChecked={values.draftsRequired === "on"}
        />
      </section>

      {ugc && terms && (
        <section
          aria-labelledby="offer-rights"
          className="space-y-5 rounded-card p-4 panel sm:p-5"
        >
          <h2
            id="offer-rights"
            className="text-[0.9375rem] font-semibold text-ink"
          >
            Usage rights
          </h2>
          <RightsFields
            initial={terms}
            showPostOn={false}
            errors={{
              rights: errors.rights,
              rights_months: errors.rights_months,
              rights_territory: errors.rights_territory,
            }}
          />
        </section>
      )}

      <section
        aria-labelledby="offer-pay"
        className="space-y-5 rounded-card p-4 panel sm:p-5"
      >
        <h2 id="offer-pay" className="text-[0.9375rem] font-semibold text-ink">
          Price and date
        </h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="Price (₦)"
            name="price"
            required
            inputMode="numeric"
            placeholder="50,000"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            hint={`At least ${formatNaira(REHIRE_LIMITS.minPriceKobo)}, in whole naira.`}
            error={errors.price}
          />
          <TextField
            label="Due by"
            name="deliverBy"
            type="date"
            min={minDeliverBy}
            required
            hint={`The day the work is due. At least ${REHIRE_LIMITS.minDaysAhead} days from today, so ${creatorName} has time to answer and make it.`}
            defaultValue={typed("deliverBy", "")}
            error={errors.deliverBy}
          />
        </div>
        <TextAreaField
          label="A note to them"
          optional
          name="note"
          rows={3}
          maxLength={REHIRE_LIMITS.noteMax}
          hint="Something personal, like what you liked last time. No phone numbers or emails."
          defaultValue={typed("note", "")}
          error={errors.note}
        />
      </section>

      {fees && (
        <div className="space-y-3 rounded-card bg-canvas p-4 text-sm ring-1 ring-hairline">
          <dl className="space-y-1.5">
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Paid to {creatorName}</dt>
              <dd className="text-ink tabular-nums">
                {formatNaira(fees.priceKobo)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">
                Pitchype fee ({BUSINESS_FEE_BPS / 100}%, at least{" "}
                {formatNaira(MIN_FEE_KOBO)})
              </dt>
              <dd className="text-ink tabular-nums">
                {formatNaira(fees.businessFeeKobo)}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-t border-hairline pt-2 text-base font-semibold">
              <dt className="text-ink">You pay if they accept</dt>
              <dd className="text-ink tabular-nums">
                {formatNaira(fees.businessPaysKobo)}
              </dd>
            </div>
          </dl>
          <p className="text-muted">
            You pay {formatNaira(fees.businessPaysKobo)}:{" "}
            {formatNaira(fees.priceKobo)} to {creatorName} plus our fee of{" "}
            {formatNaira(fees.businessFeeKobo)}. Nothing is charged until they
            accept and you pay.
          </p>
        </div>
      )}
      <p className="text-sm text-muted">
        {creatorName} has {REHIRE_LIMITS.offerDays} days to answer. If they
        accept, you have 48 hours to pay so the work can start; if you don’t,
        the offer lapses and you can send a new one. The money is held until you
        approve the work.
      </p>

      {elsewhere.length > 0 && (
        <div
          role="alert"
          className="rounded-card bg-surface p-4 text-sm ring-1 ring-danger"
        >
          <p className="font-semibold text-ink">Also check</p>
          <p className="mt-1 text-muted">
            These come from the original brief, which this page carries over as
            it was.
          </p>
          <ul className="mt-1 list-disc space-y-1 pl-5 font-medium text-danger">
            {elsewhere.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      <FormMessage status={state.status} message={state.message} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Sending…" : "Send offer"}
      </Button>
    </form>
  );
}
