// How each creator on a fixed-price campaign is doing: their latest figures,
// what they cost, and the CSV with everything else. A stacked list on a phone
// and a table from 640px. Figures are the creator's own readings unless marked
// connected (read from their TikTok, YouTube or Instagram account), and the words say
// which.

import { Download } from "lucide-react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { TABLE } from "@/components/ui/table";
import { formatDay } from "@/lib/campaign";
import {
  resultStatusWords,
  showsAtLeastNote,
  showsTotals,
  type CampaignResultsData,
  type ResultRow,
} from "@/lib/campaign-results";
import type { MetricKey } from "@/lib/checkpoints";
import { PLATFORM_RULES } from "@/lib/creator-profile";
import { formatNaira } from "@/lib/money";
import { readAgo, type PostReading } from "@/lib/post-readings";
import type { SocialPlatform } from "@/lib/social-rows";

const COLUMNS = [
  { key: "views", label: "Views" },
  { key: "likes", label: "Likes" },
  { key: "comments", label: "Comments" },
  { key: "shares", label: "Shares" },
] as const;

const count = (value: number | undefined) =>
  value === undefined ? "–" : value.toLocaleString("en-NG");
/** A total that leaves out a count some creator's platform doesn't share. */
const total = (value: number | undefined, partial: boolean) =>
  partial && value !== undefined ? `at least ${count(value)}` : count(value);
/** A row's count; one its platform doesn't share reads "Not shared". */
const rowCount = (row: ResultRow, key: MetricKey) =>
  row.hiddenCounts.includes(key) ? "Not shared" : count(row.figures[key]);
const cost = (kobo: number | null) => (kobo === null ? "–" : formatNaira(kobo));

/** "TikTok and YouTube" and the like, for the platforms in use. */
function platformsIn(rows: ResultRow[]): string {
  const used = (["tiktok", "youtube", "instagram"] as const).filter(
    (platform) =>
      rows.some((row) =>
        row.connectedPosts.some((p) => p.platform === platform),
      ),
  );
  return used.map((platform) => PLATFORM_RULES[platform].label).join(" and ");
}

const SOURCE_WORDS: Record<ResultRow["source"], string | null> = {
  connected: "connected figures",
  mixed: "includes connected figures",
  "self-reported": null,
};

/** The line under a creator's name. */
function detail(row: ResultRow): string {
  const posts = row.links.length;
  return [
    resultStatusWords(row.status),
    posts === 0 ? "no posts yet" : `${posts} ${posts === 1 ? "link" : "links"}`,
    row.asOf ? `figures from ${formatDay(row.asOf)}` : null,
    SOURCE_WORDS[row.source],
  ]
    .filter(Boolean)
    .join(" · ");
}

function ConnectedPosts({ posts, now }: { posts: PostReading[]; now: Date }) {
  // Each platform numbers its own posts: "TikTok post 1", "YouTube video 1",
  // "Instagram post 1".
  const seen: Record<SocialPlatform, number> = {
    tiktok: 0,
    youtube: 0,
    instagram: 0,
  };
  return (
    <ul className="mt-2 space-y-1.5 text-[0.8125rem]">
      {posts.map((post) => {
        const number = ++seen[post.platform];
        const label = PLATFORM_RULES[post.platform].label;
        const name = `${label} ${post.platform === "youtube" ? "video" : "post"} ${number}`;
        // YouTube has no share count, so there is nothing to say about one.
        const columns = COLUMNS.filter(
          ({ key }) => !(post.platform === "youtube" && key === "shares"),
        );
        return (
          <li key={`${post.platform}:${post.postId}`}>
            <p className="text-muted">
              <a
                href={post.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="link"
              >
                {name}
              </a>{" "}
              · Connected · read {readAgo(post.readAt, now)}
            </p>
            <p className="text-body tabular-nums">
              {columns
                .map(({ key, label }) => {
                  const value = post[key];
                  return `${label} ${value === null ? "Not shared" : count(value)}`;
                })
                .join(" · ")}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

function Creator({ row, now }: { row: ResultRow; now: Date }) {
  return (
    <div className="min-w-0">
      <Link
        href={`/business/engagements/${row.engagementId}`}
        className="link font-semibold break-words"
      >
        {row.creatorName}
      </Link>
      <p className="text-[0.8125rem] text-muted">{detail(row)}</p>
      {row.connectedPosts.length > 0 && (
        <>
          <ConnectedPosts posts={row.connectedPosts} now={now} />
          {row.partlyRead.length > 0 && (
            <p className="mt-1 text-[0.8125rem] text-muted">
              Not in their figures yet: some of their{" "}
              {row.partlyRead.map((p) => PLATFORM_RULES[p].label).join(" and ")}{" "}
              links haven’t been read.
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Says where the figures came from. */
function intro(
  { rows, totals }: CampaignResultsData,
  asksForFigures: boolean,
): string {
  const connected = rows.some((row) => row.connectedPosts.length > 0);
  if (totals.reported === 0) {
    if (connected) {
      return `No figures to total yet. Posts marked connected were read from the creator’s ${platformsIn(rows)} account.`;
    }
    return asksForFigures
      ? "No creator has sent figures yet. They arrive with checkpoints and the final work."
      : "This campaign doesn’t ask creators for analytics, so only their links and cost are shown. To get figures next time, ask for analytics when you set up the campaign.";
  }
  const creators = `${totals.reported} of ${totals.hires} ${totals.hires === 1 ? "creator has" : "creators have"}`;
  return connected
    ? `${creators} figures. Anything marked connected was read from the creator’s ${platformsIn(rows)} account. All other figures are the creators’ own latest readings; we haven’t checked them with the platforms.`
    : `${creators} sent figures. These are their own latest readings; we haven’t checked them with the platforms.`;
}

export function CampaignResults({
  results,
  campaignId,
  asksForFigures,
  now,
}: {
  results: CampaignResultsData;
  campaignId: string;
  /** Whether the campaign asks creators for analytics at all. */
  asksForFigures: boolean;
  /** For "read 2 days ago". */
  now: Date;
}) {
  const { rows, totals } = results;
  return (
    <div>
      <p className="px-4 pt-4 text-sm text-muted sm:px-5">
        {intro(results, asksForFigures)}
      </p>

      <ul className={`${TABLE.list} sm:hidden`}>
        {rows.map((row) => (
          <li key={row.engagementId} className={TABLE.listRow}>
            <Creator row={row} now={now} />
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm tabular-nums">
              {COLUMNS.map(({ key, label }) => (
                <div key={key} className="flex justify-between gap-2">
                  <dt className="text-muted">{label}</dt>
                  <dd className="text-ink">{rowCount(row, key)}</dd>
                </div>
              ))}
              <div className="col-span-2 flex justify-between gap-2">
                <dt className="text-muted">Cost per 1,000 views</dt>
                <dd className="text-ink">{cost(row.costPerThousandKobo)}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>

      <div className="mt-3 hidden overflow-x-auto sm:block">
        <table className={TABLE.table}>
          <thead className={TABLE.head}>
            <tr>
              <th scope="col" className={TABLE.th}>
                Creator
              </th>
              {COLUMNS.map(({ key, label }) => (
                <th key={key} scope="col" className={`${TABLE.th} text-right`}>
                  {label}
                </th>
              ))}
              <th scope="col" className={`${TABLE.th} text-right`}>
                Per 1,000 views
              </th>
            </tr>
          </thead>
          <tbody className={TABLE.body}>
            {rows.map((row) => (
              <tr key={row.engagementId} className={`${TABLE.row} align-top`}>
                <td className={TABLE.td}>
                  <Creator row={row} now={now} />
                </td>
                {COLUMNS.map(({ key }) => (
                  <td
                    key={key}
                    className={`${TABLE.td} text-right tabular-nums`}
                  >
                    {rowCount(row, key)}
                  </td>
                ))}
                <td className={`${TABLE.td} text-right tabular-nums`}>
                  {cost(row.costPerThousandKobo)}
                </td>
              </tr>
            ))}
          </tbody>
          {showsTotals(results) && (
            <tfoot className="border-t border-hairline font-semibold text-ink">
              <tr>
                <th scope="row" className={`${TABLE.td} text-left`}>
                  All creators
                </th>
                {COLUMNS.map(({ key }) => (
                  <td
                    key={key}
                    className={`${TABLE.td} text-right tabular-nums`}
                  >
                    {total(totals.figures[key], totals.partial.includes(key))}
                  </td>
                ))}
                <td className={`${TABLE.td} text-right tabular-nums`}>
                  {cost(totals.costPerThousandKobo)}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {showsTotals(results) && (
        <p className="border-t border-hairline p-4 text-sm font-semibold text-ink sm:hidden">
          All creators:{" "}
          {total(totals.figures.views, totals.partial.includes("views"))} views
          · {cost(totals.costPerThousandKobo)} per 1,000
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:px-5">
        <p className="text-sm text-muted">
          Cost includes our fee.
          {showsAtLeastNote(results) &&
            " “At least” means a creator’s platform didn’t share every count."}
        </p>
        <a
          href={`/business/campaigns/${campaignId}/results.csv`}
          className={buttonVariants({ variant: "secondary", size: "sm" })}
        >
          <Download className="size-4" aria-hidden="true" />
          Download CSV
        </a>
      </div>
    </div>
  );
}
