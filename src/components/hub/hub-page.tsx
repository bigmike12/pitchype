// A creator's hub page (designs 2026-12-02 §7.2, 2026-12-03 §5 and
// 2026-12-05, the bold restyle): a hero of the cover (else the photo, else a
// glow of the accent) that dissolves into the page, with the name, handle,
// bio and social icons where it has faded out, then the creator's sections in their order under small
// headings, links with a picture as big picture cards. On a wide screen the
// public page is a framed column over a blurred copy of the hero picture.
// The public page at pitchype.me/<handle> and the editor's live preview
// render this same component; in "preview" nothing navigates or submits and
// there is no backdrop. Colours below the hero come only from the theme's
// --hub-* variables (globals.css), the accent from src/lib/hub.ts and, for
// the social icons, the brands' own colours (brand-marks.ts). Text sits on a
// picture only on a link card, always on a black fade of at least 66%, so
// white text reaches 4.5:1 whatever the picture.

import {
  ArrowUpRight,
  Calendar,
  Headphones,
  Heart,
  Link as LinkIcon,
  Newspaper,
  ShoppingBag,
  type LucideIcon,
} from "lucide-react";
import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";

import { CreatorPhoto } from "@/components/creators/creator-photo";
import { PortfolioGallery } from "@/components/creators/portfolio-gallery";
import { ShareProfileButton } from "@/components/creators/share-profile-button";
import { RateCardList } from "@/components/rate-card/rate-card-list";
import {
  flowSections,
  HUB_THEMES,
  hubColourVariables,
  linkIcon,
  type LinkIcon as LinkIconName,
} from "@/lib/hub";
import { socialTarget } from "@/lib/hub-seo";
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

function Socials({ socials, mode }: { socials: HubSocial[]; mode: Mode }) {
  if (socials.length === 0) return null;
  return (
    <ul aria-label="Socials" className="flex flex-wrap justify-center gap-2.5">
      {socials.map((social) => {
        const { href, label } = socialTarget(social);
        return (
          <li key={social.platform}>
            <Target
              mode={mode}
              href={href}
              external
              label={label}
              // The hairline ring keeps dark tiles (X, TikTok) visible on Midnight.
              className="block rounded-full ring-1 ring-(--hub-hairline) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--hub-ink) motion-safe:transition-transform motion-safe:hover:-translate-y-px"
            >
              <BrandMark name={social.platform} size="tile" />
            </Target>
          </li>
        );
      })}
    </ul>
  );
}

/** A section's small label, so the page reads in parts. */
function SectionTitle({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2
      id={id}
      className="text-xs font-semibold tracking-[0.14em] text-(--hub-muted) uppercase"
    >
      {children}
    </h2>
  );
}

// White text on a picture sits on this: at least 66% black from `clear`
// below the top of the text's box down, fading to nothing above that.
function fadeUnder(clear: string): CSSProperties {
  return {
    background: `linear-gradient(to top, rgb(0 0 0 / 0.82), rgb(0 0 0 / 0.66) calc(100% - ${clear}), transparent)`,
  };
}

function PictureLink({
  link,
  picture,
  mode,
}: {
  link: HubLinkData;
  picture: string;
  mode: Mode;
}) {
  return (
    <Target
      mode={mode}
      // Through /l/<id>, which counts the click and redirects.
      href={`/l/${link.id}`}
      className={cn(
        "relative flex w-full flex-col justify-end overflow-hidden rounded-(--hub-card-radius) bg-(--hub-card) text-white motion-safe:transition-transform motion-safe:hover:-translate-y-px",
        // The featured link is the same card, a little taller.
        link.featured ? "aspect-[4/3]" : "aspect-[1.91/1]",
      )}
    >
      <Image
        src={picture}
        alt=""
        fill
        unoptimized
        sizes="(min-width: 30rem) 30rem, 100vw"
        className="object-cover"
      />
      <span
        aria-hidden="true"
        className="absolute top-3 right-3 inline-flex size-9 items-center justify-center rounded-full bg-black/50"
      >
        <ArrowUpRight className="size-5" />
      </span>
      <span
        className="relative block px-4 pt-12 pb-4 text-lg leading-snug font-semibold break-words"
        style={fadeUnder("3rem")}
      >
        {link.title}
      </span>
    </Target>
  );
}

function Links({ links, mode }: { links: HubLinkData[]; mode: Mode }) {
  if (links.length === 0) return null;
  return (
    <section aria-labelledby="hub-links-title">
      <SectionTitle id="hub-links-title">Links</SectionTitle>
      <ul className="mt-3 space-y-3">
        {links.map((link) => (
          <li key={link.id}>
            {link.thumbnailUrl ? (
              <PictureLink
                link={link}
                picture={link.thumbnailUrl}
                mode={mode}
              />
            ) : link.featured ? (
              <Target
                mode={mode}
                href={`/l/${link.id}`}
                className="flex min-h-28 w-full items-end gap-4 rounded-(--hub-card-radius) bg-(--hub-accent) px-5 py-5 text-(--hub-accent-text) motion-safe:transition-transform motion-safe:hover:-translate-y-px"
              >
                <span className="min-w-0 flex-1 text-xl leading-snug font-semibold break-words">
                  {link.title}
                </span>
                <ArrowUpRight aria-hidden="true" className="size-6 shrink-0" />
              </Target>
            ) : (
              <Target
                mode={mode}
                href={`/l/${link.id}`}
                className="flex min-h-14 w-full items-center gap-3 rounded-(--hub-radius) border border-(--hub-link-border) bg-(--hub-link-bg) py-2.5 pr-4 pl-3 font-medium text-(--hub-link-text) motion-safe:transition-transform motion-safe:hover:-translate-y-px"
              >
                <LinkMark name={linkIcon(link.url)} />
                <span className="min-w-0 flex-1 break-words">{link.title}</span>
                <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
              </Target>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function RateCard({ data, mode }: { data: HubPageData; mode: Mode }) {
  // Brands can only send a request to a creator who is listed on the marketplace.
  if (data.rateCard.length === 0 || !data.marketplacePublished) return null;
  return (
    <section aria-labelledby="hub-rate-card-title">
      <SectionTitle id="hub-rate-card-title">Rate card</SectionTitle>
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

// The creator's work samples, the marketplace portfolio's grid and lightbox
// without post links (the Hub is public). Empty unless listed (hub_page()).
function Work({ data }: { data: HubPageData }) {
  if (data.workSamples.length === 0 || !data.marketplacePublished) return null;
  return (
    <section aria-labelledby="hub-work-title">
      <SectionTitle id="hub-work-title">
        {data.workTitle ?? "Work"}
      </SectionTitle>
      <div className="mt-3">
        <PortfolioGallery
          samples={data.workSamples}
          creatorName={data.displayName}
          scroll
        />
      </div>
    </section>
  );
}

function WorkWithMe({ handle, mode }: { handle: string; mode: Mode }) {
  return (
    <section aria-labelledby="hub-work-title">
      <SectionTitle id="hub-work-title">Work with me</SectionTitle>
      <div className="mt-3 rounded-(--hub-card-radius) border border-(--hub-hairline) bg-(--hub-card) p-5">
        <p className="font-semibold">Hire me for your brand</p>
        <p className="mt-1 text-sm text-(--hub-muted)">
          Brands can hire me on Pitchype, with payment held safely until the
          work is done.
        </p>
        <Target
          mode={mode}
          href={`${SITE_URL}/creators/${handle}`}
          className="mt-4 inline-flex h-11 items-center justify-center gap-2 rounded-(--hub-radius) bg-(--hub-accent) px-5 font-semibold text-(--hub-accent-text)"
        >
          See my rates and work
          <ArrowUpRight aria-hidden="true" className="size-4" />
        </Target>
      </div>
    </section>
  );
}

function Supporters({ supporters }: { supporters: HubPageData["supporters"] }) {
  if (supporters.length === 0) return null;
  return (
    <section aria-labelledby="hub-supporters-title">
      <SectionTitle id="hub-supporters-title">Supporters</SectionTitle>
      <ul className="mt-3 space-y-2">
        {supporters.map((supporter, index) => (
          <li
            key={index}
            className="flex gap-3 rounded-(--hub-card-radius) border border-(--hub-hairline) bg-(--hub-card) px-4 py-3"
          >
            <Heart
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 fill-(--hub-accent) text-(--hub-accent)"
            />
            <div className="min-w-0">
              <p className="font-semibold wrap-anywhere">{supporter.name}</p>
              {supporter.message && (
                <p className="mt-0.5 text-sm text-(--hub-muted) wrap-anywhere">
                  {supporter.message}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// The hero with no picture: a dark ground with a glow of the accent and one
// of the page's background, so it looks made for this page in any theme.
// The hero with no picture: a soft glow of the accent over the page.
const pictureless =
  "radial-gradient(110% 80% at 20% 0%, color-mix(in oklab, var(--hub-accent) 70%, transparent), transparent 70%)";

// The picture dissolves into the page: solid down to 18rem above its foot,
// fading to nothing at 7rem above it. The name and the rest sit over that
// last 7rem and below, where no picture is left, so they are on the page's
// own background and the theme's tested contrast holds.
const dissolve =
  "linear-gradient(to top, transparent 0, transparent 7rem, black 18rem)";

/**
 * The Hub background, else the cover, else the photo, else nothing (the
 * accent glow).
 */
function heroPicture(data: HubPageData): string | null {
  return data.hubBackgroundUrl ?? data.coverUrl ?? data.photoUrl;
}

function Hero({ data, mode }: { data: HubPageData; mode: Mode }) {
  const picture = heroPicture(data);
  // The round photo shows unless the hero already is the photo.
  const roundPhoto = data.photoUrl === null || picture !== data.photoUrl;
  return (
    <header
      className={cn(
        "relative -mx-5 flex flex-col",
        mode === "public" && "enter",
      )}
    >
      <div
        aria-hidden="true"
        // Exactly 4:5 at every width, the shape a Hub background is cropped
        // to, so the creator's crop shows edge to edge.
        className="relative aspect-[4/5] w-full"
        style={{
          maskImage: dissolve,
          WebkitMaskImage: dissolve,
          background: picture ? undefined : pictureless,
        }}
      >
        {picture && (
          <Image
            src={picture}
            alt=""
            fill
            unoptimized
            priority={mode === "public"}
            sizes="(min-width: 30rem) 30rem, 100vw"
            className="object-cover"
          />
        )}
      </div>
      <div className="relative -mt-28 flex flex-col items-center px-6 text-center">
        {roundPhoto && (
          <CreatorPhoto
            name={data.displayName}
            url={data.photoUrl}
            sizes="4rem"
            priority={mode === "public"}
            className="size-16 rounded-full ring-4 ring-(--hub-bg)"
          />
        )}
        <h1
          className={cn("text-display-md wrap-anywhere", roundPhoto && "mt-3")}
        >
          {data.displayName}
        </h1>
        <p className="mt-1 text-sm text-(--hub-muted)">@{data.handle}</p>
        {data.bio && (
          <p className="mt-3 max-w-prose text-[0.9375rem] leading-relaxed wrap-anywhere">
            {data.bio}
          </p>
        )}
        {data.sections.includes("socials") && (
          <div className="mt-5">
            <Socials socials={data.socials} mode={mode} />
          </div>
        )}
      </div>
      {mode === "public" && (
        <div className="absolute top-4 right-4 z-10">
          <ShareProfileButton
            iconOnly
            label="Share this page"
            url={`${HUB_URL}/${data.handle}`}
            name={data.displayName}
          />
        </div>
      )}
    </header>
  );
}

/**
 * Wide screens, public page only: the hero picture, blurred, behind the
 * framed column (the same file the hero loads, so nothing new to download);
 * with no picture, a soft glow of the accent.
 */
function Backdrop({ data }: { data: HubPageData }) {
  const picture = heroPicture(data);
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 hidden overflow-hidden lg:block"
    >
      {picture ? (
        <Image
          src={picture}
          alt=""
          fill
          unoptimized
          sizes="100vw"
          className="scale-110 object-cover opacity-55 blur-3xl"
        />
      ) : (
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(60% 50% at 50% 0%, color-mix(in oklab, var(--hub-accent) 45%, transparent), transparent 70%)",
          }}
        />
      )}
    </div>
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
      case "work":
        return <Work key={section} data={data} />;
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
        "relative isolate text-(--hub-ink)",
        mode === "public" ? "min-h-dvh lg:py-10" : "min-h-full",
      )}
      style={style}
    >
      {mode === "public" && <Backdrop data={data} />}
      <div
        className={cn(
          "mx-auto flex w-full max-w-[30rem] flex-col gap-8 px-5",
          // Room for the floating Hype button under the last thing on the page.
          data.hypeEnabled ? "pb-28" : "pb-10",
          // On a wide screen the column is a framed card over the backdrop,
          // so everything below the hero keeps the theme's own background.
          mode === "public" &&
            "lg:overflow-hidden lg:rounded-[2rem] lg:bg-(--hub-bg) lg:shadow-pop",
        )}
      >
        <Hero data={data} mode={mode} />
        {sections.map((section, index) =>
          section && mode === "public" ? (
            <div
              key={section.key}
              className="enter"
              style={{ "--delay": `${120 + index * 60}ms` } as CSSProperties}
            >
              {section}
            </div>
          ) : (
            section
          ),
        )}
        <footer className="mt-2 flex flex-col items-center gap-2 text-sm text-(--hub-muted)">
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
