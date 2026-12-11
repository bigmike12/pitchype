# Connected accounts text for the terms and privacy pages

Removed from the live pages on 2026-12-11 because TikTok connect isn't live
yet (it is built, and hidden until `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`
and `SOCIAL_TOKEN_KEY` are set and TikTok's app review passes). Put it back
when it launches, and check each line against what the product does then.

Also restore these small edits when it launches:

- Privacy, "verification and audience checks" bullet: "recorded by an admin
  or read from a connected account (see “Connected accounts” below)".
- Privacy, "Who handles it": add "TikTok, only if you connect your account".
- Privacy, "Your choices": "and disconnect a connected account".
- Terms, "Follower counts, verification and audience checks": "or they were
  read from a connected account", and "by an admin or from a connected
  account".

## Privacy notice section (JSX, after "Creator Hub visits"/the cookies text)

```tsx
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
```

## Terms section (JSX, after "Creator Hub and Hype")

```tsx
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
```
