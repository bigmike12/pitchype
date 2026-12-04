-- Cut-offs and flag notices for audience checks (20261204095900; design:
-- docs/superpowers/specs/2026-11-27-audience-check-design.md §5.2, §5.7).
--
-- Invariants this migration protects:
--   1. Only an admin changes a platform's cut-off, through
--      set_audience_cutoff(), to a value from 1 to 10000 basis points or to
--      null (nothing on that platform is flagged).
--   2. Nobody is flagged silently: a creator is told when their flag on a
--      platform appears or clears, whether a check or a cut-off change did
--      it, and only then. A change that leaves the flag as it was tells
--      nobody.
--   3. Never the person who acted: the admin who made the change is never
--      told.
--   4. A check and a cut-off change on the same platform can't interleave:
--      the check takes the cut-off row for share and the change takes it for
--      update, so each sees the other's result and a flag that appears or
--      clears is told once.

alter type public.notification_kind add value 'audience_flagged';
alter type public.notification_kind add value 'audience_cleared';
-- Sent when a recheck a creator asked for is done (the recheck migration).
alter type public.notification_kind add value 'audience_recheck_done';

-- Writing a check, now telling the creator when their flag changes --------------
-- Same signature and checks as 20261204095900; the state before the check is
-- read from creator_audience, the state after from the new figures.

create or replace function public.write_audience_check(
  creator uuid,
  on_platform public.social_platform,
  follower_count integer,
  recent_views integer[],
  actor uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  verified_handle text;
  check_id uuid;
  cutoff_bps integer;
  state_before text;
  state_after text;
begin
  if follower_count is null or follower_count < 0 then
    raise exception 'follower count must be 0 or more' using errcode = '22023';
  end if;
  if recent_views is null
     or cardinality(recent_views) > 10
     or array_position(recent_views, null) is not null
     or not (0 <= all (recent_views))
  then
    raise exception 'enter up to 10 view counts, each 0 or more' using errcode = '22023';
  end if;

  select pl.handle into verified_handle
    from public.influencer_platforms pl
    join public.verification_requests v
      on v.user_id = pl.user_id
     and v.platform = pl.platform
     and v.handle = pl.handle
     and v.status = 'verified'
   where pl.user_id = creator and pl.platform = on_platform;
  if verified_handle is null then
    raise exception 'not_verified' using errcode = 'P0001';
  end if;

  -- Held until commit, so a cut-off change waits for this check (invariant 4).
  select c.min_views_bps into cutoff_bps
    from public.audience_cutoffs c
   where c.platform = on_platform
     for share;

  select a.state into state_before
    from public.creator_audience a
   where a.user_id = creator and a.platform = on_platform;

  insert into public.audience_checks
    (user_id, platform, handle, follower_count, recent_views, median_views, checked_by)
  values
    (creator, on_platform, verified_handle, follower_count, recent_views,
     public.median_views(recent_views), actor)
  returning id into check_id;

  state_after := public.audience_state(follower_count, recent_views, cutoff_bps);

  if creator is distinct from actor then
    if state_after = 'low_views' and state_before is distinct from 'low_views' then
      perform public.notify(
        creator,
        'audience_flagged',
        jsonb_build_object(
          'platform', on_platform,
          'median_views', public.median_views(recent_views),
          'follower_count', follower_count
        )
      );
    elsif state_before = 'low_views' and state_after <> 'low_views' then
      perform public.notify(creator, 'audience_cleared', jsonb_build_object('platform', on_platform));
    end if;
  end if;

  return check_id;
end;
$$;

-- Setting a cut-off -----------------------------------------------------------------

-- An admin sets the lowest median views, in basis points of followers, that
-- still fits on a platform, or null to flag nothing there. Every creator whose
-- flag on that platform appears or clears because of it is told.
create function public.set_audience_cutoff(
  on_platform public.social_platform,
  min_views_bps integer
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  admin_id uuid := public.current_user_id();
  old_bps integer;
  changed record;
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins set audience cut-offs' using errcode = '42501';
  end if;
  if on_platform is null then
    raise exception 'choose a platform' using errcode = '22023';
  end if;
  if set_audience_cutoff.min_views_bps is not null
     and set_audience_cutoff.min_views_bps not between 1 and 10000
  then
    raise exception 'a cut-off is from 1 to 10000 basis points' using errcode = '22023';
  end if;

  -- Every platform has a row from 20261204095900; a platform added to the
  -- enum later gets one here.
  insert into public.audience_cutoffs (platform) values (on_platform)
  on conflict (platform) do nothing;

  -- Held until commit, so checks on this platform wait (invariant 4).
  select c.min_views_bps into old_bps
    from public.audience_cutoffs c
   where c.platform = on_platform
     for update;

  update public.audience_cutoffs c
     set min_views_bps = set_audience_cutoff.min_views_bps,
         updated_by = admin_id,
         updated_at = now()
   where c.platform = on_platform;

  for changed in
    select a.user_id,
           ac.median_views,
           ac.follower_count,
           public.audience_state(ac.follower_count, ac.recent_views, old_bps) as state_before,
           public.audience_state(ac.follower_count, ac.recent_views, set_audience_cutoff.min_views_bps) as state_after
      from public.creator_audience a
      join public.audience_checks ac on ac.id = a.check_id
     where a.platform = on_platform
  loop
    continue when changed.user_id = admin_id;

    if changed.state_after = 'low_views' and changed.state_before <> 'low_views' then
      perform public.notify(
        changed.user_id,
        'audience_flagged',
        jsonb_build_object(
          'platform', on_platform,
          'median_views', changed.median_views,
          'follower_count', changed.follower_count
        )
      );
    elsif changed.state_before = 'low_views' and changed.state_after <> 'low_views' then
      perform public.notify(changed.user_id, 'audience_cleared', jsonb_build_object('platform', on_platform));
    end if;
  end loop;
end;
$$;

-- write_audience_check keeps no grant to any role (20261204095900); restate it.
revoke all on function public.write_audience_check(uuid, public.social_platform, integer, integer[], uuid)
  from public, anon, authenticated, service_role;

revoke all on function public.set_audience_cutoff(public.social_platform, integer) from public, anon;
grant execute on function public.set_audience_cutoff(public.social_platform, integer) to authenticated;
