// A creator's hub page (designs 2026-12-02 §7.2 and 2026-12-03 §5): a header
// of the cover (or a gradient of the accent) with the round photo over its
// edge, the name, handle, bio and coloured social icons, then the creator's
// sections in their order. The public page at pitchype.me/<handle> and the
// editor's live preview render this same component; in "preview" nothing
// navigates or submits. Colours come only from the theme's --hub-* variables
// (globals.css), the accent from src/lib/hub.ts and, for the social icons, the
// brands' own colours (brand-marks.ts). No text sits on the cover or the
// gradient, so the theme's tested contrast holds everywhere.

import {
  ArrowUpRight,
  Calendar,
  Headphones,
  Link as LinkIcon,
  Newspaper,
  ShoppingBag,
  type LucideIcon,
} from "lucide-react";
import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";

import { CreatorPhoto } from "@/components/creators/creator-photo";
import { RateCardList } from "@/components/rate-card/rate-card-list";
import { PLATFORM_RULES } from "@/lib/creator-profile";
import {
  HUB_SOCIAL_LABELS,
  flowSections,
  HUB_THEMES,
  hubColourVariables,
  linkIcon,
  type LinkIcon as LinkIconName,
} from "@/lib/hub";
import { HUB_URL, SITE_URL } from "@/lib/site";
import { cn } from "@/lib/utils";

import { BrandMark } from "./brand-logos";
import { isBrandName } from "./brand-marks";
import { HypeButton } from "./hype-button";
import type { HubLinkData, HubPageData, HubSocial } from "./types";

type Mode = "public" | "preview";

const LUCIDE_ICONS: Partial<Record<LinkIconName, LucideIcon>> = {
  headphones: Headphones,
  "shopping-bag": ShoppingBag,
  calendar: Calendar,
  newspaper: Newspaper,
  link: LinkIcon,
};

/** A link row's icon: the brand's mark, or a line icon in a hairline circle. */
function LinkMark({ name }: { name: LinkIconName }) {
  if (isBrandName(name)) return <BrandMark name={name} size="small" />;
  const Lucide = LUCIDE_ICONS[name] ?? LinkIcon;
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-(--hub-link-border)"
    >
      <Lucide className="size-4" />
    </span>
  );
}

/** An <a> on the public page; inert text in the editor's preview. */
function Target({
  mode,
  href,
  className,
  children,
  external,
  label,
}: {
  mode: Mode;
  href: string;
  className: string;
  children: ReactNode;
  external?: boolean;
  /** The accessible name when the content is only an icon. */
  label?: string;
}) {
  if (mode === "preview") {
    return (
      <span className={className} aria-label={label} role={label && "img"}>
        {children}
      </span>
    );
  }
  return (
    <a
      href={href}
      className={className}
      aria-label={label}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
    >
      {children}
    </a>
  );
}

function socialTarget(social: HubSocial): { href: string; label: string } {
  if ("handle" in social) {
    const rules = PLATFORM_RULES[social.platform];
    return { href: rules.profileUrl(social.handle), label: rules.label };
  }
  return { href: social.url, label: HUB_SOCIAL_LABELS[social.platform] };
}

function Socials({ socials, mode }: { socials: HubSocial[]; mode: Mode }) {
  if (socials.length === 0) return null;
  return (
    <ul aria-label="Socials" className="flex flex-wrap justify-center gap-3">
      {socials.map((social) => {
        const { href, label } = socialTarget(social);
        return (
          <li key={social.platform}>
            <Target
              mode={mode}
              href={href}
              external
              label={label}
              className="block rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--hub-ink) motion-safe:transition-transform motion-safe:hover:-translate-y-px"
            >
              <BrandMark name={social.platform} size="tile" />
            </Target>
          </li>
        );
      })}
    </ul>
  );
}

function Links({ links, mode }: { links: HubLinkData[]; mode: Mode }) {
  if (links.length === 0) return null;
  return (
    <ul aria-label="Links" className="space-y-3">
      {links.map((link) => (
        <li key={link.id}>
          {link.featured ? (
            <Target
              mode={mode}
              // Through /l/<id>, which counts the click and redirects.
              href={`/l/${link.id}`}
              className="block w-full overflow-hidden rounded-[min(var(--hub-radius),1.75rem)] bg-(--hub-accent) text-(--hub-accent-text) motion-safe:transition-transform motion-safe:hover:-translate-y-px"
            >
              {link.thumbnailUrl && (
                <span className="relative block aspect-[1.91/1] w-full">
                  <Image
                    src={link.thumbnailUrl}
                    alt=""
                    fill
                    unoptimized
                    sizes="(min-width: 30rem) 30rem, 100vw"
                    className="object-cover"
                  />
                </span>
              )}
              <span
                className={cn(
                  "flex w-full items-center gap-4 px-5",
                  link.thumbnailUrl ? "py-4" : "min-h-28 py-5",
                )}
              >
                <span className="min-w-0 flex-1 text-xl leading-snug font-semibold break-words">
                  {link.title}
                </span>
                <ArrowUpRight aria-hidden="true" className="size-6 shrink-0" />
              </span>
            </Target>
          ) : (
            <Target
              mode={mode}
              href={`/l/${link.id}`}
              className="flex min-h-14 w-full items-center gap-3 rounded-(--hub-radius) border border-(--hub-link-border) bg-(--hub-link-bg) px-3 py-2.5 font-medium text-(--hub-link-text) motion-safe:transition-transform motion-safe:hover:-translate-y-px"
            >
              {link.thumbnailUrl ? (
                <Image
                  src={link.thumbnailUrl}
                  alt=""
                  width={40}
                  height={40}
                  unoptimized
                  className="size-10 shrink-0 rounded-[min(var(--hub-radius),0.625rem)] object-cover"
                />
              ) : (
                <LinkMark name={linkIcon(link.url)} />
              )}
              <span className="min-w-0 flex-1 text-center break-words">
                {link.title}
              </span>
              {/* Balances the picture or icon so the title sits in the middle. */}
              <span
                aria-hidden="true"
                className={cn(
                  "shrink-0",
                  link.thumbnailUrl ? "size-10" : "size-7",
                )}
              />
            </Target>
          )}
        </li>
      ))}
    </ul>
  );
}

function RateCard({ data, mode }: { data: HubPageData; mode: Mode }) {
  // Brands can only send a request to a creator who is listed on the marketplace.
  if (data.rateCard.length === 0 || !data.marketplacePublished) return null;
  return (
    <section aria-labelledby="hub-rate-card-title">
      <h2 id="hub-rate-card-title" className="text-lg font-semibold">
        Rate card
      </h2>
      <div className="mt-3">
        <RateCardList
          lines={data.rateCard}
          handle={data.handle}
          tone="hub"
          mode={mode}
        />
      </div>
    </section>
  );
}

function WorkWithMe({ handle, mode }: { handle: string; mode: Mode }) {
  return (
    <section
      aria-labelledby="hub-work-title"
      className="rounded-(--hub-radius) border border-(--hub-hairline) bg-(--hub-card) p-5 text-center"
    >
      <h2 id="hub-work-title" className="text-lg font-semibold">
        Work with me
      </h2>
      <p className="mt-1 text-sm text-(--hub-muted)">
        Brands can hire me on Pitchype, with payment held safely until the work
        is done.
      </p>
      <Target
        mode={mode}
        href={`${SITE_URL}/creators/${handle}`}
        className="mt-4 inline-flex h-11 items-center justify-center rounded-(--hub-radius) bg-(--hub-accent) px-5 font-semibold text-(--hub-accent-text)"
      >
        See my rates and work
      </Target>
    </section>
  );
}

function Supporters({ supporters }: { supporters: HubPageData["supporters"] }) {
  if (supporters.length === 0) return null;
  return (
    <section aria-labelledby="hub-supporters-title">
      <h2 id="hub-supporters-title" className="text-lg font-semibold">
        Supporters
      </h2>
      <ul className="mt-3 space-y-2">
        {supporters.map((supporter, index) => (
          <li
            key={index}
            className="rounded-(--hub-radius) border border-(--hub-hairline) bg-(--hub-card) px-4 py-3"
          >
            <p className="font-semibold">{supporter.name}</p>
            {supporter.message && (
              <p className="mt-0.5 text-sm text-(--hub-muted)">
                {supporter.message}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function HubPage({
  data,
  mode,
  footer,
}: {
  data: HubPageData;
  mode: Mode;
  /** Extra things under the page on the public site (the report link). */
  footer?: ReactNode;
}) {
  const accent = HUB_THEMES[data.theme].accents[data.accent];
  // The creator's own colours, when set, replace the theme's.
  const style = (
    data.colours
      ? hubColourVariables(data.colours)
      : {
          "--hub-accent": accent.accent,
          "--hub-accent-text": accent.buttonText,
        }
  ) as CSSProperties;

  const sections = flowSections(data.sections).map((section) => {
    switch (section) {
      // Drawn elsewhere: socials under the bio, Hype as the floating button.
      case "socials":
      case "hype":
        return null;
      case "links":
        return <Links key={section} links={data.links} mode={mode} />;
      case "rate_card":
        return <RateCard key={section} data={data} mode={mode} />;
      case "work_with_me":
        return data.marketplacePublished ? (
          <WorkWithMe key={section} handle={data.handle} mode={mode} />
        ) : null;
      case "supporters":
        return <Supporters key={section} supporters={data.supporters} />;
    }
  });

  return (
    <div
      className={cn(
        `hub-theme-${data.theme}`,
        "text-(--hub-ink)",
        mode === "public" ? "min-h-dvh" : "min-h-full",
      )}
      style={style}
    >
      <div
        className={cn(
          "mx-auto flex w-full max-w-[30rem] flex-col gap-6 px-5",
          // Room for the floating Hype button under the last thing on the page.
          data.hypeEnabled ? "pb-28" : "pb-10",
        )}
      >
        <header className="flex flex-col items-center text-center">
          <div
            aria-hidden="true"
            className="relative -mx-5 h-72 self-stretch overflow-hidden rounded-b-[2rem]"
            style={
              data.coverUrl
                ? undefined
                : {
                    background:
                      "linear-gradient(160deg, color-mix(in oklab, var(--hub-accent) 75%, var(--hub-bg)), var(--hub-accent) 50%, color-mix(in oklab, var(--hub-accent) 35%, var(--hub-bg)))",
                  }
            }
          >
            {data.coverUrl && (
              <Image
                src={data.coverUrl}
                alt=""
                fill
                unoptimized
                priority={mode === "public"}
                sizes="(min-width: 30rem) 30rem, 100vw"
                className="object-cover [mask-image:linear-gradient(to_bottom,black_55%,transparent)]"
              />
            )}
          </div>
          <CreatorPhoto
            name={data.displayName}
            url={data.photoUrl}
            sizes="6rem"
            priority={mode === "public"}
            className="-mt-12 size-24 rounded-full border-4 border-(--hub-bg)"
          />
          <h1 className="mt-4 text-display-md wrap-anywhere">
            {data.displayName}
          </h1>
          <p className="mt-1 text-sm text-(--hub-muted)">@{data.handle}</p>
          {data.bio && (
            <p className="mt-3 max-w-prose text-base leading-relaxed wrap-anywhere">
              {data.bio}
            </p>
          )}
          {data.sections.includes("socials") && (
            <div className="mt-5">
              <Socials socials={data.socials} mode={mode} />
            </div>
          )}
        </header>
        {sections}
        <footer className="mt-4 flex flex-col items-center gap-2 text-sm text-(--hub-muted)">
          <Target
            mode={mode}
            href={HUB_URL}
            className="inline-flex h-9 items-center rounded-full border border-(--hub-hairline) px-4 font-medium text-(--hub-ink)"
          >
            Made with Pitchype
          </Target>
          {mode === "public" && (
            <a
              href={`/${data.handle}/report`}
              rel="nofollow"
              className="underline underline-offset-4"
            >
              Report this page
            </a>
          )}
          {footer}
        </footer>
      </div>
      {data.hypeEnabled && (
        <HypeButton
          displayName={data.displayName}
          handle={data.handle}
          mode={mode}
        />
      )}
    </div>
  );
}
