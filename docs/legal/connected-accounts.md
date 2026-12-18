# Connected accounts text for the terms and privacy pages

Removed from the live pages on 2026-12-11 because TikTok connect isn't live
yet (it is built, and hidden until `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`
and `SOCIAL_TOKEN_KEY` are set and TikTok's app review passes). Put it back
when it launches, and check each line against what the product does then.

YouTube connect was built on 2026-12-12 and is hidden the same way, until
`YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` and `SOCIAL_TOKEN_KEY` are set and
Google's OAuth verification passes. The YouTube text is in the sections below,
marked **YouTube**; restore it with TikTok's when each launches (if one
launches first, restore only that platform's lines). Both platforms' text was
written to the product as built, and **nothing has run against TikTok or Google
yet**, so check it again at launch. Connecting also verifies the handle (decided
2026-12-12), which the text below says; the live pages stay unchanged until a
connect is live.

Instagram connect was built on 2026-12-13 and is hidden the same way, until
`INSTAGRAM_CLIENT_ID`, `INSTAGRAM_CLIENT_SECRET` and `SOCIAL_TOKEN_KEY` are set
and Meta's App Review (and Business Verification) pass, which is expected to be
needed and is to confirm. Its text is in the sections below, marked
**Instagram**, and follows the same rule: restore only the platforms that have
launched, and check each line again at launch, because **nothing has run
against Meta yet**. What Instagram gives us (follower count, Reel views,
likes, comments, shares) is expected from Meta's docs and to confirm.

Also restore these small edits when it launches:

- Privacy, "verification and audience checks" bullet: "recorded by an admin
  or read from a connected account (see “Connected accounts” below)".
- Privacy, "Who handles it": add "TikTok, only if you connect your account",
  "Google (YouTube), only if you connect your channel" and "Meta (Instagram),
  only if you connect your account".
- Privacy, "Your choices": "and disconnect a connected account".
- Terms, "Follower counts, verification and audience checks": "or they were
  read from a connected account", and "by an admin or from a connected
  account".

## Privacy notice section (JSX, after "Creator Hub visits"/the cookies text)

```tsx
        <section>
          <h2>Connected accounts</h2>
          <p>
            A creator can choose to connect their TikTok account, their
            YouTube channel or their Instagram account. It is optional: you never need it to apply, be
            hired or be paid. If you connect:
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
              if the account’s username or channel handle matches the handle on
              your profile, connecting also verifies that handle, and we keep
              the follower count we read at that moment;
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
          {/* YouTube: add this beside the TikTok bullets above, or as its own
              list if only YouTube has launched. */}
          <p className="mt-3">If you connect a YouTube channel:</p>
          <ul className="mt-3">
            <li>
              you sign in on Google’s own site and allow read-only access to
              your YouTube account. We read your channel’s ID and handle, its
              subscriber count if you show it, and, for your public videos,
              their views, likes and comments (when you show them) and length.
              We never read demographics, analytics reports, the text of
              comments or messages, and we can’t post, edit or delete anything;
            </li>
            <li>
              we keep the sign-in tokens Google gives us so we can keep reading
              those figures. They are stored encrypted, and no one using the
              site can read them;
            </li>
            <li>
              we read your subscriber count and the views of your recent long
              videos (not Shorts) for your audience check, and the figures of
              the YouTube videos you submit as proof of work on a hire, when
              and how we do for TikTok above. A video counts only if it is on
              the channel you connected;
            </li>
            <li>
              who can see the figures is as for TikTok above;
            </li>
            <li>
              you can disconnect at any time from your profile, and we then
              delete the tokens. You can also remove our access at
              myaccount.google.com/permissions. Figures we have already read
              stay on record.
            </li>
          </ul>
          {/* Instagram: add this beside the lists above, or as its own list if
              only Instagram has launched. To confirm against Meta's current
              requirements before launch (platform terms, and whether the
              privacy notice needs wording of Meta's). */}
          <p className="mt-3">If you connect an Instagram account:</p>
          <ul className="mt-3">
            <li>
              only a professional (Business or Creator) Instagram account can
              connect. You sign in on Instagram’s own site and allow read-only
              access. We read your username, your follower count if Instagram
              shares it and, for your Reels and the posts you submit on a hire,
              their views, likes, comments and shares (when Instagram gives
              them). We never read messages, stories or demographics, and we
              can’t post, edit or delete anything;
            </li>
            <li>
              we keep the sign-in token Instagram gives us so we can keep
              reading those figures. It is stored encrypted, and no one using
              the site can read it. It lasts about 60 days and is renewed when
              we read your account; if it lapses you connect again;
            </li>
            <li>
              we read your follower count and the views of your recent Reels
              for your audience check, and the figures of the Instagram posts
              you submit as proof of work on a hire, when and how we do for
              TikTok above. A post counts only if it is on the account you
              connected;
            </li>
            <li>
              who can see the figures is as for TikTok above;
            </li>
            <li>
              you can disconnect at any time from your profile, and we then
              delete the token. You can also remove our access in your
              Instagram settings. Figures we have already read stay on record.
            </li>
          </ul>
          {/* TO CONFIRM before launch: Google's API Services User Data Policy
              requires the privacy notice to say that the use of information
              received from Google APIs adheres to the Google API Services User
              Data Policy, including the Limited Use requirements. Take the
              exact wording and link from Google's current policy page; it is
              not written here on purpose. */}
        </section>
```

## Terms section (JSX, after "Creator Hub and Hype")

```tsx
        <section>
          <h2>Connected accounts</h2>
          <ul>
            <li>
              A creator can connect their TikTok account, YouTube channel or
              Instagram professional account so we can read their follower or
              subscriber count and the views, likes and comments (and, for
              TikTok and Instagram, shares) of their public videos, posts or
              Reels. It is optional and read-only. You can only connect your
              own account, and only the handle on your profile. If it matches,
              connecting also verifies the handle.
            </li>
            <li>
              Figures read from a connected account are labelled as such,
              including to businesses. They are the figures TikTok, YouTube or
              Instagram gives us at the time we read them, and a count a channel hides is
              shown as not shared. We don’t guarantee that TikTok, YouTube or
              Instagram will be available, or that a connection keeps working: if it
              stops, you may need to connect again.
            </li>
            <li>
              You can disconnect at any time, and we then delete the sign-in
              tokens. Figures we have already read stay on record. TikTok’s,
              Google’s and Meta’s own terms apply to your accounts there. YouTube figures
              are read through YouTube API Services, so the YouTube Terms of
              Service and Google’s Privacy Policy also apply (TO CONFIRM
              against Google’s current requirements before launch).
            </li>
          </ul>
        </section>
```
