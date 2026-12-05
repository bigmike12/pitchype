-- Hire ratings, the reads: a summary and a list per rated person, what the
-- rated person sees of their own ratings, and the business's summary on
-- campaign cards (design: docs/superpowers/specs/2026-11-28-hire-ratings-design.md §4.4).
--
-- Invariants this migration protects:
--   1. One voice per rater: for a rated person, each rater counts once, by
--      their latest rating that is revealed and not hidden (rating_voices).
--      The count, the average and the lists all read that one view.
--   2. Under 3 raters nobody but the rated person sees stars or comments: no
--      average and an empty list (rating_summary() decides, the lists ask it).
--   3. No read returns an unrevealed rating to anyone. Hidden ratings are left
--      out everywhere, except that the rated person sees one listed as
--      hidden, without its comment.
--   4. Creator ratings are read by businesses and admins; business ratings by
--      creators, admins and that business. A list or summary only ever reads
--      ratings of a person with the role it is for, so a business's ratings
--      can't be read through the creator functions, or the other way round.
--   5. The closing time of a hire has one rule, hire_rating_closes_at(), which
--      the reveal rule and hire_rating_state() share.

-- When rating closes --------------------------------------------------------------
-- 14 days after the money settled; null while it hasn't.
create function public.hire_rating_closes_at(engagement uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select e.settled_at + interval '14 days' from public.engagements e where e.id = engagement
$$;

-- Latest from 20261205100000_hire_ratings; the time half now asks
-- hire_rating_closes_at().
create or replace function public.hire_rating_revealed(engagement uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from public.hire_ratings r where r.engagement_id = engagement) >= 2
      or coalesce(now() >= public.hire_rating_closes_at(engagement), false)
$$;

-- Latest from 20261205100000_hire_ratings. closes_at is given only while the
-- hire is open for rating (hire_rateable() answers null, which also means not
-- yet revealed); for an admin, while it is open for its parties.
create or replace function public.hire_rating_state(engagement uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  e public.engagements;
  revealed boolean;
  refusal text;
  closes_at timestamptz;
  other uuid;
begin
  select * into e from public.engagements where id = engagement;
  if not found then
    raise exception 'not_party' using errcode = 'P0001';
  end if;

  revealed := public.hire_rating_revealed(engagement);

  if public.current_user_role() = 'admin' then
    -- The rateable rule doesn't depend on the side, so the business stands in.
    if public.hire_rateable(engagement, e.business_id) is null then
      closes_at := public.hire_rating_closes_at(engagement);
    end if;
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

  refusal := public.hire_rateable(engagement, me);
  if refusal is null then
    closes_at := public.hire_rating_closes_at(engagement);
  end if;

  return jsonb_build_object(
    'rateable', refusal is null,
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

-- One voice per rater ---------------------------------------------------------------
-- For each rated person and rater, the rater's latest rating that is revealed
-- and not hidden. A newer rating still hidden by the double-blind, or hidden by
-- an admin, leaves the older visible one as the voice.
create view public.rating_voices
with (security_invoker = true)
as
select distinct on (r.rated_id, r.rater_id)
       r.id, r.engagement_id, r.rater_id, r.rated_id, r.rater_role, r.stars, r.comment, r.reply, r.created_at
  from public.hire_ratings r
 where r.hidden_at is null
   and public.hire_rating_revealed(r.engagement_id)
 order by r.rated_id, r.rater_id, r.created_at desc, r.id desc;

-- A rated person's raters and average: the mean of the voices to one decimal,
-- and no average under 3 raters.
create function public.rating_summary(rated uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'raters', count(*)::integer,
    'average', case when count(*) >= 3 then round(avg(v.stars), 1)::numeric(2, 1) end
  )
    from public.rating_voices v
   where v.rated_id = rated
$$;

-- Creator ratings, for businesses and admins ---------------------------------------
-- One row per creator among the ids given (anyone else is left out), for the
-- directory and applications.
create function public.creator_rating_summaries(creators uuid[])
returns table (user_id uuid, raters integer, average numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.viewer_sees_creator_details() then
    raise exception 'creator ratings are for businesses' using errcode = '42501';
  end if;

  return query
    select u.id, (s.summary ->> 'raters')::integer, (s.summary ->> 'average')::numeric
      from public.users u
     cross join lateral public.rating_summary(u.id) as s (summary)
     where u.id = any (creators) and u.role = 'influencer';
end;
$$;

-- Each business's latest visible rating of the creator, newest first; empty
-- under 3 raters.
create function public.list_creator_ratings(creator uuid)
returns table (rating_id uuid, stars smallint, comment text, rater_name text, rated_month date, reply text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.viewer_sees_creator_details() then
    raise exception 'creator ratings are for businesses' using errcode = '42501';
  end if;

  return query
    select v.id, v.stars, v.comment, b.business_name,
           date_trunc('month', timezone('Africa/Lagos', v.created_at))::date, v.reply
      from public.rating_voices v
      join public.users u on u.id = v.rated_id and u.role = 'influencer'
      left join public.business_profiles b on b.user_id = v.rater_id
     where v.rated_id = creator
       and (public.rating_summary(creator) ->> 'raters')::integer >= 3
     order by v.created_at desc, v.id desc;
end;
$$;

-- Business ratings, for creators, admins and that business ----------------------------
create function public.list_business_ratings(business uuid)
returns table (rating_id uuid, stars smallint, comment text, rater_name text, rated_month date, reply text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() is distinct from 'influencer'
     and public.current_user_role() is distinct from 'admin'
     and public.current_user_id() is distinct from business then
    raise exception 'business ratings are for creators' using errcode = '42501';
  end if;

  return query
    select v.id, v.stars, v.comment, p.display_name,
           date_trunc('month', timezone('Africa/Lagos', v.created_at))::date, v.reply
      from public.rating_voices v
      join public.users u on u.id = v.rated_id and u.role = 'business'
      left join public.influencer_profiles p on p.user_id = v.rater_id
     where v.rated_id = business
       and (public.rating_summary(business) ->> 'raters')::integer >= 3
     order by v.created_at desc, v.id desc;
end;
$$;

-- What the rated person sees -------------------------------------------------------
-- Every revealed rating the caller received, from the first one and not one
-- per rater, newest first. A hidden one is listed as hidden, without its
-- comment. reply_editable: a reply can be written now (none yet, or within 7
-- days of the first reply) and the rating isn't hidden.
create function public.own_received_ratings()
returns table (
  rating_id uuid,
  engagement_id uuid,
  stars smallint,
  comment text,
  rater_name text,
  rated_month date,
  reply text,
  replied_at timestamptz,
  reply_editable boolean,
  hidden boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.engagement_id, r.stars,
         case when r.hidden_at is null then r.comment end,
         case when r.rater_role = 'business' then b.business_name else p.display_name end,
         date_trunc('month', timezone('Africa/Lagos', r.created_at))::date,
         r.reply, r.replied_at,
         r.hidden_at is null and (r.replied_at is null or now() < r.replied_at + interval '7 days'),
         r.hidden_at is not null
    from public.hire_ratings r
    left join public.business_profiles b on b.user_id = r.rater_id
    left join public.influencer_profiles p on p.user_id = r.rater_id
   where r.rated_id = public.current_user_id()
     and public.hire_rating_revealed(r.engagement_id)
   order by r.created_at desc, r.id desc
$$;

-- Campaign cards -------------------------------------------------------------------
-- Latest from 20261204100400_campaign_views_fit_only, plus business_rating for
-- creators, admins and the owner (JSON null for anyone else).
create or replace function public.campaign_card(k public.campaigns, viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', k.id,
    'title', k.title,
    'status', k.status,
    'business_name', b.business_name,
    'business_city', b.city,
    'business_state', b.state,
    'business_rating', case
      when public.current_user_role() in ('influencer', 'admin') or viewer = k.business_id
        then public.rating_summary(k.business_id)
    end,
    'niches', k.niches,
    'states', k.states,
    'verified_only', k.verified_only,
    'views_fit_only', k.views_fit_only,
    'payment_model', k.payment_model,
    'price_kobo', k.price_kobo,
    'cpc_kobo', k.cpc_kobo,
    'destination_host', public.destination_host(k.destination_url),
    'utm_tags', k.utm_tags,
    'blocked_channels', to_jsonb(k.blocked_channels),
    'places', k.places,
    'places_taken', public.held_places(k.id),
    'applications_close_on', k.applications_close_on,
    'post_from', k.post_from,
    'deliver_by', k.deliver_by,
    'ends_on', k.ends_on,
    'checkpoints_enabled', k.checkpoints_enabled,
    'checkpoint_interval_days', k.checkpoint_interval_days,
    'checkpoint_evidence', coalesce(to_jsonb(k.checkpoint_evidence), '[]'::jsonb),
    'checkpoint_dates', (
      select coalesce(jsonb_agg(cc.due_on order by cc.seq), '[]'::jsonb)
        from public.campaign_checkpoints cc where cc.campaign_id = k.id
    ),
    'final_requirements', to_jsonb(k.final_requirements),
    'published_at', k.published_at,
    'platforms', (
      select coalesce(jsonb_agg(jsonb_build_object('platform', p.platform, 'min_followers', p.min_followers)
                                order by p.platform), '[]'::jsonb)
        from public.campaign_platforms p where p.campaign_id = k.id
    ),
    'deliverables', (
      select coalesce(jsonb_agg(jsonb_build_object('platform', d.platform, 'kind', d.kind, 'quantity', d.quantity)
                                order by d.position), '[]'::jsonb)
        from public.campaign_deliverables d where d.campaign_id = k.id
    ),
    'problems', case
      when public.current_user_role() = 'influencer' then public.campaign_problems(k.id, viewer)
      else '[]'::jsonb
    end
  )
  from public.business_profiles b
  where b.user_id = k.business_id
$$;

-- Grants ------------------------------------------------------------------------------

revoke all on table public.rating_voices from public, anon, authenticated, service_role;

revoke all on function public.hire_rating_closes_at(uuid) from public, anon, authenticated;
revoke all on function public.rating_summary(uuid) from public, anon, authenticated;
revoke all on function public.creator_rating_summaries(uuid[]) from public, anon;
revoke all on function public.list_creator_ratings(uuid) from public, anon;
revoke all on function public.list_business_ratings(uuid) from public, anon;
revoke all on function public.own_received_ratings() from public, anon;
grant execute on function public.creator_rating_summaries(uuid[]) to authenticated;
grant execute on function public.list_creator_ratings(uuid) to authenticated;
grant execute on function public.list_business_ratings(uuid) to authenticated;
grant execute on function public.own_received_ratings() to authenticated;
