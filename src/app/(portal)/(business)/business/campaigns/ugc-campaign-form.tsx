"use client";

import {
  ArrowLeft,
  ArrowRight,
  Plus,
  PencilLine,
  Rocket,
  ShieldCheck,
  Lock,
  Trash2,
  Users,
  Wallet,
} from "lucide-react";
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import {
  controlClasses,
  FieldMessages,
  TextAreaField,
  TextField,
} from "@/components/ui/field";
import { ChoiceGroup } from "@/components/ui/choice-group";
import { FormMessage } from "@/components/ui/form-message";
import { DraftsField } from "@/components/drafts/drafts-field";
import { RightsFields } from "@/components/ugc/rights-fields";
import {
  BRIEF_MAX,
  CONTENT_STYLES,
  GUIDELINES_MAX,
  MAX_CAMPAIGN_NICHES,
  MAX_PLACES,
  MIN_PRICE_NAIRA,
  maxSpend,
} from "@/lib/campaign";
import type { UgcPreset } from "@/lib/campaign-goals";
import type { Niche } from "@/lib/db/creators";
import { splitRepeated } from "@/lib/form-data";
import { formatNaira, KOBO_PER_NAIRA } from "@/lib/money";
import { NIGERIAN_STATES, stateLabel } from "@/lib/profile";
import {
  UGC_CONTENT_FORMATS,
  UGC_EQUIPMENT_MAX,
  UGC_LANGUAGES,
  UGC_MAX_DELIVERABLES,
  UGC_MAX_LANGUAGES,
  UGC_MAX_USAGE_PLATFORMS,
  UGC_MAX_VIDEO_SECONDS,
  UGC_MIN_VIDEO_SECONDS,
  UGC_OBJECTIVE_MAX,
  UGC_POINT_MAX_CHARS,
  UGC_POINTS_MAX_ITEMS,
  UGC_PRODUCT_MAX,
  UGC_RIGHTS,
  UGC_SCRIPT_MAX,
  UGC_SCRIPT_MODES,
  UGC_USAGE_PLATFORMS,
  isPostPlatform,
  perDeliverableKobo,
  type UgcCampaignInput,
} from "@/lib/ugc";
import { cn } from "@/lib/utils";

import { BuilderStep, SpendSummary, StepProgress } from "./campaign-form";
import { saveUgcCampaignAction, type UgcFormState } from "./ugc-actions";

/** The four steps, in order: a short name for the progress bar. */
const STEPS = ["Brief", "Creators", "The work", "Usage rights"];

// Which step holds each field, so a refused save opens the step to fix.
const FIELD_STEP: Record<string, number> = {
  title: 0,
  brief: 0,
  guidelines: 0,
  product: 0,
  objective: 0,
  content_format: 0,
  max_video_seconds: 0,
  content_style: 0,
  usage_platforms: 0,
  talking_points: 0,
  dos: 0,
  donts: 0,
  script_mode: 0,
  script: 0,
  niches: 1,
  states: 1,
  languages: 1,
  equipment_note: 1,
  deliverables_per_creator: 2,
  price: 2,
  places: 2,
  applicationsCloseOn: 2,
  deliverBy: 2,
  rights: 3,
  rights_months: 3,
  rights_territory: 3,
};

const YES_NO = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

/** Newly opened form: what is filled in before the business types anything. */
const NEW_CAMPAIGN: Record<string, string> = {
  content_format: "video",
  script_mode: "optional",
  where: "anywhere",
  samples_required: "yes",
  deliverables_per_creator: "1",
  places: "1",
  rights_months: "12",
  rights_territory: "nigeria",
  rights_portfolio: "yes",
};

/**
 * The form's values as strings, the shape a refused save sends back, so one
 * lookup serves a new form, a saved draft and a form shown again after an
 * error. A list is its items joined by new lines; a tick is "on".
 */
function initialValues(
  initial?: UgcCampaignInput,
  preset?: UgcPreset,
): Record<string, string> {
  if (!initial) return { ...NEW_CAMPAIGN, ...preset?.values };
  const { shared, terms } = initial;
  const values: Record<string, string> = {
    title: shared.title,
    brief: shared.brief,
    guidelines: shared.guidelines ?? "",
    content_style: shared.content_style ?? "",
    where: shared.states.length > 0 ? "states" : "anywhere",
    states: shared.states.join("\n"),
    niches: shared.niches.join("\n"),
    price: (shared.price_kobo / KOBO_PER_NAIRA).toLocaleString("en-NG"),
    places: String(shared.places),
    applicationsCloseOn: shared.applications_close_on,
    deliverBy: shared.deliver_by,
    product: terms.product,
    objective: terms.objective,
    content_format: terms.content_format,
    max_video_seconds: terms.max_video_seconds?.toString() ?? "",
    usage_platforms: terms.usage_platforms.join("\n"),
    deliverables_per_creator: String(terms.deliverables_per_creator),
    talking_points: terms.talking_points.join("\n"),
    dos: terms.dos.join("\n"),
    donts: terms.donts.join("\n"),
    script_mode: terms.script_mode,
    script: terms.script ?? "",
    languages: terms.languages.join("\n"),
    equipment_note: terms.equipment_note ?? "",
    samples_required: terms.samples_required ? "yes" : "no",
    rights_months: terms.rights_months?.toString() ?? "none",
    rights_territory: terms.rights_territory,
    rights_portfolio: terms.rights_portfolio ? "yes" : "no",
    postOn: terms.post_on.join("\n"),
  };
  for (const right of UGC_RIGHTS) {
    if (terms[`rights_${right.key}`]) values[`rights_${right.key}`] = "on";
  }
  if (terms.rights_repost_by_others) values.rights_repost_by_others = "on";
  return values;
}

/** Create a UGC campaign, or edit one that is still a draft. */
export function UgcCampaignForm({
  niches,
  today,
  trusted = false,
  initial,
  draftsRequired = false,
  draftsError,
  preset,
}: {
  niches: Niche[];
  today: string;
  /** An admin approved one of this business's campaigns, so it can skip review. */
  trusted?: boolean;
  /** The saved draft's approval-before-posting switch. */
  draftsRequired?: boolean;
  /** Why that switch wasn't saved, in words, after the rest of the draft was. */
  draftsError?: string;
  /** The draft being edited, with its id; omitted for a new campaign. */
  initial?: UgcCampaignInput & { id: string };
  /** A goal's starting choices; only for a new campaign. */
  preset?: UgcPreset;
}) {
  const [state, formAction, pending] = useActionState<UgcFormState, FormData>(
    saveUgcCampaignAction,
    { status: "idle" },
  );
  const errors = state.errors ?? {};
  // After a refused save: what was typed. Otherwise: the saved draft, or a
  // new campaign's starting values.
  const [saved] = useState(() => initialValues(initial, preset));
  const values = state.values ?? saved;
  const value = (name: string) => values[name] ?? "";

  // The fields other fields depend on, so they are kept in state.
  const [contentFormat, setContentFormat] = useState(value("content_format"));
  const [scriptMode, setScriptMode] = useState(value("script_mode"));
  const [where, setWhere] = useState(value("where"));
  const [chosenStates, setChosenStates] = useState(
    splitRepeated(values.states),
  );
  const [chosenNiches, setChosenNiches] = useState(
    splitRepeated(values.niches),
  );
  const [chosenLanguages, setChosenLanguages] = useState(
    splitRepeated(values.languages),
  );
  const [usagePlatforms, setUsagePlatforms] = useState(
    splitRepeated(values.usage_platforms),
  );
  const [price, setPrice] = useState(value("price"));
  const [places, setPlaces] = useState(value("places"));
  const [pieces, setPieces] = useState(value("deliverables_per_creator"));

  // Steps: the current one shows; the others stay in the form (so a save sends
  // every field), hidden.
  const stepRefs = useRef<(HTMLElement | null)[]>([]);
  const [step, setStep] = useState(0);
  const [furthest, setFurthest] = useState(initial ? STEPS.length - 1 : 0);

  function goTo(index: number) {
    setStep(index);
    setFurthest((f) => Math.max(f, index));
    // After React shows the step: move focus to its title, so keyboard and
    // screen-reader users land at the top of what changed.
    requestAnimationFrame(() =>
      stepRefs.current[index]?.querySelector("h2")?.focus(),
    );
  }

  /** Checks the current step's fields in the browser, then moves on. */
  function next() {
    const fields = stepRefs.current[step]?.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >("input, select, textarea");
    for (const field of fields ?? []) {
      if (!field.checkValidity()) {
        field.reportValidity();
        return;
      }
    }
    goTo(step + 1);
  }

  // After a refused save has opened its step, put focus on the first field to
  // fix (the save button the user pressed is now hidden).
  useEffect(() => {
    if (state.status !== "error") return;
    requestAnimationFrame(() => {
      const open = stepRefs.current.find((el) => el && !el.hidden);
      open?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    });
  }, [state]);

  // A refused save: open the first step with something to fix, when a new
  // result arrives (React's "adjust state on a prop change" pattern).
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    const steps = Object.keys(state.errors ?? {})
      .map((field) => FIELD_STEP[field])
      .filter((index) => index !== undefined);
    if (state.status === "error" && steps.length > 0) {
      setStep(Math.min(...steps));
    }
  }

  // The price per piece, shown beside the price once both numbers are good.
  const naira = Number(price.replace(/[₦,\s]/g, ""));
  const pieceCount = Number(pieces);
  const priceKnown = Number.isInteger(naira) && naira >= MIN_PRICE_NAIRA;
  const piecesKnown =
    Number.isInteger(pieceCount) &&
    pieceCount >= 1 &&
    pieceCount <= UGC_MAX_DELIVERABLES;
  const eachKobo =
    priceKnown && piecesKnown
      ? perDeliverableKobo(naira * KOBO_PER_NAIRA, pieceCount)
      : null;
  const placeCount = Number(places);
  const spend =
    priceKnown && Number.isInteger(placeCount) && placeCount >= 1
      ? maxSpend(naira * KOBO_PER_NAIRA, placeCount)
      : null;

  const showsVideoLength =
    contentFormat === "video" || contentFormat === "mixed";

  return (
    <form
      action={formAction}
      // Submit by hand: React resets a form after its action, and the inputs
      // this form controls would show their first values again while React
      // still holds the new ones. The next save would then send the stale ones.
      onSubmit={(event) => {
        event.preventDefault();
        // Enter in a field submits the form: before the last step it means
        // Continue, so nothing is saved without the last look.
        if (step < STEPS.length - 1) {
          next();
          return;
        }
        startTransition(() => formAction(new FormData(event.currentTarget)));
      }}
      noValidate
    >
      {initial && <input type="hidden" name="campaignId" value={initial.id} />}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 space-y-4">
          <StepProgress
            steps={STEPS}
            step={step}
            furthest={furthest}
            onGo={goTo}
          />
          {/* Outside the steps, so a refused save's message shows on
              whichever step opens to fix it. */}
          <FormMessage status={state.status} message={state.message} />

          <BuilderStep
            index={0}
            step={step}
            stepRef={(el) => {
              stepRefs.current[0] = el;
            }}
            icon={PencilLine}
            tone="lilac"
            title="The brief"
            lead="What you want made, so creators know what they are applying for."
          >
            <div className="space-y-5">
              <TextField
                label="Title"
                name="title"
                required
                minLength={5}
                maxLength={100}
                hint="What creators see first, e.g. “Unboxing videos for our zobo bottles”."
                defaultValue={value("title")}
                error={errors.title}
              />
              <TextField
                label="What is the content for?"
                name="product"
                required
                minLength={2}
                maxLength={UGC_PRODUCT_MAX}
                hint="The product or service, e.g. “Zobo Fresh 500ml bottles”."
                defaultValue={value("product")}
                error={errors.product}
              />
              <TextAreaField
                label="What should it achieve?"
                name="objective"
                required
                rows={3}
                maxLength={UGC_OBJECTIVE_MAX}
                hint={
                  preset?.objective.hint ??
                  "e.g. “Show how easy it is to open and drink, for our Instagram ads”."
                }
                placeholder={preset?.objective.example}
                defaultValue={value("objective")}
                error={errors.objective}
              />
              <TextAreaField
                label="Brief"
                name="brief"
                required
                minLength={20}
                rows={6}
                maxLength={BRIEF_MAX}
                hint={
                  preset?.brief.hint ??
                  "What you’re promoting, who it’s for, and what great content looks like."
                }
                placeholder={preset?.brief.example}
                defaultValue={value("brief")}
                error={errors.brief}
              />
              <ChoiceGroup
                legend="What do you want made?"
                name="content_format"
                variant="pills"
                required
                value={contentFormat}
                onValueChange={setContentFormat}
                options={UGC_CONTENT_FORMATS}
                error={errors.content_format}
              />
              {showsVideoLength && (
                <TextField
                  label="Longest video, in seconds"
                  name="max_video_seconds"
                  type="number"
                  inputMode="numeric"
                  min={UGC_MIN_VIDEO_SECONDS}
                  max={UGC_MAX_VIDEO_SECONDS}
                  className="max-w-xs"
                  hint="Optional. Leave it empty to let creators decide."
                  defaultValue={value("max_video_seconds")}
                  error={errors.max_video_seconds}
                />
              )}
              <ChoiceGroup
                legend="What style of content do you want?"
                name="content_style"
                variant="pills"
                defaultValue={value("content_style")}
                options={CONTENT_STYLES}
                required
                error={errors.content_style}
              />
              <PillChecks
                legend="Where will it run?"
                hint={`Optional. Up to ${UGC_MAX_USAGE_PLATFORMS}.`}
                name="usage_platforms"
                options={UGC_USAGE_PLATFORMS}
                selected={usagePlatforms}
                onChange={setUsagePlatforms}
                max={UGC_MAX_USAGE_PLATFORMS}
                error={errors.usage_platforms}
              />
              <PointsField
                label="Talking points"
                hint="Things creators should say or show."
                name="talking_points"
                initial={splitRepeated(values.talking_points)}
                error={errors.talking_points}
              />
              <PointsField
                label="Do"
                hint="Things creators should do."
                name="dos"
                initial={splitRepeated(values.dos)}
                error={errors.dos}
              />
              <PointsField
                label="Don’t"
                hint="Things creators should avoid."
                name="donts"
                initial={splitRepeated(values.donts)}
                error={errors.donts}
              />
              <ChoiceGroup
                legend="Do creators follow a script?"
                name="script_mode"
                variant="cards"
                required
                value={scriptMode}
                onValueChange={setScriptMode}
                options={UGC_SCRIPT_MODES}
                error={errors.script_mode}
              />
              {scriptMode === "provided" && (
                <TextAreaField
                  label="Script"
                  name="script"
                  rows={6}
                  maxLength={UGC_SCRIPT_MAX}
                  hint="No phone numbers or emails: creators talk to you on Pitchype."
                  defaultValue={value("script")}
                  error={errors.script}
                />
              )}
              <TextAreaField
                label="Notes for creators"
                optional
                name="guidelines"
                rows={3}
                maxLength={GUIDELINES_MAX}
                hint="Tone, mentions and hashtags. No phone numbers or emails: creators talk to you on Pitchype."
                defaultValue={value("guidelines")}
                error={errors.guidelines}
              />
            </div>
          </BuilderStep>

          <BuilderStep
            index={1}
            step={step}
            stepRef={(el) => {
              stepRefs.current[1] = el;
            }}
            icon={Users}
            tone="mint"
            title="Who can apply"
            lead="Anyone can apply with samples of their work. There are no follower minimums."
          >
            <div className="space-y-6">
              <fieldset
                aria-describedby={errors.states ? "states-error" : undefined}
              >
                <legend className="font-semibold text-ink">
                  Where creators live
                </legend>
                <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
                  {[
                    ["anywhere", "Anywhere we operate"],
                    ["states", "Only in some states"],
                  ].map(([option, label]) => (
                    <label
                      key={option}
                      className="flex min-h-11 cursor-pointer items-center gap-2.5 text-ink"
                    >
                      <input
                        type="radio"
                        name="where"
                        value={option}
                        checked={where === option}
                        onChange={() => setWhere(option)}
                        className="size-5 accent-ink"
                      />
                      {label}
                    </label>
                  ))}
                </div>
                {where === "states" && (
                  <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 rounded-card bg-canvas ring-1 ring-hairline p-4 sm:grid-cols-3">
                    {NIGERIAN_STATES.map((s) => (
                      <label
                        key={s}
                        className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm text-ink"
                      >
                        <input
                          type="checkbox"
                          name="states"
                          value={s}
                          checked={chosenStates.includes(s)}
                          onChange={(e) =>
                            setChosenStates((current) =>
                              e.target.checked
                                ? [...current, s]
                                : current.filter((x) => x !== s),
                            )
                          }
                          className="size-4 accent-ink"
                        />
                        {stateLabel(s)}
                      </label>
                    ))}
                  </div>
                )}
                <FieldMessages id="states" error={errors.states} />
              </fieldset>

              <PillChecks
                legend="Niches"
                optional
                hint={`Up to ${MAX_CAMPAIGN_NICHES}. Creators in any of them can apply. Choose none for any niche.`}
                name="niches"
                options={niches.map((n) => ({ value: n.slug, label: n.name }))}
                selected={chosenNiches}
                onChange={setChosenNiches}
                max={MAX_CAMPAIGN_NICHES}
                error={errors.niches}
              />

              <PillChecks
                legend="Languages"
                optional
                hint={`Up to ${UGC_MAX_LANGUAGES}. The languages the content can be in.`}
                name="languages"
                options={UGC_LANGUAGES}
                selected={chosenLanguages}
                onChange={setChosenLanguages}
                max={UGC_MAX_LANGUAGES}
                error={errors.languages}
              />

              <TextAreaField
                label="Equipment"
                optional
                name="equipment_note"
                rows={2}
                maxLength={UGC_EQUIPMENT_MAX}
                hint="Anything creators need to have, e.g. “A phone that films in 1080p”."
                defaultValue={value("equipment_note")}
                error={errors.equipment_note}
              />

              <ChoiceGroup
                legend="Ask applicants for sample links"
                name="samples_required"
                variant="pills"
                defaultValue={value("samples_required")}
                options={YES_NO}
              />
            </div>
          </BuilderStep>

          <BuilderStep
            index={2}
            step={step}
            stepRef={(el) => {
              stepRefs.current[2] = el;
            }}
            icon={Wallet}
            tone="sun"
            title="The work and the pay"
            lead="Nothing is charged now. You pay for each creator when you accept them."
          >
            <div className="space-y-5">
              <div className="grid gap-5 sm:grid-cols-3">
                <TextField
                  label="Pieces per creator"
                  name="deliverables_per_creator"
                  required
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={UGC_MAX_DELIVERABLES}
                  value={pieces}
                  onChange={(e) => setPieces(e.target.value)}
                  error={errors.deliverables_per_creator}
                />
                <div>
                  <TextField
                    label="Price per creator (₦)"
                    name="price"
                    required
                    inputMode="numeric"
                    placeholder="50,000"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    error={errors.price}
                  />
                  {eachKobo !== null && (
                    <p role="status" className="mt-1.5 text-sm text-ink">
                      About {formatNaira(eachKobo)} each
                    </p>
                  )}
                </div>
                <TextField
                  label="How many creators"
                  name="places"
                  required
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_PLACES}
                  value={places}
                  onChange={(e) => setPlaces(e.target.value)}
                  error={errors.places}
                />
              </div>
              <p className="text-sm text-muted">
                At least {formatNaira(MIN_PRICE_NAIRA * KOBO_PER_NAIRA)}.
                Creators can suggest a different price when they apply. Locked
                once you submit the campaign.
              </p>
              <SpendSummary price={price} places={places} cpc={null} />
              <div className="grid gap-5 sm:grid-cols-2">
                <TextField
                  label="Applications close"
                  name="applicationsCloseOn"
                  type="date"
                  min={today}
                  required
                  defaultValue={value("applicationsCloseOn")}
                  error={errors.applicationsCloseOn}
                />
                <TextField
                  label="Content due by"
                  name="deliverBy"
                  type="date"
                  min={today}
                  required
                  hint="The day every creator’s content has to be delivered."
                  defaultValue={value("deliverBy")}
                  error={errors.deliverBy}
                />
              </div>
            </div>
          </BuilderStep>

          <BuilderStep
            index={3}
            step={step}
            stepRef={(el) => {
              stepRefs.current[3] = el;
            }}
            icon={ShieldCheck}
            tone="peach"
            title="Usage rights"
            lead="What you will use the content for. Creators see this before they apply."
          >
            <RightsFields
              initial={{
                rights_organic_social: value("rights_organic_social") === "on",
                rights_paid_ads: value("rights_paid_ads") === "on",
                rights_website: value("rights_website") === "on",
                rights_product_pages: value("rights_product_pages") === "on",
                rights_email: value("rights_email") === "on",
                rights_repost_by_others:
                  value("rights_repost_by_others") === "on",
                rights_months:
                  value("rights_months") === "none"
                    ? null
                    : Number(value("rights_months")),
                rights_territory:
                  value("rights_territory") === "africa" ||
                  value("rights_territory") === "worldwide"
                    ? (value("rights_territory") as "africa" | "worldwide")
                    : "nigeria",
                rights_portfolio: value("rights_portfolio") !== "no",
                post_on: splitRepeated(values.postOn).filter(isPostPlatform),
              }}
              errors={errors}
            />
            <div className="mt-6">
              <DraftsField
                defaultChecked={draftsRequired}
                error={draftsError}
              />
            </div>
            <p className="mt-6 flex items-start gap-2 rounded-card bg-surface-soft p-4 text-sm text-ink">
              <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              The usage rights and the brief can’t change once you submit the
              campaign, so every creator agrees to the same thing.
            </p>
            <p className="mt-4 flex items-start gap-2 rounded-card bg-surface-soft p-4 text-sm text-ink">
              {trusted ? (
                <Rocket className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldCheck
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
              )}
              {trusted
                ? "Save the draft, check it, then publish. Saving keeps it as a draft; nothing is published yet."
                : "We check a business’s first campaign, usually within a working day. Saving keeps it as a draft; nothing is sent yet."}
            </p>
            <div className="mt-6">
              <Button type="submit" size="lg" disabled={pending}>
                {pending ? "Saving…" : "Save draft"}
              </Button>
            </div>
          </BuilderStep>

          <div className="flex items-center justify-between gap-3">
            {step > 0 ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => goTo(step - 1)}
              >
                <ArrowLeft aria-hidden="true" />
                Back
              </Button>
            ) : (
              <span />
            )}
            {step < STEPS.length - 1 && (
              <Button type="button" onClick={next}>
                Continue
                <ArrowRight aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>

        <aside
          aria-label="Your campaign so far"
          className="lg:sticky lg:top-20"
        >
          <div className="rounded-panel panel p-5">
            <p className="font-semibold text-ink">Your campaign so far</p>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-muted">Per creator</dt>
                <dd className="text-ink tabular-nums">
                  {priceKnown ? formatNaira(naira * KOBO_PER_NAIRA) : "Not set"}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted">Pieces each</dt>
                <dd className="text-ink tabular-nums">
                  {piecesKnown ? pieceCount : "Not set"}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted">About each piece</dt>
                <dd className="text-ink tabular-nums">
                  {eachKobo !== null ? formatNaira(eachKobo) : "Not set"}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted">Creators</dt>
                <dd className="text-ink tabular-nums">
                  {Number.isInteger(placeCount) && placeCount >= 1
                    ? placeCount
                    : "Not set"}
                </dd>
              </div>
            </dl>
            <div className="mt-4 border-t border-hairline pt-4">
              <p className="text-sm text-muted">Most you could spend</p>
              <p
                className="mt-1 font-display text-[1.75rem] leading-none font-semibold tracking-[-0.03em] text-ink tabular-nums"
                aria-live="polite"
              >
                {spend ? formatNaira(spend.totalKobo) : "–"}
              </p>
              <p className="mt-2 text-xs text-muted">
                Includes our fee (5%, at least ₦500 per creator). Nothing is
                charged until you accept a creator.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </form>
  );
}

/** A short list of checkboxes shown as pills; at most `max` can be chosen. */
function PillChecks({
  legend,
  optional,
  hint,
  name,
  options,
  selected,
  onChange,
  max,
  error,
}: {
  legend: string;
  optional?: boolean;
  hint: string;
  name: string;
  options: readonly { value: string; label: string }[];
  selected: string[];
  onChange: (selected: string[]) => void;
  max: number;
  error?: string;
}) {
  return (
    <fieldset aria-describedby={error ? `${name}-error` : `${name}-hint`}>
      <legend className="font-semibold text-ink">
        {legend}
        {optional && (
          <span className="font-normal text-muted"> (optional)</span>
        )}
      </legend>
      <p id={`${name}-hint`} className="mt-1 text-sm text-muted">
        {hint}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {options.map((option) => {
          const checked = selected.includes(option.value);
          const full = !checked && selected.length >= max;
          return (
            <label
              key={option.value}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center rounded-full border border-field bg-white px-4 text-sm font-medium text-ink",
                "has-checked:border-ink has-checked:bg-ink has-checked:text-white",
                "has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-ink",
                full
                  ? "cursor-not-allowed opacity-50"
                  : "not-has-checked:hover:bg-surface-card",
              )}
            >
              <input
                type="checkbox"
                name={name}
                value={option.value}
                checked={checked}
                disabled={full}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...selected, option.value]
                      : selected.filter((v) => v !== option.value),
                  )
                }
                className="sr-only"
              />
              {option.label}
            </label>
          );
        })}
      </div>
      <FieldMessages id={name} error={error} />
    </fieldset>
  );
}

/**
 * A short list of one-line points, added and removed row by row. Every row is
 * sent under the same name; a row left empty is ignored.
 */
function PointsField({
  label,
  hint,
  name,
  initial,
  error,
}: {
  label: string;
  hint: string;
  name: string;
  initial: string[];
  error?: string;
}) {
  const [rows, setRows] = useState(() =>
    (initial.length > 0 ? initial : [""]).map((text, key) => ({ key, text })),
  );
  const [nextKey, setNextKey] = useState(rows.length);

  return (
    <fieldset aria-describedby={error ? `${name}-error` : `${name}-hint`}>
      <legend className="font-semibold text-ink">
        {label} <span className="font-normal text-muted">(optional)</span>
      </legend>
      <p id={`${name}-hint`} className="mt-1 text-sm text-muted">
        {hint} Up to {UGC_POINTS_MAX_ITEMS}.
      </p>
      <ul className="mt-3 space-y-2">
        {rows.map((row, index) => (
          <li key={row.key} className="flex items-center gap-2">
            <input
              name={name}
              aria-label={`${label}, line ${index + 1}`}
              maxLength={UGC_POINT_MAX_CHARS}
              value={row.text}
              aria-invalid={error ? true : undefined}
              onChange={(e) =>
                setRows((current) =>
                  current.map((r) =>
                    r.key === row.key ? { ...r, text: e.target.value } : r,
                  ),
                )
              }
              className={cn(controlClasses({ error }), "min-w-0 flex-1")}
            />
            <Button
              type="button"
              variant="ghost"
              disabled={rows.length === 1 && row.text === ""}
              onClick={() =>
                setRows((current) =>
                  current.length === 1
                    ? [{ ...current[0], text: "" }]
                    : current.filter((r) => r.key !== row.key),
                )
              }
              className="shrink-0 text-danger"
            >
              <Trash2 aria-hidden="true" />
              <span className="sr-only">
                Remove {label.toLowerCase()}, line {index + 1}
              </span>
            </Button>
          </li>
        ))}
      </ul>
      <FieldMessages id={name} error={error} />
      {rows.length < UGC_POINTS_MAX_ITEMS && (
        <Button
          type="button"
          variant="secondary"
          className="mt-3"
          onClick={() => {
            setRows((current) => [...current, { key: nextKey, text: "" }]);
            setNextKey((k) => k + 1);
          }}
        >
          <Plus aria-hidden="true" />
          Add a line
        </Button>
      )}
    </fieldset>
  );
}
