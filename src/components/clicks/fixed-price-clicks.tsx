// Visits to a fixed-price hire's tracked link, counted by Pitchype. Counts
// only: nothing here is paid, and the hire's price doesn't depend on them.

import { SITE_URL } from "@/lib/site";
import type {
  FixedPriceClicks,
  FixedPriceCreatorClicks,
} from "@/lib/db/clicks";

import { CopyLink } from "./copy-link";

export function FixedPriceCampaignClicks({
  clicks,
}: {
  clicks: FixedPriceClicks;
}) {
  if (clicks.creators.length === 0) {
    return (
      <p className="text-sm text-muted">
        No creator has a link yet. Each link appears when its creator starts
        work.
      </p>
    );
  }
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3">
        <div>
          <dt className="text-sm text-muted">Visits counted</dt>
          <dd className="mt-1 text-xl font-semibold text-ink tabular-nums">
            {clicks.counted.toLocaleString("en-NG")}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Not counted</dt>
          <dd className="mt-1 text-xl font-semibold text-ink tabular-nums">
            {(clicks.totalHits - clicks.counted).toLocaleString("en-NG")}
          </dd>
        </div>
      </dl>
      <ul className="divide-y divide-hairline">
        {clicks.creators.map((c) => (
          <CreatorRow key={c.code} creator={c} />
        ))}
      </ul>
      <p className="text-sm text-muted">
        Counted by Pitchype. Only real, unique visits count: link previews,
        bots and repeat visits within 24 hours don’t.
      </p>
    </div>
  );
}

function CreatorRow({ creator }: { creator: FixedPriceCreatorClicks }) {
  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <span className="text-ink">{creator.creatorName}</span>
      <span className="text-sm text-ink tabular-nums">
        {creator.counted.toLocaleString("en-NG")} counted
        <span className="text-muted">
          {" "}
          of {creator.totalHits.toLocaleString("en-NG")} visits
        </span>
      </span>
    </li>
  );
}

export function FixedPriceOwnLink({
  link,
}: {
  link: { code: string; counted: number };
}) {
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-ink">Your link</p>
      <CopyLink url={`${SITE_URL}/r/${link.code}`} />
      <p className="text-sm text-muted">
        {link.counted.toLocaleString("en-NG")} visits counted so far. Counts
        are as of when you opened this page.
      </p>
    </div>
  );
}
