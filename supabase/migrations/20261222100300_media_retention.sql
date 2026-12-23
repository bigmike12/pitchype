-- Deleting stored videos 90 days after the work ends (design
-- docs/superpowers/specs/2026-12-22-media-uploads-design.md).
--
-- Which videos: a creator's submission video (proof_files) 90 days after its hire
-- settled, and a campaign's brief video (campaign_files) 90 days after the
-- campaign ended. Never while a dispute on the hire is open. Banners, logos,
-- PDFs and screenshots never expire.
--
-- The daily job asks for what to warn (14 days before), then for what to delete,
-- deletes the objects, and calls mark_media_removed. Rules kept here:
--   - A video is deleted only after its owner was warned, and the warning is at
--     least a day old (so a late run never warns and deletes together).
--   - Each warning and each removal notice goes out once per person per hire or
--     campaign: the marking is the lock (a second call finds nothing left to mark).
--   - Nothing here changes money, a hire's status, a review clock or a dispute.

-- When a campaign ended: the day it was closed or cancelled; a completed campaign
-- is only ever updated by the job that completes it, so its last update is that day.
create function public.campaign_ended_at(k public.campaigns)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case when k.status in ('closed', 'cancelled', 'completed') then coalesce(k.closed_at, k.updated_at) end
$$;

-- Every stored, finished video whose work has ended and has no open dispute.
-- Internal: nobody calls it directly.
create function public.media_candidates()
returns table (
  area text, file_id uuid, path text, owner_id uuid, other_party_id uuid,
  hire_id uuid, campaign_id uuid, ends_at timestamptz, notified_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select 'proof'::text, p.id, p.path, p.owner_id, e.business_id, e.id, e.campaign_id, e.settled_at, p.expiry_notified_at
    from public.proof_files p
    join public.submissions s on s.id = p.submission_id
    join public.engagements e on e.id = s.engagement_id
   where p.content_type like 'video/%' and p.state = 'ready' and p.removed_at is null
     and e.settled_at is not null
     and not exists (select 1 from public.disputes d where d.engagement_id = e.id and d.status = 'open')
  union all
  select 'campaign'::text, f.id, f.path, f.owner_id, null::uuid, null::uuid, f.campaign_id,
         public.campaign_ended_at(k), f.expiry_notified_at
    from public.campaign_files f
    join public.campaigns k on k.id = f.campaign_id
   where f.kind = 'video' and f.state = 'ready' and f.removed_at is null
     and public.campaign_ended_at(k) is not null
$$;

create function public.media_due_for_warning(retention_days integer, warning_days integer)
returns table (
  area text, file_id uuid, path text, owner_id uuid, other_party_id uuid,
  hire_id uuid, campaign_id uuid, due_on date
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.area, c.file_id, c.path, c.owner_id, c.other_party_id, c.hire_id, c.campaign_id,
         ((c.ends_at + make_interval(days => retention_days)) at time zone 'Africa/Lagos')::date
    from public.media_candidates() c
   where c.notified_at is null
     and c.ends_at + make_interval(days => retention_days - warning_days) <= now()
$$;

create function public.media_due_for_deletion(retention_days integer)
returns table (
  area text, file_id uuid, path text, owner_id uuid, other_party_id uuid,
  hire_id uuid, campaign_id uuid, due_on date
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.area, c.file_id, c.path, c.owner_id, c.other_party_id, c.hire_id, c.campaign_id,
         ((c.ends_at + make_interval(days => retention_days)) at time zone 'Africa/Lagos')::date
    from public.media_candidates() c
   where c.notified_at is not null and c.notified_at <= now() - interval '1 day'
     and c.ends_at + make_interval(days => retention_days) <= now()
$$;

-- Marks these files warned and tells each person once. Only files that are due
-- for a warning are marked. Returns how many files were marked.
create function public.mark_media_warned(file_ids uuid[], retention_days integer, warning_days integer)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  g record;
  a integer;
  b integer;
  total integer := 0;
begin
  for g in
    select d.owner_id, d.other_party_id, d.hire_id, d.campaign_id, d.due_on,
           count(*)::integer as n, array_agg(d.file_id) as ids
      from public.media_due_for_warning(retention_days, warning_days) d
     where d.file_id = any (file_ids)
     group by d.owner_id, d.other_party_id, d.hire_id, d.campaign_id, d.due_on
  loop
    update public.proof_files p set expiry_notified_at = now()
     where p.id = any (g.ids) and p.expiry_notified_at is null;
    get diagnostics a = row_count;
    update public.campaign_files f set expiry_notified_at = now()
     where f.id = any (g.ids) and f.expiry_notified_at is null;
    get diagnostics b = row_count;
    if a + b > 0 then
      total := total + a + b;
      perform public.notify(g.owner_id, 'media_expiring',
        jsonb_build_object('count', a + b, 'date', g.due_on, 'engagement_id', g.hire_id, 'campaign_id', g.campaign_id,
                           'campaign_title', (select k.title from public.campaigns k where k.id = g.campaign_id),
                           'audience', case when g.hire_id is null then 'business' else 'creator' end));
      if g.other_party_id is not null then
        perform public.notify(g.other_party_id, 'media_expiring',
          jsonb_build_object('count', a + b, 'date', g.due_on, 'engagement_id', g.hire_id, 'campaign_id', g.campaign_id,
                           'campaign_title', (select k.title from public.campaigns k where k.id = g.campaign_id),
                             'audience', 'business'));
      end if;
    end if;
  end loop;
  return total;
end;
$$;

-- Marks these files removed (the server has deleted their objects) and tells each
-- person once. Only files that are due for deletion are marked.
create function public.mark_media_removed(file_ids uuid[], retention_days integer)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  g record;
  a integer;
  b integer;
  total integer := 0;
begin
  for g in
    select d.owner_id, d.other_party_id, d.hire_id, d.campaign_id, d.due_on,
           array_agg(d.file_id) as ids
      from public.media_due_for_deletion(retention_days) d
     where d.file_id = any (file_ids)
     group by d.owner_id, d.other_party_id, d.hire_id, d.campaign_id, d.due_on
  loop
    update public.proof_files p set removed_at = now()
     where p.id = any (g.ids) and p.removed_at is null;
    get diagnostics a = row_count;
    update public.campaign_files f set removed_at = now()
     where f.id = any (g.ids) and f.removed_at is null;
    get diagnostics b = row_count;
    if a + b > 0 then
      total := total + a + b;
      perform public.notify(g.owner_id, 'media_removed',
        jsonb_build_object('count', a + b, 'engagement_id', g.hire_id, 'campaign_id', g.campaign_id,
                           'campaign_title', (select k.title from public.campaigns k where k.id = g.campaign_id),
                           'audience', case when g.hire_id is null then 'business' else 'creator' end));
      if g.other_party_id is not null then
        perform public.notify(g.other_party_id, 'media_removed',
          jsonb_build_object('count', a + b, 'engagement_id', g.hire_id, 'campaign_id', g.campaign_id,
                           'campaign_title', (select k.title from public.campaigns k where k.id = g.campaign_id),
                             'audience', 'business'));
      end if;
    end if;
  end loop;
  return total;
end;
$$;

-- An admin removes a creator's submission video with a written reason (as an
-- attachment is removed). The row stays, marked removed; the caller deletes the
-- object at the returned path. Returns null when it was already removed.
create function public.remove_proof_video_as_admin(file uuid, reason text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  admin_id uuid := public.current_user_id();
  clean_reason text := btrim(reason);
  removed_path text;
  creator uuid;
  hire uuid;
  business uuid;
  campaign uuid;
  campaign_name text;
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins remove videos' using errcode = '42501';
  end if;
  if clean_reason is null or char_length(clean_reason) not between 2 and 200 then
    raise exception 'give a reason of 2 to 200 characters' using errcode = '22023';
  end if;

  select p.owner_id, e.id, e.business_id, e.campaign_id, k.title into creator, hire, business, campaign, campaign_name
    from public.proof_files p
    join public.submissions s on s.id = p.submission_id
    join public.engagements e on e.id = s.engagement_id
    join public.campaigns k on k.id = e.campaign_id
   where p.id = file and p.content_type like 'video/%'
     for update of p;
  if creator is null then
    raise exception 'no such video' using errcode = 'P0002';
  end if;

  update public.proof_files p set removed_at = now()
   where p.id = file and p.removed_at is null
  returning p.path into removed_path;
  if removed_path is null then
    return null;
  end if;

  insert into public.moderation_events (user_id, kind, actor_id, reason, detail)
  values (creator, 'proof_video_removed', admin_id, clean_reason, 'Video on hire ' || hire);
  perform public.notify(creator, 'media_removed',
    jsonb_build_object('count', 1, 'engagement_id', hire, 'campaign_id', campaign, 'campaign_title', campaign_name,
                       'audience', 'creator', 'note', clean_reason));
  perform public.notify(business, 'media_removed',
    jsonb_build_object('count', 1, 'engagement_id', hire, 'campaign_id', campaign, 'campaign_title', campaign_name,
                       'audience', 'business', 'note', clean_reason));
  return removed_path;
end;
$$;

revoke all on function public.campaign_ended_at(public.campaigns) from public, anon, authenticated;
revoke all on function public.media_candidates() from public, anon, authenticated;
revoke all on function public.media_due_for_warning(integer, integer) from public, anon, authenticated;
revoke all on function public.media_due_for_deletion(integer) from public, anon, authenticated;
revoke all on function public.mark_media_warned(uuid[], integer, integer) from public, anon, authenticated;
revoke all on function public.mark_media_removed(uuid[], integer) from public, anon, authenticated;
revoke all on function public.remove_proof_video_as_admin(uuid, text) from public, anon;

grant execute on function public.media_due_for_warning(integer, integer) to service_role;
grant execute on function public.media_due_for_deletion(integer) to service_role;
grant execute on function public.mark_media_warned(uuid[], integer, integer) to service_role;
grant execute on function public.mark_media_removed(uuid[], integer) to service_role;
grant execute on function public.remove_proof_video_as_admin(uuid, text) to authenticated;
