-- Post figures for any platform (design: docs/superpowers/specs/2026-12-12-youtube-connect-design.md).
-- TikTok's reading always has all four counts; YouTube may hide likes, comments
-- or both, so a count is now allowed to be null, and each row names its platform.
--
-- Invariants this migration protects, with those of 20261211100200 and
-- 20261211100500:
--   1. A found row has its views; a not-found row has no counts. A hidden count
--      is null, never zero, and a miss can never be read as a zero.
--   2. A post is told apart by (engagement, platform, post id): the same id on
--      two platforms is two posts, and a miss on one never hides the other.
--   3. Every row names its platform (platform_required), and the creator must
--      still have a connection for each platform in the batch. The connection
--      rows are locked in platform order, after the engagement row, so two reads
--      of one creator cannot deadlock and a disconnect cannot slip past a write.
--   4. The table stays append-only, and who may write or read is unchanged:
--      create or replace keeps both functions' grants.
--   5. Nothing here touches the ledger, an engagement or a wallet.

-- YouTube may be connected too; Instagram and X still have no design.
alter table public.social_connections
  drop constraint social_connections_platform_check,
  add constraint social_connections_platform_check
    check (platform in ('tiktok', 'youtube'));

-- Invariant 1.
alter table public.post_metric_snapshots
  drop constraint post_metric_snapshots_found_check,
  add constraint post_metric_snapshots_found_check check (
    case
      when found then views is not null
      else num_nonnulls(views, likes, comments, shares) = 0
    end
  );

-- Recording a read ----------------------------------------------------------------
-- A row is {platform, post_id, url, views, likes?, comments?, shares?}, or
-- {platform, post_id, url, found: false} for a post the platform no longer
-- returns.

create or replace function public.record_post_snapshots(hire uuid, rows jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  creator uuid;
  hire_status public.engagement_status;
  on_platform public.social_platform;
begin
  -- Lock order: the engagement, then the connections (20261211100200).
  select g.creator_id, g.status into creator, hire_status
    from public.engagements g
   where g.id = hire
     for share;

  if not found then
    raise exception 'no_such_engagement' using errcode = 'P0001';
  end if;
  if hire_status not in ('in_progress', 'submitted', 'denied') then
    raise exception 'engagement_locked' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(rows) as r (platform text)
     where r.platform is null
  ) then
    raise exception 'platform_required' using errcode = 'P0001';
  end if;

  -- Invariant 3.
  for on_platform in
    select distinct r.platform::public.social_platform
      from jsonb_to_recordset(rows) as r (platform text)
     order by 1
  loop
    perform 1 from public.social_connections c
      where c.user_id = creator and c.platform = on_platform
        for update;
    if not found then
      raise exception 'no_connection' using errcode = 'P0001';
    end if;
  end loop;

  if exists (
    select 1 from jsonb_to_recordset(rows) as r (url text)
     where not exists (
       select 1 from public.hire_post_links(hire) as l (link) where l.link = r.url
     )
  ) then
    raise exception 'link_not_on_hire' using errcode = 'P0001';
  end if;

  insert into public.post_metric_snapshots
    (engagement_id, platform, post_id, url, found, views, likes, comments, shares,
     read_at, source)
  select hire, r.platform::public.social_platform, r.post_id, r.url,
         coalesce(r.found, true), r.views, r.likes, r.comments, r.shares,
         clock_timestamp(), 'connected'
    from jsonb_to_recordset(rows)
      as r (platform text, post_id text, url text, found boolean,
            views bigint, likes bigint, comments bigint, shares bigint)
   -- A miss is kept only where that platform's latest row for the post is found
   -- (invariant 2). With no earlier row the subquery is null, so nothing is added.
   where coalesce(r.found, true)
      or (select s.found
            from public.post_metric_snapshots s
           where s.engagement_id = hire
             and s.platform = r.platform::public.social_platform
             and s.post_id = r.post_id
           order by s.read_at desc
           limit 1);
end;
$$;

-- Reading figures -----------------------------------------------------------------
-- The latest row of each post on each platform, and only where that row is
-- found. Who may read is unchanged.

create or replace function public.hire_post_figures(hires uuid[])
returns setof public.post_metric_snapshots
language sql
stable
security definer
set search_path = ''
as $$
  select latest.*
    from (
      select distinct on (s.engagement_id, s.platform, s.post_id) s.*
        from public.post_metric_snapshots s
        join public.engagements g on g.id = s.engagement_id
       where s.engagement_id = any (hires)
         and (
           (select public.current_user_id()) in (g.creator_id, g.business_id)
           or (select public.current_user_role()) = 'admin'
         )
       order by s.engagement_id, s.platform, s.post_id, s.read_at desc
    ) as latest
   where latest.found
$$;
