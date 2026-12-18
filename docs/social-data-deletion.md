# Deleting a creator's social data on request

For: whoever answers `hello@pitchype.com` when a creator asks us to delete what we hold from TikTok, YouTube or Instagram, or to delete their account. Background: `docs/app-review-audit.md` §3. Google's deadline is 7 calendar days from the request; do it sooner.

Account deletion itself (profile, user, sign-in) is **not built**. This runbook removes the connected-account data only.

## What we hold

| Kept in | What | Deleted by |
|---|---|---|
| `social_connections` | Sealed tokens, the platform's account id, the handle | disconnect, or this runbook |
| `audience_checks` | Follower count and view counts of recent posts | `purge_social_figures()` |
| `post_metric_snapshots` | Views, likes, comments, shares of posts the creator submitted on hires | `purge_social_figures()` |

Hire records, the ledger, the verified-handle badge and notifications are not touched.

## Steps

1. **Check the person.** The request must come from the email on the account, or from the signed-in account. If in doubt, reply asking them to send it from the account's email.
2. **Ask them to disconnect first** (Profile, Platforms tab). That revokes access at TikTok and YouTube and deletes the tokens. For Instagram, also ask them to remove Pitchype under Instagram's settings for apps and websites: Meta has no revoke call we use. If they can't, continue; the tokens are still deleted below.
3. **Find the user id** (Supabase SQL editor): `select id from public.users where email = '<their email>';`
4. **Purge the figures** (service role or the SQL editor):
   `select * from public.purge_social_figures('<user id>', null, 'creator asked', null);`
   Pass a platform (`'youtube'`, `'tiktok'`, `'instagram'`) instead of `null` to delete just that one. The answer is the number of checks and post figures deleted. The function writes one `moderation_events` row (`social_data_purged`, the reason and the counts, no figures); keep the email thread beside it.
5. **Delete any connection left**, per platform:
   `select public.delete_social_connection('<user id>', 'tiktok');` (and `'youtube'`, `'instagram'`). Deleting a YouTube connection also purges YouTube's figures.
6. **Reply to the person** saying what was deleted and what stays (hire and payment records we are required to keep, and the verified badge).

## Notes

- A hire that is still running will not be re-read once the connection is gone.
- Creators can reconnect later; nothing is read until they do.
- If the request is for the whole account, tell them account deletion is not available yet and what you have deleted. Do not delete the profile by hand without the owner: hires and money records reference it.
