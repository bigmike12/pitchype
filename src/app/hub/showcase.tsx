// The claim page's moving wall of sample Hub pieces: two lanes of cards that
// drift in opposite directions, columns from `md` (the left one down, the
// right one up) and rows on phones. Drawn in HTML/CSS with fictional sample
// data, never photos (docs/DESIGN_SYSTEM.md, "Illustrations"). CSS only: each
// lane holds its cards twice and slides by half its length, so the loop has
// no seam. With reduced motion the cards simply stand still; hovering the wall
// pauses it.

import { Heart, Play } from "lucide-react";
import type { ReactNode } from "react";

import { Avatar } from "@/components/brand/fragments";
import { BrandMark } from "@/components/hub/brand-logos";
import { cn } from "@/lib/utils";

function Card({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "w-60 shrink-0 rounded-card panel p-4 text-sm text-ink md:w-full",
        className,
      )}
    >
      {children}
    </div>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <p className="text-xs font-medium text-muted">{children}</p>;
}

function HubPageCard() {
  return (
    <Card className="text-center">
      <Avatar
        initials="AO"
        colour="peach"
        className="mx-auto size-14 text-base"
      />
      <p className="mt-2 font-display text-base font-semibold">Amaka Obi</p>
      <p className="text-xs text-muted">@amakacooks</p>
      <div className="mt-3 flex justify-center gap-1.5">
        <BrandMark name="instagram" size="small" />
        <BrandMark name="tiktok" size="small" />
        <BrandMark name="youtube" size="small" />
      </div>
      <div className="mt-3 space-y-1.5 text-xs font-medium">
        <p className="rounded-full bg-brand-violet py-2 text-white">
          My jollof recipe book
        </p>
        <p className="rounded-full border border-hairline py-2">
          Sunday cook-along
        </p>
        <p className="rounded-full border border-hairline py-2">Work with me</p>
      </div>
    </Card>
  );
}

const VIEWS = [38, 52, 44, 66, 58, 81, 100];

function ViewsCard() {
  return (
    <Card>
      <Label>Page views, last 7 days</Label>
      <p className="mt-1 flex items-baseline gap-2">
        <span className="font-display text-2xl font-semibold">1,284</span>
        <span className="rounded-full bg-brand-mint px-2 py-0.5 text-xs font-medium">
          +18%
        </span>
      </p>
      <div className="mt-3 flex h-16 items-end gap-1.5">
        {VIEWS.map((height, index) => (
          <span
            key={index}
            style={{ height: `${height}%` }}
            className={cn(
              "flex-1 rounded-t-sm",
              index === VIEWS.length - 1 ? "bg-brand-violet" : "bg-brand-lilac",
            )}
          />
        ))}
      </div>
    </Card>
  );
}

function PostCard({
  platform,
  handle,
  caption,
  views,
  warm,
}: {
  platform: "instagram" | "tiktok" | "youtube";
  handle: string;
  caption: string;
  views: string;
  warm?: boolean;
}) {
  return (
    <Card className="p-2">
      <div
        className={cn(
          "relative grid h-40 place-items-center rounded-[0.75rem]",
          warm
            ? "bg-linear-to-br from-brand-sun via-brand-peach to-brand-coral"
            : "bg-linear-to-br from-brand-sky via-brand-lilac to-brand-violet",
        )}
      >
        <span className="absolute top-2 left-2">
          <BrandMark name={platform} size="small" />
        </span>
        <span className="grid size-10 place-items-center rounded-full bg-white/80">
          <Play className="size-4 fill-ink" />
        </span>
      </div>
      <div className="px-2 pt-2 pb-1">
        <p className="font-medium">{caption}</p>
        <p className="mt-0.5 text-xs text-muted">
          {handle} · {views} views
        </p>
      </div>
    </Card>
  );
}

function HypeCard() {
  return (
    <Card>
      <div className="flex items-center gap-3">
        <span className="grid size-9 place-items-center rounded-full bg-brand-rose">
          <Heart className="size-4 fill-ink" />
        </span>
        <div>
          <Label>Tolu sent you a Hype</Label>
          <p className="font-display text-xl font-semibold">₦2,000</p>
        </div>
      </div>
      <p className="mt-3 rounded-[0.75rem] bg-surface-soft px-3 py-2 text-xs">
        “Your pepper soup video saved my Sunday.”
      </p>
    </Card>
  );
}

function RateCard() {
  return (
    <Card>
      <Label>Rate card</Label>
      {(
        [
          {
            name: "instagram",
            kind: "Instagram Reel",
            days: 7,
            price: "25,000",
          },
          { name: "tiktok", kind: "TikTok video", days: 5, price: "30,000" },
        ] as const
      ).map((line) => (
        <div
          key={line.kind}
          className="mt-3 flex items-center gap-2.5 border-t border-hairline pt-3 first-of-type:border-0 first-of-type:pt-0"
        >
          <BrandMark name={line.name} size="small" />
          <div className="min-w-0 flex-1">
            <p className="font-medium">{line.kind}</p>
            <p className="text-xs text-muted">{line.days} days</p>
          </div>
          <p className="font-semibold">₦{line.price}</p>
        </div>
      ))}
    </Card>
  );
}

function LinksCard() {
  return (
    <Card>
      <Label>Top links this week</Label>
      {[
        { title: "Recipe book", clicks: 312, width: "100%" },
        { title: "Cook-along", clicks: 188, width: "60%" },
        { title: "YouTube", clicks: 96, width: "31%" },
      ].map((link) => (
        <div key={link.title} className="mt-2.5">
          <div className="flex justify-between text-xs">
            <span className="font-medium">{link.title}</span>
            <span className="text-muted">{link.clicks}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-surface-soft">
            <div
              style={{ width: link.width }}
              className="h-full rounded-full bg-brand-coral"
            />
          </div>
        </div>
      ))}
    </Card>
  );
}

function SupportersCard() {
  return (
    <Card>
      <Label>Supporters</Label>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex -space-x-2">
          <Avatar initials="KA" colour="sun" className="ring-2 ring-white" />
          <Avatar initials="TO" colour="sky" className="ring-2 ring-white" />
          <Avatar initials="IB" colour="mint" className="ring-2 ring-white" />
        </div>
        <p className="text-xs">
          <span className="font-medium">Kemi, Tolu</span> and 12 others hyped
          you this month
        </p>
      </div>
    </Card>
  );
}

function RequestCard() {
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Label>New request</Label>
        <span className="rounded-full bg-brand-sun px-2 py-0.5 text-xs font-medium">
          5 days to answer
        </span>
      </div>
      <p className="mt-2 font-medium">2 × Instagram Reel</p>
      <p className="text-xs text-muted">₦50,000 if you accept</p>
      <div className="mt-3 flex gap-2 text-xs font-medium">
        <span className="flex-1 rounded-full bg-ink py-1.5 text-center text-white">
          Accept
        </span>
        <span className="flex-1 rounded-full border border-hairline py-1.5 text-center">
          Decline
        </span>
      </div>
    </Card>
  );
}

const FIRST_LANE = (
  <>
    <HubPageCard />
    <ViewsCard />
    <PostCard
      platform="tiktok"
      handle="@dami.styles"
      caption="Yaba market fits, part 3"
      views="24.1k"
      warm
    />
    <RateCard />
  </>
);

const SECOND_LANE = (
  <>
    <PostCard
      platform="instagram"
      handle="@amakacooks"
      caption="Pepper soup in 20 minutes"
      views="8.4k"
    />
    <HypeCard />
    <LinksCard />
    <SupportersCard />
    <RequestCard />
  </>
);

function Lane({
  children,
  reverse,
}: {
  children: ReactNode;
  /** Runs the other way: right on phones, down from `md`. */
  reverse?: boolean;
}) {
  // Padding, not a gap, between the two copies keeps them the same length,
  // so sliding by exactly half lands the second copy where the first began.
  const copy =
    "flex items-start gap-3 pr-3 md:flex-col md:items-stretch md:gap-4 md:pr-0 md:pb-4";
  return (
    <div className="overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)] md:min-w-0 md:flex-1 md:[mask-image:linear-gradient(to_bottom,transparent,black_10%,black_90%,transparent)]">
      <div
        className={cn(
          "flex w-max [--marquee-duration:55s] md:w-auto md:flex-col",
          "motion-safe:animate-marquee motion-safe:md:animate-marquee-y",
          "group-hover/showcase:[animation-play-state:paused]",
          reverse && "[--marquee-direction:reverse]",
        )}
      >
        <div className={copy}>{children}</div>
        <div className={copy}>{children}</div>
      </div>
    </div>
  );
}

export function Showcase() {
  return (
    <section className="group/showcase relative md:sticky md:top-0 md:h-dvh">
      {/* One description for the whole wall; the cards inside are pictures. */}
      <div
        role="img"
        aria-label="Sample Creator Hub: a creator’s page, a week of page views, social posts, a rate card, a fan’s Hype, top links, supporters and a brand’s request"
        className="flex flex-col gap-3 md:h-full md:flex-row md:gap-3 md:pr-4 lg:gap-4 lg:px-10"
      >
        <Lane reverse>{FIRST_LANE}</Lane>
        <Lane>{SECOND_LANE}</Lane>
      </div>
    </section>
  );
}
