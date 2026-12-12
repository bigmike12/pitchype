// How each creator on a fixed-price campaign is doing: their latest figures,
// what they cost, and the CSV with everything else. A stacked list on a phone
// and a table from 640px. Figures are the creator's own readings unless marked
// connected (read from their TikTok account), and the words say which.

import { Download } from "lucide-react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { TABLE } from "@/components/ui/table";
import { formatDay } from "@/lib/campaign";
import {
  resultStatusWords,
  type CampaignResultsData,
  type ResultRow,
} from "@/lib/campaign-results";
import { formatNaira } from "@/lib/money";
import { readAgo, type PostReading } from "@/lib/post-readings";

const COLUMNS = [
  { key: "views", label: "Views" },
  { key: "likes", label: "Likes" },
  { key: "comments", label: "Comments" },
  { key: "shares", label: "Shares" },
] as const;

const count = (value: number | undefined) =>
  value === undefined ? "–" : value.toLocaleString("en-NG");
const cost = (kobo: number | null) => (kobo === null ? "–" : formatNaira(kobo));

const SOURCE_WORDS: Record<ResultRow["source"], string | null> = {
  connected: "connected figures",
  mixed: "includes connected TikTok figures",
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
  return (
    <ul className="mt-2 space-y-1.5 text-[0.8125rem]">
      {posts.map((post, index) => (
        <li key={post.postId}>
          <p className="text-muted">
            <a
              href={post.url}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="link"
            >
              TikTok post {index + 1}
            </a>{" "}
            · Connected · read {readAgo(post.readAt, now)}
          </p>
          <p className="text-body tabular-nums">
            {COLUMNS.map(
              ({ key, label }) => `${label} ${count(post[key] ?? undefined)}`,
            ).join(" · ")}
          </p>
        </li>
      ))}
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
          {row.source === "self-reported" && (
            <p className="mt-1 text-[0.8125rem] text-muted">
              Not in their figures yet: some of their TikTok links haven’t been
              read.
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
      return "No figures to total yet. Posts marked connected were read from the creator’s TikTok account.";
    }
    return asksForFigures
      ? "No creator has sent figures yet. They arrive with checkpoints and the final work."
      : "This campaign doesn’t ask creators for analytics, so only their links and cost are shown. To get figures next time, ask for analytics when you set up the campaign.";
  }
  const creators = `${totals.reported} of ${totals.hires} ${totals.hires === 1 ? "creator has" : "creators have"}`;
  return connected
    ? `${creators} figures. Anything marked connected was read from the creator’s TikTok account. All other figures are the creators’ own latest readings; we haven’t checked them with the platforms.`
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
                  <dd className="text-ink">{count(row.figures[key])}</dd>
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
                    {count(row.figures[key])}
                  </td>
                ))}
                <td className={`${TABLE.td} text-right tabular-nums`}>
                  {cost(row.costPerThousandKobo)}
                </td>
              </tr>
            ))}
          </tbody>
          {totals.reported > 0 && rows.length > 1 && (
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
                    {count(totals.figures[key])}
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

      {totals.reported > 0 && rows.length > 1 && (
        <p className="border-t border-hairline p-4 text-sm font-semibold text-ink sm:hidden">
          All creators: {count(totals.figures.views)} views ·{" "}
          {cost(totals.costPerThousandKobo)} per 1,000
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:px-5">
        <p className="text-sm text-muted">Cost includes our fee.</p>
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
