-- The four creators on the landing page's hero (owner's decision 2026-11-30;
-- design docs/superpowers/specs/2026-11-30-home-creators-and-workflow-design.md).
-- Admins pick up to four, in order; empty places fill automatically, verified
-- first. Picks are an admin's free choice, not paid placement (CLAUDE.md §10
-- would require a "Featured" label for that).
--
-- Invariants:
--   * At most four picks, one per position, one per creator.
--   * Only admins change the picks, and only through set_home_creator_picks().
--   * home_creators() answers the same for everyone and never returns a rate
--     or a handle, whoever calls it.
--   * A pick shows only while the creator is listed and has a photo; the row
--     stays, so they come back when that changes.

create table public.home_creator_picks (
  user_id uuid primary key
    references public.influencer_profiles (user_id) on delete cascade,
  "position" smallint not null unique check ("position" between 1 and 4),
  picked_by uuid not null references public.users (id),
  picked_at timestamptz not null default now()
);

alter table public.home_creator_picks enable row level security;

create policy "admins read home page picks"
  on public.home_creator_picks for select to authenticated
  using (public.current_user_role() = 'admin');

revoke all on public.home_creator_picks from anon;
revoke insert, update, delete, truncate on public.home_creator_picks
  from authenticated, service_role;

-- Replaces the whole list, in the given order. A creator joining the list
-- must be listed with a photo; one already on it may stay even if they no
-- longer are, so moving or removing another pick still works.
create function public.set_home_creator_picks(creator_slugs text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid := public.current_user_id();
  slugs text[] := coalesce(creator_slugs, '{}');
  creator uuid;
  creators uuid[] := '{}';
  i integer;
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins choose the home page creators' using errcode = '42501';
  end if;
  if cardinality(slugs) > 4 then
    raise exception 'too_many_picks';
  end if;
  if cardinality(slugs) <> (select count(distinct s) from unnest(slugs) s) then
    raise exception 'duplicate_pick';
  end if;

  -- One save at a time, so two admins can't interleave and break the order.
  lock table public.home_creator_picks in share row exclusive mode;

  for i in 1 .. cardinality(slugs) loop
    select p.user_id into creator
      from public.influencer_profiles p
     where p.slug = slugs[i];
    if creator is null
       or not (
         exists (select 1 from public.home_creator_picks h where h.user_id = creator)
         or exists (
           select 1 from public.listed_creators c
            where c.user_id = creator and c.photo_version is not null
         )
       ) then
      raise exception 'creator_not_eligible';
    end if;
    creators := creators || creator;
  end loop;

  delete from public.home_creator_picks where true;
  insert into public.home_creator_picks (user_id, "position", picked_by)
  select c, n::smallint, admin_id
    from unnest(creators) with ordinality as t (c, n);
end;
$$;

-- The hero's four: picks still listed with a photo, in order, then the
-- directory's "verified first" order for the rest. Always shaped for a
-- signed-out visitor.
create function public.home_creators()
returns table (
  slug text,
  display_name text,
  media_key uuid,
  photo_version integer,
  state text,
  city text,
  niches text[],
  platforms jsonb,
  picked boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.slug,
         c.display_name,
         c.media_key,
         c.photo_version,
         c.state::text,
         c.city,
         c.niches,
         public.creator_platforms_json(c.user_id, false),
         h.user_id is not null
    from public.listed_creators c
    left join public.home_creator_picks h on h.user_id = c.user_id
   where c.photo_version is not null
   order by h."position" nulls last,
            exists (
              select 1 from public.creator_platform_status s
               where s.user_id = c.user_id and s.verified
            ) desc,
            c.created_at desc,
            c.user_id
   limit 4
$$;

revoke all on function public.set_home_creator_picks(text[]) from public, anon;
grant execute on function public.set_home_creator_picks(text[]) to authenticated;
revoke all on function public.home_creators() from public;
grant execute on function public.home_creators() to anon, authenticated;
