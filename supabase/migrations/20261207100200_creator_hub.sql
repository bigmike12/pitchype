-- The Creator Hub (design §7–§9, docs/superpowers/specs/2026-12-02-creator-hub-design.md):
-- a public page per creator at pitchype.me/<handle>, with their links,
-- chosen socials, a theme and an accent. Settings live on the creator's
-- profile; links and extra socials in two small tables. Visitors read only
-- through hub_page(), which returns the published page's fields and nothing
-- else (no email, legal name, rates, follower data or user id).

create type public.hub_theme as enum ('porcelain', 'aurora', 'midnight', 'bold');

-- Eight preset accents; src/lib/hub.ts holds their colours per theme and a
-- test checks each one's contrast. No free colour picker.
create type public.hub_accent as enum
  ('violet', 'coral', 'lime', 'ocean', 'rose', 'amber', 'forest', 'ink');

-- An ordered list of distinct known sections (src/lib/hub.ts HUB_SECTIONS).
create function public.hub_sections_valid(sections text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select sections <@ array['socials', 'links', 'hype', 'work_with_me', 'supporters']
     and cardinality(sections) = (select count(distinct s) from unnest(sections) as s)
$$;

alter table public.influencer_profiles
  add column hub_published boolean not null default false,
  add column hub_theme public.hub_theme not null default 'porcelain',
  add column hub_accent public.hub_accent not null default 'violet',
  add column hub_sections text[] not null default '{socials,links,hype,work_with_me}',
  add column hype_enabled boolean not null default false,
  -- An admin's switch (design §6.9); creators have no grant on these two.
  add column hype_early_release_blocked_at timestamptz,
  add column hype_early_release_blocked_reason text,

  add constraint influencer_profiles_hub_sections_check
    check (public.hub_sections_valid(hub_sections)),
  add constraint influencer_profiles_hub_needs_handle_check
    check (not hub_published or slug is not null),
  add constraint influencer_profiles_early_release_block_check
    check ((hype_early_release_blocked_at is null) = (hype_early_release_blocked_reason is null)),
  add constraint influencer_profiles_early_release_reason_check
    check (hype_early_release_blocked_reason = btrim(hype_early_release_blocked_reason)
           and char_length(hype_early_release_blocked_reason) between 2 and 200);

-- Creators already update their own row (Stage 2 policies); these columns
-- join the ones they could set. Not the early-release block.
grant update (hub_published, hub_theme, hub_accent, hub_sections, hype_enabled)
  on table public.influencer_profiles to authenticated;

-- Showing a platform's handle on the hub is the creator's choice per
-- platform; the directory keeps hiding it from signed-out visitors.
alter table public.influencer_platforms
  add column show_on_hub boolean not null default false;

grant update (show_on_hub) on table public.influencer_platforms to authenticated;

-- Links -----------------------------------------------------------------------------

create table public.hub_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.influencer_profiles (user_id) on delete cascade,
  title text not null,
  url text not null,
  featured boolean not null default false,
  position smallint not null,
  created_at timestamptz not null default now(),

  constraint hub_links_title_check
    check (title = btrim(title) and char_length(title) between 1 and 60),
  constraint hub_links_url_check
    check (url ~ '^https://[^\s]+$' and char_length(url) <= 2048),
  constraint hub_links_position_check check (position between 1 and 20),
  constraint hub_links_position_unique unique (user_id, position) deferrable
);

-- At most one featured link per creator.
create unique index hub_links_one_featured on public.hub_links (user_id) where featured;

-- At most 20 links per creator. The profile row is locked first so two
-- inserts at once can't both squeeze in.
create function public.hub_links_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.influencer_profiles where user_id = new.user_id for update;
  if (select count(*) from public.hub_links where user_id = new.user_id) >= 20 then
    raise exception 'a hub has at most 20 links' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger hub_links_before_insert
  before insert on public.hub_links
  for each row execute function public.hub_links_before_insert();

-- Platforms the marketplace doesn't track (no follower ranges).
create table public.hub_social_links (
  user_id uuid not null references public.influencer_profiles (user_id) on delete cascade,
  platform text not null,
  url text not null,
  primary key (user_id, platform),

  constraint hub_social_links_platform_check
    check (platform in ('facebook', 'threads', 'snapchat', 'linkedin', 'spotify', 'website')),
  constraint hub_social_links_url_check
    check (url ~ '^https://[^\s]+$' and char_length(url) <= 2048)
);

alter table public.hub_links enable row level security;
alter table public.hub_social_links enable row level security;
revoke all on table public.hub_links from anon, authenticated;
revoke all on table public.hub_social_links from anon, authenticated;
grant select, insert, update, delete on table public.hub_links to authenticated;
grant select, insert, update, delete on table public.hub_social_links to authenticated;

create policy "Creators see their own hub links, admins see all"
  on public.hub_links for select to authenticated
  using (
    user_id = (select public.current_user_id())
    or (select public.current_user_role()) = 'admin'
  );
create policy "Creators add their own hub links"
  on public.hub_links for insert to authenticated
  with check (user_id = (select public.current_user_id()));
create policy "Creators change their own hub links"
  on public.hub_links for update to authenticated
  using (user_id = (select public.current_user_id()))
  with check (user_id = (select public.current_user_id()));
create policy "Creators delete their own hub links"
  on public.hub_links for delete to authenticated
  using (user_id = (select public.current_user_id()));

create policy "Creators see their own social links, admins see all"
  on public.hub_social_links for select to authenticated
  using (
    user_id = (select public.current_user_id())
    or (select public.current_user_role()) = 'admin'
  );
create policy "Creators add their own social links"
  on public.hub_social_links for insert to authenticated
  with check (user_id = (select public.current_user_id()));
create policy "Creators change their own social links"
  on public.hub_social_links for update to authenticated
  using (user_id = (select public.current_user_id()))
  with check (user_id = (select public.current_user_id()));
create policy "Creators delete their own social links"
  on public.hub_social_links for delete to authenticated
  using (user_id = (select public.current_user_id()));

-- The public read ---------------------------------------------------------------------

-- Visible: the hub is published, an admin hasn't hidden the profile and the
-- account isn't suspended. One place, so the page, the sitemap, link clicks
-- and Hypes agree.
create function public.hub_visible(p public.influencer_profiles)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p.hub_published and p.slug is not null and p.hidden_at is null
     and not public.is_suspended(p.user_id)
$$;

-- The page's fields, or null for anything not visible (the same null for a
-- handle that never existed, so the page never hints that one does).
create function public.hub_page(h text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'handle', p.slug,
           'displayName', p.display_name,
           'bio', p.bio,
           'photo', jsonb_build_object('mediaKey', p.media_key, 'photoVersion', p.photo_version),
           'theme', p.hub_theme,
           'accent', p.hub_accent,
           'sections', to_jsonb(p.hub_sections),
           'socials', coalesce((
             select jsonb_agg(s.item order by s.sort, s.platform)
               from (
                 select pl.platform::text as platform, 1 as sort,
                        jsonb_build_object('platform', pl.platform, 'handle', pl.handle) as item
                   from public.influencer_platforms pl
                  where pl.user_id = p.user_id and pl.show_on_hub
                 union all
                 select sl.platform, 2,
                        jsonb_build_object('platform', sl.platform, 'url', sl.url)
                   from public.hub_social_links sl
                  where sl.user_id = p.user_id
               ) s
           ), '[]'::jsonb),
           'links', coalesce((
             select jsonb_agg(
                      jsonb_build_object('id', l.id, 'title', l.title, 'url', l.url, 'featured', l.featured)
                      order by l.position)
               from public.hub_links l
              where l.user_id = p.user_id
           ), '[]'::jsonb),
           'hypeEnabled', p.hype_enabled,
           'marketplacePublished', exists (
             select 1 from public.listed_creators c where c.user_id = p.user_id
           ),
           'allowIndexing', p.allow_indexing,
           'updatedAt', p.updated_at
         )
    from public.influencer_profiles p
   where p.slug = h
     and public.hub_visible(p)
$$;

-- For pitchype.me/sitemap.xml: visible hubs that allow indexing.
create function public.list_hub_handles()
returns table (handle text, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.slug, p.updated_at
    from public.influencer_profiles p
   where public.hub_visible(p) and p.allow_indexing
   order by p.slug
$$;

-- An old address also leads on while the hub is visible (20261207100100
-- answered only for a listed marketplace profile).
create or replace function public.slug_redirect_target(old text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.slug
    from public.slug_redirects r
    join public.influencer_profiles p on p.user_id = r.user_id
   where r.old_slug = old
     and p.slug is not null
     and p.hidden_at is null
     and not public.is_suspended(p.user_id)
     and (p.published or p.hub_published)
$$;

revoke all on function public.hub_sections_valid(text[]) from public;
revoke all on function public.hub_links_before_insert() from public, anon, authenticated;
revoke all on function public.hub_visible(public.influencer_profiles) from public, anon, authenticated;
revoke all on function public.hub_page(text) from public;
revoke all on function public.list_hub_handles() from public;
grant execute on function public.hub_sections_valid(text[]) to anon, authenticated, service_role;
grant execute on function public.hub_page(text) to anon, authenticated, service_role;
grant execute on function public.list_hub_handles() to anon, authenticated, service_role;
