-- A post read once can later be deleted or made private. The read then records
-- that it was not found, so its old figures stop being given out (design:
-- docs/superpowers/specs/2026-12-11-social-connect-design.md §5.4).
--
-- Invariants this migration protects, with those of 20261211100200:
--   1. The table stays append-only: a miss is a new row, and nothing earlier is
--      changed or removed.
--   2. A found row has all four counts and a not-found row has none, so a miss
--      can never be read as a zero.
--   3. A miss is written only where the latest row for that hire and post is
--      found, so a post never read, or already missed, gains no rows. It is
--      refused for the same reasons as a reading.
--   4. A post is given out only while its latest row is found.
--   5. "Latest" is the order of writing: read_at is stamped after the
--      connection row is locked, not at the start of the transaction.

alter table public.post_metric_snapshots
  add column found boolean not null default true,
  alter column views drop not null,
  alter column likes drop not null,
  alter column comments drop not null,
  alter column shares drop not null,
  add constraint post_metric_snapshots_found_check check (
    case
      when found then num_nulls(views, likes, comments, shares) = 0
      else num_nonnulls(views, likes, comments, shares) = 0
    end
  );

-- Recording a read ----------------------------------------------------------------
-- A row is {post_id, url, views, likes, comments, shares}, or
-- {post_id, url, found: false} for a post the platform no longer returns.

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
begin
  -- Lock order: the engagement, then the connection (20261211100200).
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

  perform 1 from public.social_connections c
    where c.user_id = creator and c.platform = 'tiktok'
      for update;
  if not found then
    raise exception 'no_connection' using errcode = 'P0001';
  end if;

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
  select hire, 'tiktok', r.post_id, r.url, coalesce(r.found, true),
         r.views, r.likes, r.comments, r.shares, clock_timestamp(), 'connected'
    from jsonb_to_recordset(rows)
      as r (post_id text, url text, found boolean,
            views bigint, likes bigint, comments bigint, shares bigint)
   -- Invariant 3. With no earlier row the subquery is null, so nothing is added.
   where coalesce(r.found, true)
      or (select s.found
            from public.post_metric_snapshots s
           where s.engagement_id = hire and s.post_id = r.post_id
           order by s.read_at desc
           limit 1);
end;
$$;

-- Reading figures -----------------------------------------------------------------
-- The latest row of each post, and only where that row is found. Who may read
-- is unchanged, and replacing the function keeps its grants.

create or replace function public.hire_post_figures(hires uuid[])
returns setof public.post_metric_snapshots
language sql
stable
security definer
set search_path = ''
as $$
  select latest.*
    from (
      select distinct on (s.engagement_id, s.post_id) s.*
        from public.post_metric_snapshots s
        join public.engagements g on g.id = s.engagement_id
       where s.engagement_id = any (hires)
         and (
           (select public.current_user_id()) in (g.creator_id, g.business_id)
           or (select public.current_user_role()) = 'admin'
         )
       order by s.engagement_id, s.post_id, s.read_at desc
    ) as latest
   where latest.found
$$;
