// A creator's hub page (design §7.2): photo, name, handle and bio, then the
// creator's sections in their order. The public page at pitchype.me/<handle>
// and the editor's live preview render this same component; in "preview"
// nothing navigates or submits. Colours come only from the theme's --hub-*
// variables (globals.css) and the accent from src/lib/hub.ts.

import {
  Calendar,
  Globe,
  Headphones,
  Link as LinkIcon,
  Newspaper,
  ShoppingBag,
  type LucideIcon,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { CreatorPhoto } from "@/components/creators/creator-photo";
import { PlatformIcon } from "@/components/creators/platform-icon";
import { PLATFORM_RULES, type Platform } from "@/lib/creator-profile";
import {
  HUB_SOCIAL_LABELS,
  HUB_THEMES,
  linkIcon,
  type HubSocialPlatform,
  type LinkIcon as LinkIconName,
} from "@/lib/hub";
import { HUB_URL, SITE_URL } from "@/lib/site";
import { cn } from "@/lib/utils";

import { HypeBox } from "./hype-box";
import type { HubLinkData, HubPageData, HubSocial } from "./types";

type Mode = "public" | "preview";

const LUCIDE_ICONS: Partial<Record<LinkIconName, LucideIcon>> = {
  headphones: Headphones,
  "shopping-bag": ShoppingBag,
  calendar: Calendar,
  newspaper: Newspaper,
  link: LinkIcon,
};

const SOCIAL_ICONS: Partial<Record<HubSocialPlatform, LucideIcon>> = {
  website: Globe,
  spotify: Headphones,
};

function isMarketplacePlatform(platform: string): platform is Platform {
  return platform in PLATFORM_RULES;
}

function Icon({ name, className }: { name: LinkIconName; className?: string }) {
  if (isMarketplacePlatform(name)) {
    return <PlatformIcon platform={name} className={className} />;
  }
  const Lucide = LUCIDE_ICONS[name] ?? LinkIcon;
  return <Lucide aria-hidden="true" className={cn("shrink-0", className)} />;
}

/** An <a> on the public page; inert text in the editor's preview. */
function Target({
  mode,
  href,
  className,
  children,
  external,
}: {
  mode: Mode;
  href: string;
  className: string;
  children: ReactNode;
  external?: boolean;
}) {
  if (mode === "preview") {
    return <span className={className}>{children}</span>;
  }
  return (
    <a
      href={href}
      className={className}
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
    <ul aria-label="Socials" className="flex flex-wrap justify-center gap-2">
      {socials.map((social) => {
        const { href, label } = socialTarget(social);
        const LucideSocial =
          "url" in social ? SOCIAL_ICONS[social.platform] : undefined;
        return (
          <li key={social.platform}>
            <Target
              mode={mode}
              href={href}
              external
              className="inline-flex h-10 items-center gap-2 rounded-full border border-(--hub-link-border) bg-(--hub-link-bg) px-3.5 text-sm font-medium text-(--hub-link-text) motion-safe:transition-transform motion-safe:hover:-translate-y-px"
            >
              {"handle" in social ? (
                <PlatformIcon platform={social.platform} />
              ) : LucideSocial ? (
                <LucideSocial aria-hidden="true" className="size-4 shrink-0" />
              ) : null}
              {label}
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
          <Target
            mode={mode}
            // Through /l/<id>, which counts the click and redirects.
            href={`/l/${link.id}`}
            className={cn(
              "flex w-full items-center gap-3 rounded-(--hub-radius) border border-(--hub-link-border) bg-(--hub-link-bg) px-4 text-(--hub-link-text) motion-safe:transition-transform motion-safe:hover:-translate-y-px",
              link.featured
                ? "min-h-16 py-4 text-lg font-semibold"
                : "min-h-13 py-3 font-medium",
            )}
          >
            <Icon name={linkIcon(link.url)} className="size-5" />
            <span className="min-w-0 flex-1 text-center break-words">
              {link.title}
            </span>
            {/* Balances the icon so the title sits in the middle. */}
            <span aria-hidden="true" className="size-5 shrink-0" />
          </Target>
        </li>
      ))}
    </ul>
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
  const style = {
    "--hub-accent": accent.accent,
    "--hub-accent-text": accent.buttonText,
  } as CSSProperties;

  const sections = data.sections.map((section) => {
    switch (section) {
      case "socials":
        return <Socials key={section} socials={data.socials} mode={mode} />;
      case "links":
        return <Links key={section} links={data.links} mode={mode} />;
      case "hype":
        return data.hypeEnabled ? (
          <HypeBox
            key={section}
            displayName={data.displayName}
            handle={data.handle}
            mode={mode}
          />
        ) : null;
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
      <div className="mx-auto flex w-full max-w-[30rem] flex-col gap-6 px-5 pt-12 pb-10">
        <header className="flex flex-col items-center text-center">
          <CreatorPhoto
            name={data.displayName}
            url={data.photoUrl}
            sizes="6rem"
            priority={mode === "public"}
            className="size-24 rounded-full border-4 border-(--hub-card)"
          />
          <h1 className="mt-4 text-display-md">{data.displayName}</h1>
          <p className="mt-1 text-sm text-(--hub-muted)">@{data.handle}</p>
          {data.bio && (
            <p className="mt-3 max-w-prose text-base leading-relaxed">
              {data.bio}
            </p>
          )}
        </header>
        {sections}
        <footer className="mt-4 flex flex-col items-center gap-2 text-sm text-(--hub-muted)">
          <Target
            mode={mode}
            href={HUB_URL}
            className="font-medium underline underline-offset-4"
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
    </div>
  );
}
