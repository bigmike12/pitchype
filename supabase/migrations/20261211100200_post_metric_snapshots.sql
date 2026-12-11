-- Figures of the posts a creator submitted on a hire, read from their connected
-- account (design: docs/superpowers/specs/2026-12-11-social-connect-design.md §5.4).
--
-- Invariants this migration protects:
--   1. Readings are append-only. A new read writes new rows and the latest one
--      per post counts; a trigger rejects update, delete and truncate for every
--      role.
--   2. They are written only by record_post_snapshots(), which only the server
--      may call: only for a hire that is still running, only for a link on that
--      hire's submissions or checkpoint evidence.
--   3. Nothing is written once the creator has disconnected, even for a read
--      that started before they did: the connection row is locked and checked
--      in the same transaction as the write.
--   4. Only the creator and the business on a hire, and admins, read its figures.
--   5. Lock order: the engagements row (shared, so the status holds still), then
--      the social_connections row. Money functions take the engagement and never
--      a connection; the connection functions never take an engagement.
--   6. Nothing here touches the ledger, an engagement or a wallet.

-- Readings ------------------------------------------------------------------------

create table public.post_metric_snapshots (
  id uuid primary key default gen_random_uuid(),
  engagement_id uuid not null references public.engagements (id) on delete restrict,
  platform public.social_platform not null,
  -- The platform's own id for the post.
  post_id text not null,
  -- The link the creator submitted.
  url text not null,
  views bigint not null,
  likes bigint not null,
  comments bigint not null,
  shares bigint not null,
  read_at timestamptz not null default now(),
  source text not null,

  constraint post_metric_snapshots_counts_check
    check (views >= 0 and likes >= 0 and comments >= 0 and shares >= 0),
  constraint post_metric_snapshots_source_check
    check (source = 'connected')
);

create index post_metric_snapshots_latest_idx
  on public.post_metric_snapshots (engagement_id, post_id, read_at desc);

create trigger post_metric_snapshots_append_only
  before update or delete on public.post_metric_snapshots
  for each row execute function public.reject_change('post_metric_snapshots_append_only');

create trigger post_metric_snapshots_no_truncate
  before truncate on public.post_metric_snapshots
  for each statement execute function public.reject_change('post_metric_snapshots_append_only');

-- No policies: default deny.
alter table public.post_metric_snapshots enable row level security;
revoke all on table public.post_metric_snapshots from anon, authenticated, service_role;

-- The links a hire's proof holds --------------------------------------------------

create function public.hire_post_links(hire uuid)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select unnest(s.links) from public.submissions s where s.engagement_id = hire
  union
  select unnest(v.links) from public.checkpoint_evidence v where v.engagement_id = hire
$$;

-- Recording a read ----------------------------------------------------------------

create function public.record_post_snapshots(hire uuid, rows jsonb)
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
  -- Invariant 5.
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
    (engagement_id, platform, post_id, url, views, likes, comments, shares, source)
  select hire, 'tiktok', r.post_id, r.url, r.views, r.likes, r.comments, r.shares, 'connected'
    from jsonb_to_recordset(rows)
      as r (post_id text, url text, views bigint, likes bigint, comments bigint, shares bigint);
end;
$$;

-- Reading figures (invariant 4) ---------------------------------------------------

create function public.hire_post_figures(hires uuid[])
returns setof public.post_metric_snapshots
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (s.engagement_id, s.post_id) s.*
    from public.post_metric_snapshots s
    join public.engagements g on g.id = s.engagement_id
   where s.engagement_id = any (hires)
     and (
       (select public.current_user_id()) in (g.creator_id, g.business_id)
       or (select public.current_user_role()) = 'admin'
     )
   order by s.engagement_id, s.post_id, s.read_at desc
$$;

-- Function grants -----------------------------------------------------------------

revoke all on function public.hire_post_links(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.record_post_snapshots(uuid, jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.hire_post_figures(uuid[])
  from public, anon, authenticated, service_role;

grant execute on function public.hire_post_links(uuid) to service_role;
grant execute on function public.record_post_snapshots(uuid, jsonb) to service_role;
grant execute on function public.hire_post_figures(uuid[]) to authenticated;
