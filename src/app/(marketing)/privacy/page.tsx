import type { Metadata } from "next";

import { CONTACT_EMAIL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy notice",
  description:
    "How Pitchype handles the details you give us when you use the site, hire or work with creators.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <main id="main" className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:py-20">
      <h1 className="text-display-lg">Privacy notice</h1>
      <p className="mt-3 text-lg text-muted">Last updated 11 December 2026.</p>

      <div className="mt-8 space-y-8 text-lg [&_h2]:mb-3 [&_h2]:text-display-md [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6">
        <section>
          <h2>What we collect</h2>
          <p>When you use Pitchype, we store:</p>
          <ul className="mt-3">
            <li>
              your account details: name, email address and whether you joined
              as a business or a creator. Sign-in is handled by our
              authentication provider;
            </li>
            <li>
              your profile: display name, town and state, niches, platforms and
              handles, the follower range you give, any starting rate, bio and
              photo. For creators this can also include a cover picture, up to
              six work samples with captions and post links, a rate card, a
              public Creator Hub page (links, social icons, a background picture
              and theme choices) and the handle that names it;
            </li>
            <li>
              your activity: campaigns (including any links, PDF brief and
              images a business attaches), applications, rate-card requests,
              chat messages, proof of work (links, screenshots and notes),
              progress updates and evidence a creator sends at checkpoints,
              disputes, reports and appeals, the ratings and comments you give
              and receive, and any feedback you send us;
            </li>
            <li>
              verification and audience checks: the one-time code you put in
              your bio, the follower count an admin records when they check it,
              and, for a verified account, the follower count and the views of
              recent posts, recorded by an admin or read from a connected
              account (see “Connected accounts” below);
            </li>
            <li>
              payments: payment references and amounts from our payment
              provider, Paystack. For creators who request a payout, we store
              the bank name, the last four digits of the account, the account
              name and a transfer recipient code, not the full account number;
            </li>
            <li>
              Hype payments: when a fan sends a creator a Hype, we store the
              amount, the payment reference, the name they gave (or that they
              chose to be anonymous), their email address, and the message they
              chose to add;
            </li>
            <li>
              tracked links: when someone opens a creator’s link, the time, the
              link, the site or app it came from (the domain only), a keyed hash
              of the visitor and of their browser type, and the reason a visit
              wasn’t counted, if it wasn’t. This record doesn’t store the
              visitor’s IP address;
            </li>
            <li>
              Creator Hub visits: when someone views a creator’s Hub page or
              opens a link on it, we count it once per visitor per day, using a
              keyed hash of the visitor. We don’t store the visitor’s IP address
              for this.
            </li>
          </ul>
          <p className="mt-3">
            When someone signs in, signs up, asks for a password reset or starts
            a Hype payment, we record the network address of the request with
            the time, to limit repeated attempts. These records are kept in our
            database. A record is removed once its time window has passed, but
            only when that same address makes another attempt.
          </p>
          <p className="mt-3">
            If you use the contact form, we email what you write to our team
            inbox and don’t store it in our database.
          </p>
          <p className="mt-3">
            We use cookies that keep you signed in. On our public pages, and
            only if you allow it, we also use Google Analytics (through Google
            Tag Manager) to count visits and see which pages people use. It sets
            its own cookies, and Google receives the pages you view and details
            of your browser and device. It doesn’t run once you sign in or sign
            up. You can change your choice at any time with “Cookie choices” at
            the bottom of the public pages.
          </p>
          <p className="mt-3">
            If the site hits an error, we send a report of it to PostHog so we
            can fix it. The report holds the error and where it happened, with
            email addresses, long numbers and our own secrets removed. It isn’t
            linked to a person and doesn’t record what you do on the site.
          </p>
        </section>

        <section>
          <h2>Connected accounts</h2>
          <p>
            A creator can choose to connect their TikTok account. It is
            optional: you never need it to apply, be hired or be paid. If you
            connect:
          </p>
          <ul className="mt-3">
            <li>
              you sign in on TikTok’s own site and choose what to allow. We read
              your TikTok username and display name, your follower count and,
              for your public videos, their views, likes, comments and shares.
              We can’t post, edit or message from your account;
            </li>
            <li>
              we keep the sign-in tokens TikTok gives us so we can keep reading
              those figures. They are stored encrypted, and no one using the
              site can read them;
            </li>
            <li>
              we read the follower count and the views of your recent public
              videos for your audience check when you connect, when you ask us
              to update your figures and when you ask for a recheck. We also
              read the figures of the TikTok videos you submit as proof of work
              on a hire, once when you submit them and daily while the hire is
              open;
            </li>
            <li>
              businesses you could work with, and our admins, can see your
              audience figures and whether views look low for your audience
              size. A business sees the figures for the videos you submitted on
              its own hires. They are never shown on public pages;
            </li>
            <li>
              you can disconnect at any time from your profile, and we then
              delete the tokens. You can also remove our access in your TikTok
              settings. Figures we have already read stay on record.
            </li>
          </ul>
        </section>

        <section>
          <h2>Why we collect it</h2>
          <p>
            To run accounts and campaigns, match creators to campaigns, hold and
            release payments, pay out earnings, show a creator’s public page,
            take Hype payments, check that views fit an audience, show results
            to the business that paid for them, send the emails and in-app
            notifications you have chosen, and protect people on the platform,
            including by blocking contact details in chat and profiles. We also
            keep records of money that moved, so that payments and disputes can
            be checked.
          </p>
        </section>

        <section>
          <h2>What other people can see</h2>
          <ul>
            <li>
              A creator’s public profile, rate card and Hub page can be seen by
              anyone, including people who aren’t signed in, unless the creator
              hides them. Your handles on the marketplace, links to sample posts
              and audience figures are shown to signed-in businesses only,
              unless a creator chooses to show a handle on their Hub page.
            </li>
            <li>
              A Hype shows on the creator’s Hub page as a supporter only if the
              fan gave a name and the creator hasn’t hidden it. It shows the
              name and message, never the amount or the fan’s email address. The
              creator sees each Hype in their account, without the fan’s email.
            </li>
            <li>
              Ratings and comments are hidden until both sides have rated or 14
              days have passed. A creator’s ratings can then be seen by
              businesses, and a business’s ratings by creators, once there are
              enough of them to show. They aren’t public.
            </li>
            <li>
              Campaigns are visible to signed-in creators, our admins and the
              business that made them. A business’s attachments are visible to
              creators who can see that campaign.
            </li>
          </ul>
        </section>

        <section>
          <h2>Who handles it</h2>
          <p>
            Our providers process data on our behalf: Supabase for the database,
            sign-in and file storage; Vercel for hosting; Paystack for payments
            and payouts; Resend for email; PostHog for error reports; TikTok,
            only if you connect your account; and, if you allow it, Google for
            visitor statistics on our public pages. Some of these providers
            handle data outside Nigeria. We don’t sell your details or use them
            for advertising.
          </p>
        </section>

        <section>
          <h2>How long we keep it</h2>
          <p>
            We keep account and profile details while the account exists. We
            keep payment, ledger, payout and dispute records for as long as we
            need them to show what money moved and why. We haven’t set fixed
            periods for these records yet, and we will state them here when we
            do.
          </p>
        </section>

        <section>
          <h2>Your choices</h2>
          <p>
            You can change which emails you get in your account settings. A
            creator can hide their Hub page, turn off search indexing for their
            profile, and disconnect a connected account. To see, correct or ask
            us to delete what we hold about you, email{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="link">
              {CONTACT_EMAIL}
            </a>
            . We may keep records we are required to keep, such as payment and
            dispute records.
          </p>
        </section>

        <section>
          <h2>Changes</h2>
          <p>
            We may update this notice as the product changes. The date at the
            top shows when it last changed.
          </p>
        </section>
      </div>
    </main>
  );
}
