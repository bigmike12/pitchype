"use client";

// The hub editor (design §8): the form on the left, a phone-sized live
// preview on the right that renders the same component as the public page
// from the form's unsaved values. On smaller screens, "Edit" and "Preview"
// tabs. One Save sends everything; the server checks it all again.

import { ArrowDown, ArrowUp, Plus, Star, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";

import { HubPage } from "@/components/hub/hub-page";
import type { HubPageData, HubSocial } from "@/components/hub/types";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { SectionCard } from "@/components/ui/section-card";
import { PLATFORM_RULES } from "@/lib/creator-profile";
import type { MyHub } from "@/lib/db/hub";
import {
  HUB_ACCENT_LABELS,
  HUB_ACCENTS,
  HUB_SECTION_LABELS,
  HUB_SECTIONS,
  HUB_SOCIAL_LABELS,
  HUB_SOCIAL_PLATFORMS,
  HUB_THEME_NAMES,
  HUB_THEMES,
  type HubAccent,
  type HubSection,
  type HubSocialPlatform,
  type HubThemeName,
} from "@/lib/hub";
import { cn } from "@/lib/utils";

import { saveHubAction, type HubSaveResult } from "./actions";

type EditableLink = {
  /** A saved link's id; new links get a temporary key. */
  id?: string;
  key: string;
  title: string;
  url: string;
  featured: boolean;
};

type SectionRow = { section: HubSection; on: boolean };

// Sections whose place on the page is fixed (design 2026-12-03 §5): they're
// only switched on or off here, and saved in the list as before.
const FIXED_SECTION_LABELS: Partial<Record<HubSection, string>> = {
  socials: "Social icons (under your bio)",
  hype: "Hype button (bottom-right of your page)",
};

/** The index of the next movable row from `index` in direction `step`. */
function nextMovable(rows: SectionRow[], index: number, step: 1 | -1) {
  for (let i = index + step; i >= 0 && i < rows.length; i += step) {
    if (!(rows[i].section in FIXED_SECTION_LABELS)) return i;
  }
  return -1;
}

function initialSections(saved: HubSection[]): SectionRow[] {
  const rest = HUB_SECTIONS.filter((s) => !saved.includes(s));
  return [
    ...saved.map((section) => ({ section, on: true })),
    ...rest.map((section) => ({ section, on: false })),
  ];
}

function toggle(rows: SectionRow[], index: number, on: boolean): SectionRow[] {
  return rows.map((r, i) => (i === index ? { ...r, on } : r));
}

function SectionSwitch({
  row,
  label,
  onChange,
}: {
  row: SectionRow;
  label: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex flex-1 items-center gap-3">
      <input
        type="checkbox"
        checked={row.on}
        onChange={(event) => onChange(event.target.checked)}
        className="size-5 accent-brand-violet"
      />
      <span className="font-medium text-ink">{label}</span>
    </label>
  );
}

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

let newKey = 0;

export function HubEditor({ hub }: { hub: MyHub }) {
  const [published, setPublished] = useState(hub.published);
  const [theme, setTheme] = useState<HubThemeName>(hub.theme);
  const [accent, setAccent] = useState<HubAccent>(hub.accent);
  const [sections, setSections] = useState<SectionRow[]>(() =>
    initialSections(hub.sections),
  );
  const [links, setLinks] = useState<EditableLink[]>(() =>
    hub.links.map((link) => ({ ...link, key: link.id })),
  );
  const [platformsOnHub, setPlatformsOnHub] = useState<Record<string, boolean>>(
    () =>
      Object.fromEntries(hub.platforms.map((p) => [p.platform, p.showOnHub])),
  );
  const [socialLinks, setSocialLinks] = useState<Record<string, string>>(() =>
    Object.fromEntries(hub.socialLinks.map((s) => [s.platform, s.url])),
  );
  const [result, setResult] = useState<HubSaveResult | null>(null);
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [pending, startTransition] = useTransition();

  const enabledSections = sections
    .filter((row) => row.on)
    .map((row) => row.section);

  const socials: HubSocial[] = [
    ...hub.platforms
      .filter((p) => platformsOnHub[p.platform])
      .map((p) => ({ platform: p.platform, handle: p.handle })),
    ...HUB_SOCIAL_PLATFORMS.filter((p) =>
      (socialLinks[p] ?? "").startsWith("https://"),
    ).map((p) => ({ platform: p, url: socialLinks[p] })),
  ];

  const preview: HubPageData = {
    handle: hub.handle ?? "yourhandle",
    displayName: hub.displayName,
    bio: hub.bio,
    photoUrl: hub.photoUrl,
    coverUrl: hub.coverUrl,
    theme,
    accent,
    sections: enabledSections,
    socials,
    links: links
      .filter((link) => link.title.trim() !== "")
      .map((link) => ({
        id: link.key,
        title: link.title.trim(),
        url: link.url,
        featured: link.featured,
        // The saved picture, while the address is still the one it was for.
        thumbnailUrl:
          hub.links.find(
            (saved) => saved.id === link.id && saved.url === link.url,
          )?.thumbnailUrl ?? null,
      })),
    rateCard: hub.rateCard,
    hypeEnabled: enabledSections.includes("hype"),
    marketplacePublished: hub.marketplacePublished,
    allowIndexing: hub.allowIndexing,
    updatedAt: hub.updatedAt,
    supporters: [],
  };

  function save() {
    setResult(null);
    startTransition(async () => {
      setResult(
        await saveHubAction({
          published,
          theme,
          accent,
          sections: enabledSections,
          links: links.map(({ id, title, url, featured }) => ({
            ...(id ? { id } : {}),
            title,
            url,
            featured,
          })),
          platformsOnHub,
          socialLinks,
        }),
      );
    });
  }

  const updateLink = (index: number, change: Partial<EditableLink>) =>
    setLinks((current) =>
      current.map((link, i) => (i === index ? { ...link, ...change } : link)),
    );

  const linkErrors = result && !result.ok ? (result.linkErrors ?? {}) : {};
  const socialErrors = result && !result.ok ? (result.socialErrors ?? {}) : {};

  return (
    <div>
      <div
        role="group"
        aria-label="Edit or preview"
        className="mb-4 inline-flex rounded-control border border-hairline-strong p-1 lg:hidden"
      >
        {(["edit", "preview"] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={view === option}
            onClick={() => setView(option)}
            className={cn(
              "h-10 rounded-[0.5rem] px-4 text-sm font-semibold",
              view === option ? "bg-ink text-white" : "text-body",
            )}
          >
            {option === "edit" ? "Edit" : "Preview"}
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className={cn("space-y-5", view === "preview" && "max-lg:hidden")}>
          <SectionCard title="Your page" id="hub-publish" padded>
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={published}
                onChange={(event) => setPublished(event.target.checked)}
                disabled={!hub.handle}
                className="mt-1 size-5 accent-brand-violet"
              />
              <span>
                <span className="font-semibold text-ink">Published</span>
                <span className="block text-sm text-muted">
                  {hub.handle
                    ? "Anyone with the link can see your page."
                    : "Choose your handle first."}
                </span>
              </span>
            </label>
            <p className="mt-4 text-sm text-muted">
              Your photo, cover, name and bio come from your profile.{" "}
              <a href="/profile" className="link">
                Edit your profile
              </a>
            </p>
          </SectionCard>

          <SectionCard title="Look" id="hub-look" padded>
            <fieldset>
              <legend className="font-semibold text-ink">Theme</legend>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {HUB_THEME_NAMES.map((name) => (
                  <label
                    key={name}
                    className={cn(
                      "flex cursor-pointer flex-col gap-2 rounded-card border p-2 text-sm font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-violet",
                      theme === name ? "border-ink" : "border-hairline-strong",
                    )}
                  >
                    <input
                      type="radio"
                      name="hub-theme"
                      value={name}
                      checked={theme === name}
                      onChange={() => setTheme(name)}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={cn(
                        `hub-theme-${name}`,
                        "h-14 rounded-[0.5rem] border border-hairline",
                      )}
                    />
                    {HUB_THEMES[name].label}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="mt-5">
              <legend className="font-semibold text-ink">Button colour</legend>
              <div className="mt-3 flex flex-wrap gap-2">
                {HUB_ACCENTS.map((name) => (
                  <label
                    key={name}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-full border py-1.5 pr-3 pl-1.5 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-violet",
                      accent === name ? "border-ink" : "border-hairline-strong",
                    )}
                  >
                    <input
                      type="radio"
                      name="hub-accent"
                      value={name}
                      checked={accent === name}
                      onChange={() => setAccent(name)}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className="size-6 rounded-full"
                      style={{
                        background: HUB_THEMES[theme].accents[name].accent,
                      }}
                    />
                    {HUB_ACCENT_LABELS[name]}
                  </label>
                ))}
              </div>
            </fieldset>
          </SectionCard>

          <SectionCard title="Sections" id="hub-sections" padded>
            <p className="text-sm text-muted">
              Turn sections on or off and set the order of the ones down your
              page. Hype shows as a button fans can tap anywhere on your page;
              “Rate card” (the prices you set on your public profile) and “Work
              with me” show while your marketplace profile is published.
            </p>
            <ul className="mt-3 divide-y divide-hairline">
              {sections.map((row, index) =>
                row.section in FIXED_SECTION_LABELS ? (
                  <li key={row.section} className="py-2">
                    <SectionSwitch
                      row={row}
                      label={FIXED_SECTION_LABELS[row.section]!}
                      onChange={(on) =>
                        setSections((c) => toggle(c, index, on))
                      }
                    />
                  </li>
                ) : null,
              )}
            </ul>
            <ol className="mt-1 divide-y divide-hairline border-t border-hairline">
              {sections.map((row, index) => {
                if (row.section in FIXED_SECTION_LABELS) return null;
                const up = nextMovable(sections, index, -1);
                const down = nextMovable(sections, index, 1);
                return (
                  <li
                    key={row.section}
                    className="flex items-center gap-3 py-2"
                  >
                    <SectionSwitch
                      row={row}
                      label={HUB_SECTION_LABELS[row.section]}
                      onChange={(on) =>
                        setSections((c) => toggle(c, index, on))
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Move ${HUB_SECTION_LABELS[row.section]} up`}
                      disabled={up === -1}
                      onClick={() => setSections((c) => move(c, index, up))}
                    >
                      <ArrowUp aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Move ${HUB_SECTION_LABELS[row.section]} down`}
                      disabled={down === -1}
                      onClick={() => setSections((c) => move(c, index, down))}
                    >
                      <ArrowDown aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ol>
          </SectionCard>

          <SectionCard
            title="Links"
            id="hub-links"
            padded
            aside={
              <span className="text-sm text-muted">{links.length} of 20</span>
            }
          >
            {links.length === 0 && (
              <p className="text-sm text-muted">
                Add the places you want fans to go: videos, a shop, a podcast.
              </p>
            )}
            <p className="mb-4 text-sm text-muted">
              If a link’s page has a preview picture (YouTube videos always do),
              it shows beside the link a few seconds after you save.
            </p>
            <ol className="space-y-4">
              {links.map((link, index) => (
                <li
                  key={link.key}
                  className="rounded-card border border-hairline p-3"
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField
                      id={`link-title-${link.key}`}
                      name={`link-title-${index}`}
                      label="Title"
                      maxLength={60}
                      value={link.title}
                      onChange={(event) =>
                        updateLink(index, { title: event.target.value })
                      }
                    />
                    <TextField
                      id={`link-url-${link.key}`}
                      name={`link-url-${index}`}
                      label="Link"
                      type="url"
                      inputMode="url"
                      placeholder="https://"
                      maxLength={2048}
                      value={link.url}
                      onChange={(event) =>
                        updateLink(index, { url: event.target.value })
                      }
                    />
                  </div>
                  {linkErrors[index] && (
                    <p className="mt-2 text-sm font-medium text-danger">
                      {linkErrors[index]}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-pressed={link.featured}
                      onClick={() =>
                        setLinks((current) =>
                          current.map((l, i) => ({
                            ...l,
                            featured: i === index ? !l.featured : false,
                          })),
                        )
                      }
                    >
                      <Star
                        aria-hidden="true"
                        className={cn(link.featured && "fill-current")}
                      />
                      {link.featured ? "Featured" : "Feature"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Move “${link.title || "this link"}” up`}
                      disabled={index === 0}
                      onClick={() => setLinks((c) => move(c, index, index - 1))}
                    >
                      <ArrowUp aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Move “${link.title || "this link"}” down`}
                      disabled={index === links.length - 1}
                      onClick={() => setLinks((c) => move(c, index, index + 1))}
                    >
                      <ArrowDown aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete “${link.title || "this link"}”`}
                      className="ml-auto"
                      onClick={() =>
                        setLinks((current) =>
                          current.filter((_, i) => i !== index),
                        )
                      }
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
            <Button
              type="button"
              variant="secondary"
              className="mt-4"
              disabled={links.length >= 20}
              onClick={() =>
                setLinks((current) => [
                  ...current,
                  {
                    key: `new-${(newKey += 1)}`,
                    title: "",
                    url: "https://",
                    featured: false,
                  },
                ])
              }
            >
              <Plus aria-hidden="true" />
              Add a link
            </Button>
          </SectionCard>

          <SectionCard title="Socials" id="hub-socials" padded>
            <p className="text-sm text-muted">
              Showing a handle here makes it public, including to businesses who
              aren’t signed in.
            </p>
            {hub.platforms.length > 0 && (
              <ul className="mt-3 space-y-2">
                {hub.platforms.map((p) => (
                  <li key={p.platform}>
                    <label className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={platformsOnHub[p.platform] ?? false}
                        onChange={(event) =>
                          setPlatformsOnHub((current) => ({
                            ...current,
                            [p.platform]: event.target.checked,
                          }))
                        }
                        className="size-5 accent-brand-violet"
                      />
                      <span className="text-ink">
                        {PLATFORM_RULES[p.platform].label}{" "}
                        <span className="text-muted">@{p.handle}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {HUB_SOCIAL_PLATFORMS.map((platform: HubSocialPlatform) => (
                <TextField
                  key={platform}
                  name={`social-${platform}`}
                  label={HUB_SOCIAL_LABELS[platform]}
                  type="url"
                  inputMode="url"
                  placeholder="https://"
                  maxLength={2048}
                  value={socialLinks[platform] ?? ""}
                  onChange={(event) =>
                    setSocialLinks((current) => ({
                      ...current,
                      [platform]: event.target.value,
                    }))
                  }
                  error={socialErrors[platform]}
                />
              ))}
            </div>
          </SectionCard>

          <div className="sticky bottom-0 -mx-1 bg-surface/90 px-1 py-3 backdrop-blur">
            <FormMessage
              status={result ? (result.ok ? "success" : "error") : "idle"}
              message={
                result ? (result.ok ? "Saved." : result.message) : undefined
              }
            />
            <Button
              type="button"
              size="lg"
              className="mt-2 w-full sm:w-auto"
              disabled={pending}
              onClick={save}
            >
              {pending ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>

        <div
          className={cn(
            "lg:sticky lg:top-6",
            view === "edit" && "max-lg:hidden",
          )}
        >
          <p className="mb-2 text-sm font-semibold text-muted">Preview</p>
          <div className="mx-auto h-[38rem] w-full max-w-[22rem] overflow-y-auto rounded-[2rem] border-[6px] border-ink shadow-card">
            <HubPage data={preview} mode="preview" />
          </div>
        </div>
      </div>
    </div>
  );
}
