-- Hire ratings: the rated person's reply and report, and an admin's hiding
-- (design: docs/superpowers/specs/2026-11-28-hire-ratings-design.md §4.5).
--
-- Invariants this migration protects:
--   1. Only the rated person replies to or reports a rating, and only once it
--      is revealed and not hidden. Anything else (no such rating, the rater,
--      a third party, an unrevealed or hidden rating) gets the same "no such
--      rating" answer, so the call reveals nothing about a rating the caller
--      can't see.
--   2. One reply per rating (a column on the rating). The first reply sets
--      replied_at; an edit changes only the words, so the 7 days to change it
--      run from the first reply, then it is fixed.
--   3. Replies with contact details are refused (not a strike). Blocks,
--      strikes and suspension don't stop replying.
--   4. One open report per rating and reporter, written only by
--      report_rating(); nobody reads or writes rating_reports directly.
--   5. Only admins hide and unhide, each with a written reason recorded in
--      moderation_events against the rating's author. Hiding resolves the
--      rating's open reports. The rating's row is locked first by every
--      function here, so a reply, a report and a hiding can't cross.

-- moderation_events: rating decisions carry reasons of up to 500 characters
-- -----------------------------------------------------------------------------------
-- The other decisions keep their 2 to 200 (20261110100000).
alter table public.moderation_events drop constraint moderation_events_decision_check;
alter table public.moderation_events add constraint moderation_events_decision_check check (
  kind = 'strike'
  or (reason is not null and reason = btrim(reason) and (
        char_length(reason) between 2 and 200
        or (kind in ('rating_hidden', 'rating_unhidden') and char_length(reason) between 3 and 500)
      ))
);

-- The rateable rule ------------------------------------------------------------------
-- Latest from 20261205100000_hire_ratings, unchanged but for this note:
-- hire_rating_state() gives an admin closes_at by asking this rule for the
-- business, so none of its refusals may depend on which side asks.
create or replace function public.hire_rateable(engagement uuid, person uuid)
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

-- Replies ------------------------------------------------------------------------------
create function public.reply_to_rating(rating uuid, body text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  clean_body text := btrim(body, E' \t\r\n');
  r public.hire_ratings;
begin
  if clean_body is null or char_length(clean_body) not between 1 and 500 then
    raise exception 'a reply is 1 to 500 characters' using errcode = '22023';
  end if;

  select * into r from public.hire_ratings h where h.id = rating for update;
  if not found or r.rated_id is distinct from me or r.hidden_at is not null
     or not public.hire_rating_revealed(r.engagement_id) then
    raise exception 'no such rating to reply to' using errcode = 'P0002';
  end if;
  if r.replied_at is not null and now() >= r.replied_at + interval '7 days' then
    raise exception 'reply_closed' using errcode = 'P0001';
  end if;
  if public.contact_detail_kind(clean_body) is not null then
    raise exception 'rating_contact_details' using errcode = 'P0001';
  end if;

  update public.hire_ratings h
     set reply = clean_body, replied_at = coalesce(h.replied_at, now())
   where h.id = rating;
end;
$$;

-- Reports ------------------------------------------------------------------------------
create type public.rating_report_reason as enum ('abusive', 'untrue', 'contact_details', 'other');

create table public.rating_reports (
  id uuid primary key default gen_random_uuid(),
  rating_id uuid not null references public.hire_ratings (id) on delete cascade,
  reporter_id uuid not null references public.users (id),
  reason public.rating_report_reason not null,
  note text,
  created_at timestamptz not null default now(),
  resolved_by uuid references public.users (id),
  resolved_at timestamptz,

  constraint rating_reports_note_check check (
    note is null or (note = btrim(note, E' \t\r\n') and char_length(note) between 1 and 500)
  ),
  constraint rating_reports_resolved_check check ((resolved_at is null) = (resolved_by is null))
);

create unique index rating_reports_one_open
  on public.rating_reports (rating_id, reporter_id) where resolved_at is null;
create index rating_reports_open_idx
  on public.rating_reports (created_at) where resolved_at is null;

create function public.report_rating(rating uuid, reason public.rating_report_reason, note text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  clean_note text := nullif(btrim(report_rating.note, E' \t\r\n'), '');
  r public.hire_ratings;
  written uuid;
begin
  if report_rating.reason is null then
    raise exception 'a report needs a reason' using errcode = '22023';
  end if;
  if char_length(clean_note) > 500 then
    raise exception 'a note is 500 characters or fewer' using errcode = '22023';
  end if;

  select * into r from public.hire_ratings h where h.id = rating for update;
  if not found or r.rated_id is distinct from me or r.hidden_at is not null
     or not public.hire_rating_revealed(r.engagement_id) then
    raise exception 'no such rating to report' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.rating_reports rr
              where rr.rating_id = rating and rr.reporter_id = me and rr.resolved_at is null) then
    raise exception 'report_open' using errcode = 'P0001';
  end if;

  insert into public.rating_reports (rating_id, reporter_id, reason, note)
  values (rating, me, report_rating.reason, clean_note)
  returning id into written;
  return written;
end;
$$;

-- The admin's queue: open reports, oldest first, with the rating and both names.
create function public.list_rating_reports()
returns table (
  report_id uuid,
  reason public.rating_report_reason,
  note text,
  reported_at timestamptz,
  rating_id uuid,
  engagement_id uuid,
  stars smallint,
  comment text,
  reply text,
  rater_name text,
  rated_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins read rating reports' using errcode = '42501';
  end if;

  return query
    select rr.id, rr.reason, rr.note, rr.created_at, h.id, h.engagement_id, h.stars, h.comment, h.reply,
           coalesce(rater_b.business_name, rater_p.display_name),
           coalesce(rated_b.business_name, rated_p.display_name)
      from public.rating_reports rr
      join public.hire_ratings h on h.id = rr.rating_id
      left join public.business_profiles rater_b on rater_b.user_id = h.rater_id
      left join public.influencer_profiles rater_p on rater_p.user_id = h.rater_id
      left join public.business_profiles rated_b on rated_b.user_id = h.rated_id
      left join public.influencer_profiles rated_p on rated_p.user_id = h.rated_id
     where rr.resolved_at is null
     order by rr.created_at, rr.id;
end;
$$;

-- Hiding and unhiding ------------------------------------------------------------------
-- A hidden rating (with its reply) leaves every count, average and list but
-- the rated person's own (rating_voices, own_received_ratings()).
create function public.hide_rating(rating uuid, reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  admin_id uuid := public.current_user_id();
  clean_reason text := btrim(hide_rating.reason, E' \t\r\n');
  author uuid;
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins hide ratings' using errcode = '42501';
  end if;
  if clean_reason is null or char_length(clean_reason) not between 3 and 500 then
    raise exception 'give a reason of 3 to 500 characters' using errcode = '22023';
  end if;

  update public.hire_ratings h
     set hidden_at = now(), hidden_by = admin_id, hidden_reason = clean_reason
   where h.id = rating and h.hidden_at is null
  returning h.rater_id into author;
  if author is null then
    raise exception 'no such rating, or it is already hidden' using errcode = 'P0002';
  end if;

  update public.rating_reports rr
     set resolved_by = admin_id, resolved_at = now()
   where rr.rating_id = rating and rr.resolved_at is null;

  insert into public.moderation_events (user_id, kind, actor_id, reason)
  values (author, 'rating_hidden', admin_id, clean_reason);
end;
$$;

create function public.unhide_rating(rating uuid, reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  admin_id uuid := public.current_user_id();
  clean_reason text := btrim(unhide_rating.reason, E' \t\r\n');
  author uuid;
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins unhide ratings' using errcode = '42501';
  end if;
  if clean_reason is null or char_length(clean_reason) not between 3 and 500 then
    raise exception 'give a reason of 3 to 500 characters' using errcode = '22023';
  end if;

  update public.hire_ratings h
     set hidden_at = null, hidden_by = null, hidden_reason = null
   where h.id = rating and h.hidden_at is not null
  returning h.rater_id into author;
  if author is null then
    raise exception 'no such rating, or it isn''t hidden' using errcode = 'P0002';
  end if;

  insert into public.moderation_events (user_id, kind, actor_id, reason)
  values (author, 'rating_unhidden', admin_id, clean_reason);
end;
$$;

-- Grants -------------------------------------------------------------------------------
-- No policies: nobody reads or writes rating_reports directly.

alter table public.rating_reports enable row level security;
revoke all on table public.rating_reports from anon, authenticated, service_role;

revoke all on function public.reply_to_rating(uuid, text) from public, anon;
revoke all on function public.report_rating(uuid, public.rating_report_reason, text) from public, anon;
revoke all on function public.list_rating_reports() from public, anon;
revoke all on function public.hide_rating(uuid, text) from public, anon;
revoke all on function public.unhide_rating(uuid, text) from public, anon;
grant execute on function public.reply_to_rating(uuid, text) to authenticated;
grant execute on function public.report_rating(uuid, public.rating_report_reason, text) to authenticated;
grant execute on function public.list_rating_reports() to authenticated;
grant execute on function public.hide_rating(uuid, text) to authenticated;
grant execute on function public.unhide_rating(uuid, text) to authenticated;
