-- Hire ratings: the admin's tools and the rated person's own summary
-- (design: docs/superpowers/specs/2026-11-28-hire-ratings-design.md §4.4, §4.5).
--
-- Invariants this migration protects:
--   1. Only admins read the report queue, dismiss a report or list hidden
--      ratings; anyone else gets 42501.
--   2. Dismissing resolves one open report and changes nothing else: the
--      rating stays visible, nobody is told. A report that isn't open answers
--      P0002, so a second dismissal (or one crossing a hiding) is refused
--      rather than silently rewriting who resolved it.
--   3. Only a revealed rating can be hidden (P0001 rating_not_revealed).
--      Admins act on reports, and only revealed ratings can be reported;
--      before the reveal its author can still change or delete it, and a
--      rating hidden then would never be announced at the reveal.
--   4. The rated person reads their own summary under the same rules as
--      everyone else (one voice per rater, no average under 3 raters).
--   5. run_rating_reveals() finds the ratings not yet announced through a
--      partial index rather than reading every rating.

-- Reports carry the dismissing admin's note ------------------------------------------
alter table public.rating_reports add column resolution_note text;
alter table public.rating_reports add constraint rating_reports_resolution_note_check check (
  resolution_note is null
  or (resolved_at is not null and resolution_note = btrim(resolution_note, E' \t\r\n')
      and char_length(resolution_note) between 1 and 500)
);

-- The daily reveal step reads only ratings not yet announced.
create index hire_ratings_reveal_pending_idx
  on public.hire_ratings (engagement_id) where reveal_notified_at is null;

-- The admin's queue ---------------------------------------------------------------------
-- Latest from 20261205100300; adds the reporter, both people's ids, the rated
-- person's role and any creator's profile slug, so the page can link to them.
-- The return type changes, so it is dropped and created again.
drop function public.list_rating_reports();

create function public.list_rating_reports()
returns table (
  report_id uuid,
  reason public.rating_report_reason,
  note text,
  reported_at timestamptz,
  reporter_id uuid,
  rating_id uuid,
  engagement_id uuid,
  stars smallint,
  comment text,
  reply text,
  rater_id uuid,
  rater_name text,
  rater_slug text,
  rated_id uuid,
  rated_role public.user_role,
  rated_name text,
  rated_slug text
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
    select rr.id, rr.reason, rr.note, rr.created_at, rr.reporter_id,
           h.id, h.engagement_id, h.stars, h.comment, h.reply,
           h.rater_id, coalesce(rater_b.business_name, rater_p.display_name), rater_p.slug,
           h.rated_id, rated_u.role, coalesce(rated_b.business_name, rated_p.display_name), rated_p.slug
      from public.rating_reports rr
      join public.hire_ratings h on h.id = rr.rating_id
      join public.users rated_u on rated_u.id = h.rated_id
      left join public.business_profiles rater_b on rater_b.user_id = h.rater_id
      left join public.influencer_profiles rater_p on rater_p.user_id = h.rater_id
      left join public.business_profiles rated_b on rated_b.user_id = h.rated_id
      left join public.influencer_profiles rated_p on rated_p.user_id = h.rated_id
     where rr.resolved_at is null
     order by rr.created_at, rr.id;
end;
$$;

-- Dismissing a report ---------------------------------------------------------------------
create function public.dismiss_rating_report(report uuid, note text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  admin_id uuid := public.current_user_id();
  clean_note text := nullif(btrim(dismiss_rating_report.note, E' \t\r\n'), '');
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins dismiss rating reports' using errcode = '42501';
  end if;
  if char_length(clean_note) > 500 then
    raise exception 'a note is 500 characters or fewer' using errcode = '22023';
  end if;

  update public.rating_reports rr
     set resolved_by = admin_id, resolved_at = now(), resolution_note = clean_note
   where rr.id = report and rr.resolved_at is null;
  if not found then
    raise exception 'no such open report' using errcode = 'P0002';
  end if;
end;
$$;

-- Recently hidden ratings ------------------------------------------------------------------
-- Newest hiding first, a page at a time, so an admin can find one to unhide.
create function public.list_hidden_ratings(page_size integer default 50, page_offset integer default 0)
returns table (
  rating_id uuid,
  engagement_id uuid,
  stars smallint,
  comment text,
  reply text,
  hidden_at timestamptz,
  hidden_reason text,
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
    raise exception 'only admins read hidden ratings' using errcode = '42501';
  end if;
  if page_size is null or page_size not between 1 and 200 or page_offset is null or page_offset < 0 then
    raise exception 'a page is 1 to 200 rows from a non-negative offset' using errcode = '22023';
  end if;

  return query
    select h.id, h.engagement_id, h.stars, h.comment, h.reply, h.hidden_at, h.hidden_reason,
           public.display_name_of(h.rater_id), public.display_name_of(h.rated_id)
      from public.hire_ratings h
     where h.hidden_at is not null
     order by h.hidden_at desc, h.id desc
     limit page_size offset page_offset;
end;
$$;

-- Hiding ---------------------------------------------------------------------------------------
-- Latest from 20261205100500; now refuses a rating that isn't revealed yet
-- (invariant 3). The rating's row is locked first, as in reply_to_rating()
-- and report_rating(). Notices unchanged: both people, with the reason.
create or replace function public.hide_rating(rating uuid, reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  admin_id uuid := public.current_user_id();
  clean_reason text := btrim(hide_rating.reason, E' \t\r\n');
  r public.hire_ratings;
  facts jsonb;
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins hide ratings' using errcode = '42501';
  end if;
  if clean_reason is null or char_length(clean_reason) not between 3 and 500 then
    raise exception 'give a reason of 3 to 500 characters' using errcode = '22023';
  end if;

  select * into r from public.hire_ratings h where h.id = rating for update;
  if not found or r.hidden_at is not null then
    raise exception 'no such rating, or it is already hidden' using errcode = 'P0002';
  end if;
  if not public.hire_rating_revealed(r.engagement_id) then
    raise exception 'rating_not_revealed' using errcode = 'P0001';
  end if;

  update public.hire_ratings h
     set hidden_at = now(), hidden_by = admin_id, hidden_reason = clean_reason
   where h.id = rating;

  update public.rating_reports rr
     set resolved_by = admin_id, resolved_at = now()
   where rr.rating_id = rating and rr.resolved_at is null;

  insert into public.moderation_events (user_id, kind, actor_id, reason)
  values (r.rater_id, 'rating_hidden', admin_id, clean_reason);

  facts := jsonb_build_object('engagement_id', r.engagement_id, 'reason', clean_reason);
  perform public.notify(r.rater_id, 'rating_hidden', facts);
  perform public.notify(r.rated_id, 'rating_hidden', facts);
end;
$$;

-- The rated person's own summary -------------------------------------------------------------
-- The same rule as everyone else's view (rating_summary()); for the /ratings page.
create function public.own_rating_summary()
returns table (raters integer, average numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select (s.summary ->> 'raters')::integer, (s.summary ->> 'average')::numeric
    from public.rating_summary(public.current_user_id()) as s (summary)
$$;

-- Grants ---------------------------------------------------------------------------------------
-- list_rating_reports() was dropped, so its grants are restated; the rest are new
-- or replaced (hide_rating keeps its grants; restated so this file reads on its own).

revoke all on function public.list_rating_reports() from public, anon;
revoke all on function public.dismiss_rating_report(uuid, text) from public, anon;
revoke all on function public.list_hidden_ratings(integer, integer) from public, anon;
revoke all on function public.hide_rating(uuid, text) from public, anon;
revoke all on function public.own_rating_summary() from public, anon;
grant execute on function public.list_rating_reports() to authenticated;
grant execute on function public.dismiss_rating_report(uuid, text) to authenticated;
grant execute on function public.list_hidden_ratings(integer, integer) to authenticated;
grant execute on function public.hide_rating(uuid, text) to authenticated;
grant execute on function public.own_rating_summary() to authenticated;
