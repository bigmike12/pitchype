-- Hub page views and link clicks (Creator Hub design §7.6,
-- docs/superpowers/specs/2026-12-02-creator-hub-design.md).
--
-- Counted once per visitor per Lagos day. A visitor is an HMAC of their IP
-- and browser made by the server (src/lib/hub-stats.ts), never a raw IP.
-- Only the server writes (service role); a creator reads their own totals
-- through hub_stats().

create table public.hub_daily_visits (
  user_id uuid not null references public.users (id) on delete cascade,
  day date not null,
  visitor_hash text not null,
  primary key (user_id, day, visitor_hash)
);

create table public.hub_link_clicks (
  link_id uuid not null references public.hub_links (id) on delete cascade,
  day date not null,
  visitor_hash text not null,
  primary key (link_id, day, visitor_hash)
);

alter table public.hub_daily_visits enable row level security;
alter table public.hub_link_clicks enable row level security;
revoke all on table public.hub_daily_visits from anon, authenticated;
revoke all on table public.hub_link_clicks from anon, authenticated;

-- A view of a visible hub. Anything else (unknown, unpublished, hidden,
-- suspended) records nothing, without saying which.
create function public.record_hub_view(h text, visitor text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.hub_daily_visits (user_id, day, visitor_hash)
  select p.user_id, (now() at time zone 'Africa/Lagos')::date, visitor
    from public.influencer_profiles p
   where p.slug = h and public.hub_visible(p) and visitor is not null
  on conflict do nothing
$$;

-- A click on a link of a visible hub: records it (unless visitor is null, for
-- bots and for the redirect's fallback when recording fails) and answers the
-- link's address. Null when the link is unknown or its hub isn't showing.
create function public.record_hub_link_click(link uuid, visitor text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  target text;
begin
  select l.url into target
    from public.hub_links l
    join public.influencer_profiles p on p.user_id = l.user_id
   where l.id = link and public.hub_visible(p);
  if target is null then
    return null;
  end if;

  if visitor is not null then
    insert into public.hub_link_clicks (link_id, day, visitor_hash)
    values (link, (now() at time zone 'Africa/Lagos')::date, visitor)
    on conflict do nothing;
  end if;
  return target;
end;
$$;

-- The signed-in creator's own numbers for the editor: unique visitors per
-- day summed over the last 7 and 30 Lagos days (today included), and the
-- same for each of their links, in page order.
create function public.hub_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select public.current_user_id() as id),
       today as (select (now() at time zone 'Africa/Lagos')::date as d)
  select jsonb_build_object(
    'views7', (select count(*) from public.hub_daily_visits v, me, today
                where v.user_id = me.id and v.day > today.d - 7),
    'views30', (select count(*) from public.hub_daily_visits v, me, today
                 where v.user_id = me.id and v.day > today.d - 30),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', l.id,
               'title', l.title,
               'clicks7', (select count(*) from public.hub_link_clicks c, today
                            where c.link_id = l.id and c.day > today.d - 7),
               'clicks30', (select count(*) from public.hub_link_clicks c, today
                             where c.link_id = l.id and c.day > today.d - 30)
             ) order by l.position)
        from public.hub_links l, me
       where l.user_id = me.id
    ), '[]'::jsonb)
  )
$$;

revoke all on function public.record_hub_view(text, text) from public, anon, authenticated;
revoke all on function public.record_hub_link_click(uuid, text) from public, anon, authenticated;
revoke all on function public.hub_stats() from public, anon;
grant execute on function public.record_hub_view(text, text) to service_role;
grant execute on function public.record_hub_link_click(uuid, text) to service_role;
grant execute on function public.hub_stats() to authenticated;
