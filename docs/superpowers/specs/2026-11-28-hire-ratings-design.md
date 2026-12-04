# Hire ratings: businesses and creators rate each other after a job

Status: design (2026-11-28). Owner decisions are marked **(owner)**;
everything else is a proposal made while designing and can be changed.
Builds on the audience check (`2026-11-27-audience-check-design.md`), which
listed ratings as a non-goal; the owner has since asked for them. To be
built on its own branch after the audience check.

## 1. Why

A business picking a creator, and a creator picking a campaign, can't learn
from other people's experience of working with them. Follower and view
figures (the audience check) say whether an audience is real; they don't say
whether the creator delivers on time, or whether the business reviews fairly
and pays without games. Ratings carry that experience forward.

The owner asked for businesses to rate creators after a concluded job, with
stars and an optional comment. Pitchype's rule that **both sides must win**
(CLAUDE.md §1) means creators rate businesses too **(owner)**, so creators
get something back for carrying the new risk of being rated.

**Success:** after a job ends, either side can leave 1–5 stars and an
optional comment in a few seconds; the other side's next counterparts can
see a fair summary; nobody can rate in retaliation, and nobody is defined by
one bad job.

## 2. Goals, non-goals, anti-goals

**Goals**
- Rate the other side of a finished hire: 1–5 stars, optional comment.
- Show a creator's ratings to businesses and admins, and a business's
  ratings to creators and admins.
- Hide both ratings on a hire until both have rated or 14 days have passed
  **(owner)**.
- Let the rated person reply once, and report a rating; admins can hide one.

**Non-goals**
- Public ratings (signed-out visitors, the public directory, share images,
  `llms.txt`, JSON-LD) **(owner: businesses and admins only, mirrored for
  business ratings)**.
- Sorting or filtering the directory or the campaign board by rating
  (keeps the directory's fairness rule; `docs/creator-directory-decisions.md`
  §5, layout).
- Rating categories (communication, quality, …), photos, helpful votes.
- Ratings affecting money, eligibility, strikes or the audience flag.

**Anti-goals (failure even if it works)**
- One bad job defining someone: no average or comments until **3** ratings
  **(owner)**.
- Retaliation: seeing the other side's rating before giving your own.
- Contact details in comments (the main leakage risk, CLAUDE.md §10).
- A rating used as leverage after the fact (e.g. "change your rating or I
  dispute"): ratings are only possible once the money has settled, and are
  fixed once revealed.
- One repeat customer filling a creator's profile (or one creator a
  business's): each counterpart counts once.

## 3. Approaches

- **A. One ratings table for both directions (chosen, owner).** At most two
  rows per hire, one per side. Reveal, averages, the comment check,
  reporting and hiding are written once.
- **B. A table per direction.** Each side reads simply on its own, but every
  rule is written twice and can drift; CLAUDE.md §2 warns against it.
- **Dropped: a generic "reviews of anything" system.** Nothing else needs
  rating today.

## 4. How it works

### 4.1 Which hires can be rated (owner)

A hire can be rated when **work started** (`engagements.started_at` is set)
**and its money has settled** (`settled_at` is set): accepted, auto-released,
split, refunded after a dispute, or refunded because the creator withdrew
after starting. A hire that never started (lapsed, cancelled before the
start) can't be rated: nothing happened to rate. Per-click hires count the
same way once settled.

**Rating closes at the reveal** (§4.3): each side can rate until both have
rated or 14 days after `settled_at`, whichever comes first (my call, after
the builder check: a longer window would let a late rater read the other
side's revealed rating first, which is the retaliation §2 rules out).

**Only hires that settle on or after the launch date can be rated** (my
call): the launch date is a constant in the rateable rule, so nobody gets a
flood of notices about old jobs the day this ships.

**Blocks, strikes and suspension don't stop rating or replying (owner).** A
rating is about a job that already happened; letting a block silence it
would let a business block a creator after a bad job to stop an honest
review. Comments stay contact-checked and reportable.

### 4.2 Giving a rating

- 1–5 whole stars, required; a comment, optional, 1–500 characters after
  trimming.
- Comments are refused if `contact_detail_kind()` finds contact details
  (the same check as chat, disputes and portfolio captions). A refusal here
  is **not** a strike (my call: it's a review box, not a conversation, and
  the refusal already stops the leak).
- **Editable until revealed, fixed after (owner).** While hidden, the rater
  can change the stars or comment, or delete it. Once revealed it is fixed;
  only an admin can hide it.
- Where: the business sees "Rate this creator" on the hire page
  (`/business/engagements/[id]`) once rateable, and the accept-work
  confirmation offers it; the creator sees "Rate this business" on the job
  page (`/jobs/[id]`). Both are optional and can be dismissed. One reminder
  notification each, when the hire becomes rateable (my call: one, not a
  series).

### 4.3 The reveal (double-blind, owner)

Both ratings on a hire stay hidden from everyone except their own author
(and admins) until **both sides have rated, or 14 days after `settled_at`**,
whichever comes first. Computed on read; nothing is scheduled for the
visibility itself. A rated person is told once at the reveal
(`rating_revealed`): by the second rating when both have rated, or by the
daily job for the 14-day case. The second rater isn't told about the rating
they just made visible by rating (my call: they acted).

### 4.4 What each side sees

- **Businesses and admins, on a creator:** the profile page (signed-in
  business view and `/business/creators/[slug]`) and applications show
  "★ 4.6 · 12 ratings", then revealed comments newest first, each with the
  business name and month ("Brightside Juice · Nov 2026"), and the
  creator's reply under it.
- **Creators and admins, on a business:** the campaign page and campaign
  cards on the board show "★ 4.4 · 7 ratings" for the business; the campaign
  page lists revealed comments with the creator's display name and month,
  and the business's reply.
- **One voice per counterpart (owner).** The average, the count and the
  3-rating minimum use one rating per rater: the latest revealed, visible
  rating each business gave that creator (or each creator gave that
  business). "12 ratings" means 12 different businesses. Others see only
  that latest comment from each rater; a repeat customer can't fill a
  profile alone.
- **Fewer than 3 different raters:** "Not enough ratings yet"; no stars and
  no comments, so a single rater can't be singled out (owner).
- **The rated person** sees every revealed rating and comment they
  received, from the first one, with their replies (so they can reply or
  report); their own average follows the same rules as above.
- Average: mean of each rater's latest revealed, visible stars, to one
  decimal. Ratings hidden by an admin are excluded everywhere.

### 4.5 Reply and report

- The rated person can post **one reply** per revealed rating, 1–500
  characters, contact-checked, editable for 7 days then fixed (my call).
- They can **report** a revealed rating (abusive, untrue, contact details,
  other; optional note). Reports go to an admin queue.
- An admin can **hide** a rating (with its reply) with a written reason,
  recorded in `moderation_events`; both people are told, with the reason.
  An admin can unhide, also with a reason.

### 4.6 Notifications

New kinds: `rating_requested` (to each side when the hire becomes
rateable), `rating_revealed` (to each rated person), `rating_reply` (to the
rater when the rated person replies), all in the switchable "applications"
email group; `rating_hidden` (to both, with the reason), emailed `always`
like other standing notices. Never to the person who acted.

## 5. Constraints

- CLAUDE.md §2: plain functions in `src/lib/db/ratings.ts`; every write
  through a `security definer` database function; no new dependencies.
- §5: the rateable rule and the reveal rule each live in one place, in the
  database.
- §7: RLS on the new tables, default deny; no direct writes; no path lets
  anyone but the author or an admin read an unrevealed or hidden rating.
- §8: notifications through the one `notifications` table and
  `describeNotification`, with email copy per kind.
- §4a: tokens and components only; stars drawn with Lucide icons; works at
  390px; skeletons for new loading sections.

## 6. Tests (what would hurt if it broke)

pgTAP: rateable only after start and settle, and only for hires settled on
or after launch; rating closes at the reveal; a block doesn't stop rating;
one rating per side per hire; a repeat counterpart counts once (latest) in
the average, count and minimum; editable while hidden, refused after the reveal; reveal
when both rated and at 14 days; neither the other side nor a third party
reads an unrevealed rating through any function; averages and counts exclude
hidden ratings and show nothing under 3; contact details refused; one reply,
7-day edit; report, admin hide and unhide with a reason; each notification
once, never to the actor. Node tests: star and average formatting, wording.

## 7. Left to the builder

Table and function names; component layout; whether the report queue is a
section on `/admin/reports` or its own page; how many comments show before
"Show all".

## 8. My calls, for the owner to check

- Rating closes at the reveal (14 days at most).
- Only hires settled on or after launch can be rated.
- The second rater isn't sent `rating_revealed`.
- A comment refused for contact details isn't a strike.
- One reminder notification per side.
- Replies editable for 7 days, then fixed.
- The rated person sees every revealed comment they received from the
  first one, while others see nothing until 3 different raters.
- Business ratings show on campaign pages and board cards.
