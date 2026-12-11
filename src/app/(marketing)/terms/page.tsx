import type { Metadata } from "next";
import Link from "next/link";

import {
  BUSINESS_FEE_BPS,
  HYPE_EARLY_RELEASE_BPS,
  HYPE_FEE_BPS,
  HYPE_HOLD_DAYS,
  HYPE_MAX_KOBO,
  HYPE_MIN_KOBO,
  INFLUENCER_FEE_BPS,
  MIN_FEE_KOBO,
  MIN_PAYOUT_KOBO,
  formatRate,
} from "@/lib/fees";
import { formatNaira } from "@/lib/money";
import { CONTACT_EMAIL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Terms",
  description: "The terms for using Pitchype as a business or a creator.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <main id="main" className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:py-20">
      <h1 className="text-display-lg">Terms</h1>
      <p className="mt-3 text-lg text-muted">Last updated 11 December 2026.</p>

      <div className="mt-8 space-y-8 text-lg [&_h2]:mb-3 [&_h2]:text-display-md [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6">
        <section>
          <h2>What these terms cover</h2>
          <p>
            These terms apply when you use Pitchype, the marketplace that
            connects businesses with creators for paid campaigns, as a business
            or as a creator.
          </p>
        </section>

        <section>
          <h2>Accounts</h2>
          <ul>
            <li>
              Each account is either a business or a creator. You choose when
              you sign up, and you can’t change it later.
            </li>
            <li>
              Give accurate details. Our team’s accounts are set up by us, not
              through sign-up.
            </li>
          </ul>
        </section>

        <section>
          <h2>Campaigns and applications</h2>
          <ul>
            <li>
              A business’s first campaign is reviewed by our team before it goes
              live. Pay-per-click campaigns are reviewed before they go live
              too.
            </li>
            <li>
              On a fixed-price campaign, the price and requirements lock once
              the campaign is live. On a pay-per-click campaign, the rate, the
              budget, the destination and the tags lock when the campaign is
              submitted.
            </li>
            <li>
              Creators apply to campaigns they qualify for. Contact details are
              not allowed in briefs or profiles.
            </li>
            <li>
              A business can attach up to 5 links, one PDF brief and up to 3
              images to a campaign. It must have the right to use them, and they
              can’t contain contact details. A campaign with attachments is
              always reviewed by our team before it goes live, and we may remove
              an attachment, with a reason, at any time.
            </li>
          </ul>
        </section>

        <section>
          <h2>Rate cards</h2>
          <ul>
            <li>
              A creator can publish a rate card: fixed prices for the posts they
              offer. A creator’s rate card is public.
            </li>
            <li>
              A business picks a line and sends a request with a short brief.
              Sending it is free and nothing is charged. The creator has 5 days
              to accept or decline, and the request lapses if they don’t.
            </li>
            <li>
              If the creator accepts, the business has 48 hours to pay the
              price, quantity and service fee shown. The delivery date is set
              when the creator accepts, from the line’s turnaround. From then,
              the same rules apply as for any hire: payment is held, the
              business has 7 days to review, and refunds and disputes work as
              described on this page.
            </li>
          </ul>
        </section>

        <section>
          <h2>Hiring, submitting and approving work</h2>
          <ul>
            <li>
              After a business approves a creator, it has 48 hours to pay the
              agreed price and the service fee. If it doesn’t, the approval
              lapses.
            </li>
            <li>
              The agreed price is held for that hire until it is released or
              refunded under the rules below and on the escrow page.
            </li>
            <li>
              A creator presses Start work to confirm they are beginning, then
              submits proof of work. Once they have started, they can’t cancel
              on their own.
            </li>
            <li>
              The business has 7 days from each submission to accept it or
              decline it with written reasons. If it doesn’t reply within 7
              days, the money is released to the creator automatically. A
              creator can resubmit up to 3 times after a decline.
            </li>
            <li>
              Either side can open a dispute after a decline. Our team decides
              it, with a written reason, and the decision can release the money
              in full, refund it in full, or split it by amount.
            </li>
          </ul>
        </section>

        <section>
          <h2>Timelines and checkpoints</h2>
          <ul>
            <li>
              A business can set checkpoints on a campaign: dates by which a
              creator sends a progress update or evidence, such as links or
              screenshots. A creator also confirms the start of their work with
              a short kickoff.
            </li>
            <li>
              Checkpoints are a record, not an approval. A business doesn’t
              approve them, and late evidence is accepted and marked as late. A
              checkpoint never releases, holds or refunds money by itself.
            </li>
            <li>
              A creator can’t submit their final work while a checkpoint that
              has come due has no evidence, or while the campaign’s final
              requirements are missing. If a checkpoint stays overdue after
              reminders and a warning, the business can open a dispute before
              the deliver-by date.
            </li>
          </ul>
        </section>

        <section>
          <h2>Fees and payouts</h2>
          <ul>
            <li>
              Businesses pay a service fee of {formatRate(BUSINESS_FEE_BPS)} on
              top of the agreed price. Creators pay{" "}
              {formatRate(INFLUENCER_FEE_BPS)} of what they earn. Each fee is at
              least {formatNaira(MIN_FEE_KOBO)} per job.
            </li>
            <li>
              A creator can request a payout from their wallet, from{" "}
              {formatNaira(MIN_PAYOUT_KOBO)}. Our team approves each payout
              before it is sent. The bank transfer cost is passed on to the
              creator and shown before they confirm.
            </li>
          </ul>
        </section>

        <section>
          <h2>Cancellations and refunds</h2>
          <p>
            Refunds go to the business’s Pitchype wallet unless an admin refunds
            to the original payment method on request. The rules for each case
            are on the{" "}
            <Link href="/how-escrow-works" className="link">
              how escrow works
            </Link>{" "}
            page, and they apply to these terms.
          </p>
        </section>

        <section>
          <h2>Pay-per-click campaigns</h2>
          <ul>
            <li>
              Each approved creator gets one tracked link. A click counts when a
              person visits the business’s destination through it, before the
              deliver-by date. Link previews, automated visitors and clicks from
              blocked channels don’t count, and each person counts once per link
              in 24 hours.
            </li>
            <li>
              A creator can propose their own rate per click, within the
              campaign’s budget. The business sees it and chooses whether to
              hire at that rate. The agreed rate is fixed once they are hired,
              and a higher rate means fewer clicks, never a higher spend.
            </li>
            <li>
              Creators must not change, hide or share their links in a way meant
              to inflate clicks. We may decline to count clicks that look
              artificial.
            </li>
            <li>
              Settlement happens once per hire, 72 hours after the click window
              closes. Unspent budget returns to the business’s wallet.
            </li>
          </ul>
        </section>

        <section>
          <h2>Creator Hub and Hype</h2>
          <ul>
            <li>
              A creator can publish a public page, their Creator Hub, at their
              handle on our Hub site. What is on it is the creator’s
              responsibility, and the conduct rules below apply to it. We may
              hide a page, which stops new Hypes.
            </li>
            <li>
              A Hype is a voluntary payment from a fan to a creator, from{" "}
              {formatNaira(HYPE_MIN_KOBO)} to {formatNaira(HYPE_MAX_KOBO)}. The
              fan pays the amount and the card charge, and nothing else.
              Pitchype keeps {formatRate(HYPE_FEE_BPS)} of the Hype, and the
              creator receives the rest.
            </li>
            <li>
              A Hype is held for {HYPE_HOLD_DAYS} days before it joins the
              creator’s wallet. A creator can release all their held Hypes early
              for {formatRate(HYPE_EARLY_RELEASE_BPS)} of the amount held. We
              can turn early release off for a creator.
            </li>
            <li>
              If a fan’s payment is reversed, for example after a dispute with
              their bank, the creator’s share is taken back from their balance.
              If the balance doesn’t cover it, the creator owes the difference,
              which is repaid from future Hypes or their balance. A creator
              can’t withdraw while they owe it.
            </li>
            <li>A fan’s name and message can’t contain contact details.</li>
          </ul>
        </section>

        <section>
          <h2>Connected accounts</h2>
          <ul>
            <li>
              A creator can connect their TikTok account so we can read their
              follower count and the views, likes, comments and shares of their
              public videos. It is optional and read-only. You can only connect
              your own account, and only the handle verified on your profile.
            </li>
            <li>
              Figures read from a connected account are labelled as such,
              including to businesses. They are the figures TikTok gives us at
              the time we read them. We don’t guarantee that TikTok will be
              available, or that a connection keeps working: if it stops, you
              may need to connect again.
            </li>
            <li>
              You can disconnect at any time, and we then delete the sign-in
              tokens. Figures we have already read stay on record. TikTok’s own
              terms apply to your TikTok account.
            </li>
          </ul>
        </section>

        <section>
          <h2>Ratings</h2>
          <ul>
            <li>
              After a hire that started and settled, the business and the
              creator can each rate the other from 1 to 5 stars, with an
              optional comment. Ratings stay hidden until both have rated or 14
              days have passed, and can be changed until then.
            </li>
            <li>
              Ratings are shown to the people described in our privacy notice,
              and only once enough different people have rated. The person rated
              can reply once and can report a rating. We may hide a rating, with
              a reason, and tell both people. Comments can’t contain contact
              details.
            </li>
          </ul>
        </section>

        <section>
          <h2>Conduct</h2>
          <ul>
            <li>
              Phone numbers, email addresses and WhatsApp or Telegram links are
              blocked. In chat, a message that contains them counts as a strike.
              Briefs and profiles with them are refused.
            </li>
            <li>
              One strike is a warning. Two stop new messages, applications and
              hires for 3 days. Three suspend the account until an admin reviews
              it. You can appeal once a day.
            </li>
            <li>
              A suspended account keeps the money it is owed. Running work,
              escrow and payouts carry on. It loses only new activity and its
              listings.
            </li>
            <li>
              Don’t misstate your followers, buy or fake views or followers,
              post content you have no right to post, or take a hire off
              Pitchype to avoid its protections.
            </li>
          </ul>
        </section>

        <section>
          <h2>Follower counts, verification and audience checks</h2>
          <p>
            Follower counts are self-reported unless an admin has verified them
            or they were read from a connected account, and each is labelled to
            show which it is.
          </p>
          <p className="mt-3">
            For a verified account we may also record the views of recent posts,
            by an admin or from a connected account, and compare them with the
            follower count. If views are low for the audience size, businesses
            and our admins see a flag saying so. It is a note about the figures,
            not a finding that followers or views are fake. A business can
            choose to hire only creators whose views fit their audience, and a
            creator can ask us to check again.
          </p>
        </section>

        <section>
          <h2>Changes and contact</h2>
          <p>
            We may change these terms and will update the date at the top when
            we do. For questions, email{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="link">
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </section>
      </div>
    </main>
  );
}
