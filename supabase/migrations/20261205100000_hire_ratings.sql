-- Hire ratings: after a started hire settles, the business and the creator
-- each rate the other, 1–5 stars and an optional comment, double-blind until
-- both have rated or 14 days have passed
-- (design: docs/superpowers/specs/2026-11-28-hire-ratings-design.md).
--
-- Invariants this migration protects:
--   1. The rateable rule lives in hire_rateable() and the reveal rule in
--      hire_rating_revealed(); everything else asks them.
--   2. A hire is rateable only when work started and its money settled, on
--      or after the ratings launch (ratings_launch, the time this migration
--      ran), so nobody is asked about old jobs.
--   3. Each party has at most one rating per hire, written only by
--      rate_hire(). It can be changed or deleted until the reveal and is
--      fixed after it; rating closes at the reveal, so nobody rates after
--      reading the other side's rating.
--   4. Before the reveal only the author and an admin can read a rating. No
--      role reads or writes the tables directly; reads go through functions.
--   5. Comments with contact details are refused (not a strike). Blocks,
--      strikes and suspension don't stop rating: a rating is about a job that
--      already happened.

-- When ratings launched ---------------------------------------------------------

create table public.ratings_launch (
  id boolean primary key default true check (id),
  launched_at timestamptz not null default now()
);

insert into public.ratings_launch default values;

-- Ratings -------------------------------------------------------------------------

create table public.hire_ratings (
  id uuid primary key default gen_random_uuid(),
  engagement_id uuid not null references public.engagements (id) on delete cascade,
  rater_id uuid not null references public.users (id),
  rated_id uuid not null references public.users (id),
  -- The rater's side of the hire.
  rater_role public.user_role not null,
  stars smallint not null,
  comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The rated person's one reply, and an admin's hiding (their functions come later).
  reply text,
  replied_at timestamptz,
  hidden_at timestamptz,
  hidden_by uuid references public.users (id),
  hidden_reason text,
  -- When the rated person was told it is visible (by the reveal notice, which comes later).
  reveal_notified_at timestamptz,

  constraint hire_ratings_one_per_side unique (engagement_id, rater_id),
  constraint hire_ratings_not_self check (rater_id <> rated_id),
  constraint hire_ratings_rater_role_check check (rater_role in ('business', 'influencer')),
  constraint hire_ratings_stars_check check (stars between 1 and 5),
  constraint hire_ratings_comment_check check (
    comment is null or (comment = btrim(comment, E' \t\r\n') and char_length(comment) between 1 and 500)
  ),
  constraint hire_ratings_reply_check check (
    (reply is null and replied_at is null)
    or (reply = btrim(reply, E' \t\r\n') and char_length(reply) between 1 and 500 and replied_at is not null)
  ),
  constraint hire_ratings_hidden_check check (
    (hidden_at is null and hidden_by is null and hidden_reason is null)
    or (hidden_at is not null and hidden_by is not null and hidden_reason is not null)
  )
);

create index hire_ratings_rated_idx on public.hire_ratings (rated_id);

-- The reveal rule ----------------------------------------------------------------
-- Both sides have rated, or 14 days have passed since the money settled.
-- Computed on read; nothing is scheduled for the visibility itself.
create function public.hire_rating_revealed(engagement uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from public.hire_ratings r where r.engagement_id = engagement) >= 2
      or coalesce((select now() >= e.settled_at + interval '14 days'
                     from public.engagements e where e.id = engagement), false)
$$;

-- The rateable rule ----------------------------------------------------------------
-- Null when the person may rate the hire now, else the refusal code. A hire
-- that doesn't exist reads as not_party, so it reveals nothing.
create function public.hire_rateable(engagement uuid, person uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.engagements;
  launched timestamptz;
begin
  select * into e from public.engagements where id = engagement;
  if not found or person is null or person not in (e.business_id, e.creator_id) then
    return 'not_party';
  end if;

  -- No launch row means nothing is rateable, rather than everything.
  select coalesce(max(l.launched_at), 'infinity') into launched from public.ratings_launch l;
  if e.started_at is null or e.settled_at is null or e.settled_at < launched then
    return 'not_rateable';
  end if;

  if public.hire_rating_revealed(engagement) then
    return 'rating_closed';
  end if;
  return null;
end;
$$;

-- Rating a hire -------------------------------------------------------------------
-- The caller rates the other side, or changes their rating before the
-- reveal. The hire's row is locked so a change can't slip in after the other
-- side's rating revealed both.
create function public.rate_hire(engagement uuid, stars integer, comment text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  clean_comment text := nullif(btrim(rate_hire.comment, E' \t\r\n'), '');
  e public.engagements;
  refusal text;
  written uuid;
begin
  if rate_hire.stars is null or rate_hire.stars not between 1 and 5 then
    raise exception 'stars must be 1 to 5' using errcode = '22023';
  end if;
  if char_length(clean_comment) > 500 then
    raise exception 'comment must be 500 characters or fewer' using errcode = '22023';
  end if;

  select * into e from public.engagements
   where id = engagement and me in (business_id, creator_id)
     for no key update;

  refusal := public.hire_rateable(engagement, me);
  if refusal is not null then
    raise exception '%', refusal using errcode = 'P0001';
  end if;

  if clean_comment is not null and public.contact_detail_kind(clean_comment) is not null then
    raise exception 'rating_contact_details' using errcode = 'P0001';
  end if;

  insert into public.hire_ratings (engagement_id, rater_id, rated_id, rater_role, stars, comment)
  values (
    engagement, me,
    case when me = e.business_id then e.creator_id else e.business_id end,
    case when me = e.business_id then 'business' else 'influencer' end::public.user_role,
    rate_hire.stars, clean_comment
  )
  on conflict (engagement_id, rater_id) do update
    set stars = excluded.stars, comment = excluded.comment, updated_at = now()
  returning id into written;

  return written;
end;
$$;

-- Deleting one's own rating before the reveal ----------------------------------------
create function public.delete_hire_rating(engagement uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  refusal text;
begin
  perform 1 from public.engagements
   where id = engagement and me in (business_id, creator_id)
     for no key update;

  refusal := public.hire_rateable(engagement, me);
  if refusal is not null then
    raise exception '%', refusal using errcode = 'P0001';
  end if;

  delete from public.hire_ratings r where r.engagement_id = engagement and r.rater_id = me;
end;
$$;

-- What a party sees of a hire's ratings ----------------------------------------------
-- A party gets their own rating and, once revealed and not hidden, the other
-- side's (with their own reply to it). An admin gets both sides, hidden or
-- not, before or after the reveal.
create function public.hire_rating_state(engagement uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  e public.engagements;
  launched timestamptz;
  revealed boolean;
  closes_at timestamptz;
  other uuid;
begin
  select * into e from public.engagements where id = engagement;
  if not found then
    raise exception 'not_party' using errcode = 'P0001';
  end if;

  select coalesce(max(l.launched_at), 'infinity') into launched from public.ratings_launch l;
  if e.started_at is not null and e.settled_at is not null and e.settled_at >= launched then
    closes_at := e.settled_at + interval '14 days';
  end if;
  revealed := public.hire_rating_revealed(engagement);

  if public.current_user_role() = 'admin' then
    return jsonb_build_object(
      'rateable', false,
      'closes_at', closes_at,
      'revealed', revealed,
      'business', (select jsonb_build_object('stars', r.stars, 'comment', r.comment, 'reply', r.reply,
                                             'hidden_at', r.hidden_at)
                     from public.hire_ratings r
                    where r.engagement_id = engagement and r.rater_id = e.business_id),
      'creator', (select jsonb_build_object('stars', r.stars, 'comment', r.comment, 'reply', r.reply,
                                            'hidden_at', r.hidden_at)
                    from public.hire_ratings r
                   where r.engagement_id = engagement and r.rater_id = e.creator_id)
    );
  end if;

  if me is null or me not in (e.business_id, e.creator_id) then
    raise exception 'not_party' using errcode = 'P0001';
  end if;
  other := case when me = e.business_id then e.creator_id else e.business_id end;

  return jsonb_build_object(
    'rateable', public.hire_rateable(engagement, me) is null,
    'closes_at', closes_at,
    'revealed', revealed,
    'mine', (select jsonb_build_object('stars', r.stars, 'comment', r.comment)
               from public.hire_ratings r
              where r.engagement_id = engagement and r.rater_id = me),
    'theirs', case when revealed then
                (select jsonb_build_object('stars', r.stars, 'comment', r.comment, 'reply', r.reply)
                   from public.hire_ratings r
                  where r.engagement_id = engagement and r.rater_id = other and r.hidden_at is null)
              end
  );
end;
$$;

-- Function grants -------------------------------------------------------------------

revoke all on function public.hire_rating_revealed(uuid) from public, anon, authenticated;
revoke all on function public.hire_rateable(uuid, uuid) from public, anon, authenticated;
revoke all on function public.rate_hire(uuid, integer, text) from public, anon;
revoke all on function public.delete_hire_rating(uuid) from public, anon;
revoke all on function public.hire_rating_state(uuid) from public, anon;
grant execute on function public.rate_hire(uuid, integer, text) to authenticated;
grant execute on function public.delete_hire_rating(uuid) to authenticated;
grant execute on function public.hire_rating_state(uuid) to authenticated;

-- Table grants and row level security -----------------------------------------------
-- No policies: nobody reads or writes these tables directly.

alter table public.ratings_launch enable row level security;
alter table public.hire_ratings enable row level security;

revoke all on table public.ratings_launch from anon, authenticated, service_role;
revoke all on table public.hire_ratings from anon, authenticated, service_role;
