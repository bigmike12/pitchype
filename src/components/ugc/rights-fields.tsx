"use client";

import { FileText } from "lucide-react";
import { useState } from "react";

import { Callout } from "@/components/ui/callout";
import { ChoiceGroup } from "@/components/ui/choice-group";
import { FieldMessages, SelectField } from "@/components/ui/field";
import {
  POST_PLATFORMS,
  POST_PLATFORM_LABELS,
  UGC_RIGHTS,
  UGC_RIGHTS_MONTHS,
  UGC_TERRITORIES,
  type RightsTerms,
  type UgcTerms,
} from "@/lib/ugc";

import { RightsSummary } from "./rights-summary";

/** What the business can tick, with portfolio use, which isn't part of the licence list. */
export type RightsValues = RightsTerms &
  Pick<UgcTerms, "rights_portfolio" | "post_on">;

const MONTH_OPTIONS = [
  ...UGC_RIGHTS_MONTHS.map((months) => ({
    value: String(months),
    label: `${months} months`,
  })),
  { value: "none", label: "No end date" },
];

const TERRITORY_OPTIONS = UGC_TERRITORIES.map((t) => ({
  value: t.value,
  label: t.label,
}));

const YES_NO = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

const CHECK_CARD =
  "flex cursor-pointer items-start gap-3 rounded-card bg-canvas ring-1 ring-hairline p-4";

/**
 * The usage rights of a UGC campaign: the uses, how long, where, and whether
 * creators may show the work in their own portfolio. The fields are named like
 * the database columns (rights_*, with "on" for a tick and "yes"/"no" for the
 * portfolio), which is what parseUgcForm reads. A preview of what is asked for
 * updates as the choices change.
 */
export function RightsFields({
  initial,
  errors,
  showPostOn = true,
}: {
  initial: RightsValues;
  errors: Partial<
    Record<"rights" | "rights_months" | "rights_territory", string>
  >;
  /**
   * Whether the "Should creators also post it?" choice is offered. A rehire
   * offer carries the source campaign's choice (as hidden fields) without
   * letting it be edited, so it hides the choice; the summary below still says
   * what is carried.
   */
  showPostOn?: boolean;
}) {
  const [terms, setTerms] = useState(initial);

  function set<K extends keyof RightsValues>(key: K, value: RightsValues[K]) {
    setTerms((current) => ({ ...current, [key]: value }));
  }

  return (
    <div className="space-y-6">
      <Callout tone="info" icon={FileText} title="What you get">
        You get a licence for what is ticked once payment is released; the
        creator keeps the copyright.
      </Callout>

      <fieldset aria-describedby={errors.rights ? "rights-error" : undefined}>
        <legend className="font-semibold text-ink">
          How will you use the content?
        </legend>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {UGC_RIGHTS.map((right) => {
            const name = `rights_${right.key}` as const;
            return (
              <label key={right.key} className={CHECK_CARD}>
                <input
                  type="checkbox"
                  name={name}
                  checked={terms[name]}
                  onChange={(e) => set(name, e.target.checked)}
                  className="mt-0.5 size-5 shrink-0 accent-ink"
                />
                <span className="font-medium text-ink">{right.label}</span>
              </label>
            );
          })}
          <label className={CHECK_CARD}>
            <input
              type="checkbox"
              name="rights_repost_by_others"
              checked={terms.rights_repost_by_others}
              onChange={(e) => set("rights_repost_by_others", e.target.checked)}
              className="mt-0.5 size-5 shrink-0 accent-ink"
            />
            <span>
              <span className="block font-medium text-ink">
                Reposting by other creators
              </span>
              <span className="mt-0.5 block text-sm text-muted">
                Other creators may post this content on their own accounts.
              </span>
            </span>
          </label>
        </div>
        <FieldMessages id="rights" error={errors.rights} />
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          label="For how long?"
          name="rights_months"
          placeholder="Choose"
          options={MONTH_OPTIONS}
          value={
            terms.rights_months === null ? "none" : String(terms.rights_months)
          }
          onValueChange={(value) =>
            set("rights_months", value === "none" ? null : Number(value))
          }
          error={errors.rights_months}
        />
        <SelectField
          label="Where?"
          name="rights_territory"
          placeholder="Choose"
          options={TERRITORY_OPTIONS}
          value={terms.rights_territory}
          onValueChange={(value) =>
            set("rights_territory", value as RightsValues["rights_territory"])
          }
          error={errors.rights_territory}
        />
      </div>

      {showPostOn && (
        <fieldset>
          <legend className="font-semibold text-ink">
            Should creators also post it?
          </legend>
          <p className="mt-1 text-sm text-muted">
            Optional. Tick where each creator must also post the content on
            their own account. Leave it empty if you only want it delivered to
            you.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {POST_PLATFORMS.map((platform) => (
              <label key={platform} className={CHECK_CARD}>
                <input
                  type="checkbox"
                  name="postOn"
                  value={platform}
                  checked={terms.post_on.includes(platform)}
                  onChange={(e) =>
                    set(
                      "post_on",
                      POST_PLATFORMS.filter((p) =>
                        p === platform
                          ? e.target.checked
                          : terms.post_on.includes(p),
                      ),
                    )
                  }
                  className="mt-0.5 size-5 shrink-0 accent-ink"
                />
                <span className="font-medium text-ink">
                  {POST_PLATFORM_LABELS[platform]}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <ChoiceGroup
        legend="Creators may show this work in their own portfolio"
        name="rights_portfolio"
        options={YES_NO}
        value={terms.rights_portfolio ? "yes" : "no"}
        onValueChange={(value) => set("rights_portfolio", value === "yes")}
      />

      <div>
        <h3 className="font-semibold text-ink">What creators will see</h3>
        <p className="mt-1 text-sm text-muted">
          Creators read this before they apply, and agree to it when they do.
        </p>
        <RightsSummary terms={terms} className="mt-3" />
      </div>
    </div>
  );
}
