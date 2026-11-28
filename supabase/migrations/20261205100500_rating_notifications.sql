-- Hire rating notices (design: docs/superpowers/specs/2026-11-28-hire-ratings-design.md
-- §4.2, §4.3, §4.6; CLAUDE.md §8):
--
--   rating_requested  to both     a started hire settles on or after the launch
--   rating_revealed   to each rated person, once: by the second rating (only the
--                     first rater; the second just acted) or by the daily step
--                     when 14 days have passed
--   rating_reply      to the rater, on the rated person's first reply (not an edit)
--   rating_hidden     to both people on the hire, with the admin's reason
--
-- Invariants this migration protects:
--   1. Nobody is told about their own action: not the second rater, not the
--      replier, not the admin who hid a rating.
--   2. Each rated person is told once per rating: rate_hire() and
--      run_rating_reveals() both set hire_ratings.reveal_notified_at, and the
--      daily step only picks ratings where it is null, so it is safe to run
--      twice or late, or alongside a rating.
--   3. The rateable and reveal rules stay in hire_rateable() and
--      hire_rating_revealed(); the notices ask them.
--   4. A hidden rating is never announced as visible: it is marked as told
--      without a notice.
--
-- rate_hire(), reply_to_rating() and hide_rating() are replaced from their
-- latest definitions (20261205100000, 20261205100300), unchanged but for the
-- notices.

-- Asked to rate ----------------------------------------------------------------------
-- Fires once, when settled_at is first set. The hire must be rateable at that
-- moment (started, settled on or after the launch, not already revealed).
create function public.engagements_rating_requested()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.hire_rateable(new.id, new.business_id) is null then
    perform public.notify(new.business_id, 'rating_requested', jsonb_build_object(
      'engagement_id', new.id, 'role', 'business', 'name', public.display_name_of(new.creator_id)));
    perform public.notify(new.creator_id, 'rating_requested', jsonb_build_object(
      'engagement_id', new.id, 'role', 'influencer', 'name', public.display_name_of(new.business_id)));
  end if;
  return null;
end;
$$;

create trigger engagements_rating_requested
  after update of settled_at on public.engagements
  for each row
  when (old.settled_at is null and new.settled_at is not null)
  execute function public.engagements_rating_requested();

-- Rating a hire ----------------------------------------------------------------------
-- Latest from 20261205100000. hire_rateable() has just said the hire wasn't
-- revealed, so if it is revealed after this write, this rating revealed it:
-- the other side (the first rater, who receives this rating) is told, and
-- both ratings are marked as told so the daily step leaves them alone.
create or replace function public.rate_hire(engagement uuid, stars integer, comment text default null)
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
  rated uuid;
  visible boolean;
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
  returning id, rated_id, hidden_at is null into written, rated, visible;

  if public.hire_rating_revealed(engagement) then
    update public.hire_ratings h set reveal_notified_at = now()
     where h.engagement_id = engagement and h.reveal_notified_at is null;
    if visible then
      perform public.notify(rated, 'rating_revealed', jsonb_build_object('engagement_id', engagement));
    end if;
  end if;

  return written;
end;
$$;

-- The daily reveal step ----------------------------------------------------------------
-- Tells each rated person once that a rating they received is visible, for
-- hires revealed by time (one side never rated). Returns how many were told.
-- The update's row locks and its re-check of reveal_notified_at make a second
-- run, or one crossing a rating, a no-op for what was already marked.
create function public.run_rating_reveals()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r record;
  told integer := 0;
begin
  for r in
    update public.hire_ratings h
       set reveal_notified_at = now()
     where h.reveal_notified_at is null
       and public.hire_rating_revealed(h.engagement_id)
    returning h.engagement_id, h.rated_id, h.hidden_at
  loop
    if r.hidden_at is null then
      perform public.notify(r.rated_id, 'rating_revealed', jsonb_build_object('engagement_id', r.engagement_id));
      told := told + 1;
    end if;
  end loop;
  return told;
end;
$$;

-- Replies ------------------------------------------------------------------------------
-- Latest from 20261205100300; the rater is told about the first reply only.
create or replace function public.reply_to_rating(rating uuid, body text)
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

  if r.replied_at is null then
    perform public.notify(r.rater_id, 'rating_reply', jsonb_build_object(
      'engagement_id', r.engagement_id, 'name', public.display_name_of(me)));
  end if;
end;
$$;

-- Hiding -------------------------------------------------------------------------------
-- Latest from 20261205100300; both people on the hire are told, with the
-- reason. The admin isn't a party to the hire, so is never told.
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
  author uuid;
  rated uuid;
  hire uuid;
  facts jsonb;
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
  returning h.rater_id, h.rated_id, h.engagement_id into author, rated, hire;
  if author is null then
    raise exception 'no such rating, or it is already hidden' using errcode = 'P0002';
  end if;

  update public.rating_reports rr
     set resolved_by = admin_id, resolved_at = now()
   where rr.rating_id = rating and rr.resolved_at is null;

  insert into public.moderation_events (user_id, kind, actor_id, reason)
  values (author, 'rating_hidden', admin_id, clean_reason);

  facts := jsonb_build_object('engagement_id', hire, 'reason', clean_reason);
  perform public.notify(author, 'rating_hidden', facts);
  perform public.notify(rated, 'rating_hidden', facts);
end;
$$;

-- Grants -------------------------------------------------------------------------------
-- The replaced functions keep their grants (create or replace); restated here
-- so this file reads on its own.

revoke all on function public.engagements_rating_requested() from public, anon, authenticated;
revoke all on function public.run_rating_reveals() from public, anon, authenticated;
grant execute on function public.run_rating_reveals() to service_role;

revoke all on function public.rate_hire(uuid, integer, text) from public, anon;
revoke all on function public.reply_to_rating(uuid, text) from public, anon;
revoke all on function public.hide_rating(uuid, text) from public, anon;
grant execute on function public.rate_hire(uuid, integer, text) to authenticated;
grant execute on function public.reply_to_rating(uuid, text) to authenticated;
grant execute on function public.hide_rating(uuid, text) to authenticated;
