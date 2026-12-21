import type { ReactNode } from "react";

import { SectionCard } from "@/components/ui/section-card";
import { contentStyleLabel, formatDay } from "@/lib/campaign";
import { DRAFT_CREATOR_TERM } from "@/lib/drafts";
import { formatNaira } from "@/lib/money";
import { stateLabel } from "@/lib/profile";
import {
  UGC_CONTENT_FORMATS,
  UGC_LANGUAGES,
  UGC_LICENCE_WORDS,
  UGC_SCRIPT_MODES,
  UGC_USAGE_PLATFORMS,
  perDeliverableKobo,
  type UgcShared,
  type UgcTerms,
} from "@/lib/ugc";

import { RightsSummary } from "./rights-summary";

const labelOf = (
  options: readonly { value: string; label: string }[],
  value: string,
) => options.find((option) => option.value === value)?.label ?? value;

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      <div className="mt-2">{children}</div>
    </div>
  );
}

/** Label and value rows. A row with no value is left out. */
function Facts({ rows }: { rows: [string, ReactNode | null | undefined][] }) {
  return (
    <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[11rem_minmax(0,1fr)]">
      {rows.map(([label, value]) =>
        value === null || value === undefined || value === "" ? null : (
          <div key={label} className="contents">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="min-w-0 break-words text-ink">{value}</dd>
          </div>
        ),
      )}
    </dl>
  );
}

function Points({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-ink">
      {items.map((item, i) => (
        <li key={i} className="break-words">
          {item}
        </li>
      ))}
    </ul>
  );
}

export type UgcTermsViewer = "business" | "creator" | "admin";

const WORDS: Record<
  UgcTermsViewer,
  { title: string; licence: string; portfolio: [string, string] }
> = {
  business: {
    title: "What you asked for",
    licence: UGC_LICENCE_WORDS.business,
    portfolio: [
      "Creators may show the finished work in their own portfolio.",
      "Creators may not show the finished work in their own portfolio.",
    ],
  },
  creator: {
    title: "What the business asks for",
    licence: UGC_LICENCE_WORDS.creator,
    portfolio: [
      "You may show the finished work in your own portfolio.",
      "You may not show the finished work in your own portfolio.",
    ],
  },
  admin: {
    title: "What the business asked for",
    licence: UGC_LICENCE_WORDS.admin,
    portfolio: [
      "Creators may show the finished work in their own portfolio.",
      "Creators may not show the finished work in their own portfolio.",
    ],
  },
};

/**
 * A UGC campaign's brief, what each creator makes, who it is for, the pay and
 * dates, and the usage rights asked for. `viewer` decides the few lines that
 * speak to someone ("you"); the business's own wording is the default.
 * `nicheNames` are the names for `shared.niches`. `forOffer` is for a rehire
 * offer to one creator: it leaves out the lines about finding creators (places,
 * the application deadline, where, niches, sample links) and calls the budget
 * the price. `draftsRequired` adds a creator's line "You send a draft for
 * approval before you post" (creator viewer only).
 */
export function UgcTermsCard({
  shared,
  terms,
  nicheNames,
  id = "ugc-terms-title",
  viewer = "business",
  forOffer = false,
  draftsRequired = false,
}: {
  shared: Pick<
    UgcShared,
    | "price_kobo"
    | "places"
    | "applications_close_on"
    | "deliver_by"
    | "states"
    | "content_style"
  >;
  terms: UgcTerms;
  nicheNames: string[];
  id?: string;
  viewer?: UgcTermsViewer;
  forOffer?: boolean;
  /** Said to a creator before they apply: they send a draft for approval before they post. */
  draftsRequired?: boolean;
}) {
  const words = WORDS[viewer];
  const hasVideo =
    terms.content_format === "video" || terms.content_format === "mixed";
  const script =
    terms.script_mode === "provided" && terms.script
      ? terms.script
      : labelOf(UGC_SCRIPT_MODES, terms.script_mode);
  const each = perDeliverableKobo(
    shared.price_kobo,
    terms.deliverables_per_creator,
  );

  return (
    <SectionCard id={id} title={words.title} padded>
      <div className="space-y-6">
        <Group title="The content">
          <Facts
            rows={[
              ["Product", terms.product],
              ["Goal", terms.objective],
              [
                "Content",
                labelOf(UGC_CONTENT_FORMATS, terms.content_format) +
                  (hasVideo && terms.max_video_seconds
                    ? `, up to ${terms.max_video_seconds} seconds`
                    : ""),
              ],
              [
                "Style",
                shared.content_style
                  ? contentStyleLabel(shared.content_style)
                  : null,
              ],
              ["Pieces per creator", String(terms.deliverables_per_creator)],
              [
                "Before you post",
                viewer === "creator" && draftsRequired
                  ? DRAFT_CREATOR_TERM
                  : null,
              ],
              [
                "Will run on",
                terms.usage_platforms.length > 0
                  ? terms.usage_platforms
                      .map((p) => labelOf(UGC_USAGE_PLATFORMS, p))
                      .join(", ")
                  : null,
              ],
              [
                "Script",
                <span key="script" className="whitespace-pre-line">
                  {script}
                </span>,
              ],
            ]}
          />
        </Group>

        {terms.talking_points.length > 0 && (
          <Group title="Talking points">
            <Points items={terms.talking_points} />
          </Group>
        )}
        {terms.dos.length > 0 && (
          <Group title="Do">
            <Points items={terms.dos} />
          </Group>
        )}
        {terms.donts.length > 0 && (
          <Group title="Don’t">
            <Points items={terms.donts} />
          </Group>
        )}

        {(!forOffer || terms.languages.length > 0 || terms.equipment_note) && (
          <Group
            title={
              forOffer ? "Language and equipment" : "Who the creators should be"
            }
          >
            <Facts
              rows={[
                forOffer
                  ? ["Where", null]
                  : [
                      "Where",
                      shared.states.length > 0
                        ? shared.states.map(stateLabel).join(", ")
                        : "Anywhere in Nigeria",
                    ],
                [
                  "Languages",
                  terms.languages.length > 0
                    ? terms.languages
                        .map((l) => labelOf(UGC_LANGUAGES, l))
                        .join(", ")
                    : forOffer
                      ? null
                      : "Any",
                ],
                forOffer
                  ? ["Niches", null]
                  : [
                      "Niches",
                      nicheNames.length > 0
                        ? nicheNames.join(", ")
                        : "Any niche",
                    ],
                ["Equipment", terms.equipment_note],
                forOffer
                  ? ["Sample links", null]
                  : [
                      "Sample links",
                      terms.samples_required
                        ? "Applicants add links to past work"
                        : "Not asked for",
                    ],
              ]}
            />
          </Group>
        )}

        <Group title="Pay and dates">
          <Facts
            rows={[
              [
                forOffer ? "Price" : "Budget per creator",
                <>
                  {formatNaira(shared.price_kobo)}
                  {terms.deliverables_per_creator > 1 && (
                    <span className="block text-sm text-muted">
                      About {formatNaira(each)} each
                    </span>
                  )}
                </>,
              ],
              forOffer
                ? ["Creators wanted", null]
                : ["Creators wanted", String(shared.places)],
              forOffer
                ? ["Applications close", null]
                : [
                    "Applications close",
                    `${formatDay(shared.applications_close_on)} (Lagos time)`,
                  ],
              ["Content due by", formatDay(shared.deliver_by)],
            ]}
          />
        </Group>

        <Group title="Usage rights">
          <RightsSummary terms={terms} />
          <p className="mt-3 max-w-[65ch] text-sm text-muted">
            {words.licence}
          </p>
          <p className="mt-1 text-sm text-muted">
            {words.portfolio[terms.rights_portfolio ? 0 : 1]}
          </p>
        </Group>
      </div>
    </SectionCard>
  );
}
