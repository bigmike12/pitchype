-- A picture beside each Hub link: the preview image its page names for
-- sharing (Open Graph), or a YouTube video's thumbnail. The server fetches it
-- after the editor saves (src/lib/link-thumbnails.ts), keeps its own resized
-- copy in the profile-photos bucket, and records here which link address the
-- copy was made for. A link whose address changed shows no picture until the
-- new one is fetched, so a stale picture is never shown.

create table public.hub_link_thumbnails (
  link_id uuid primary key references public.hub_links (id) on delete cascade,
  -- The link's address when the picture was looked for.
  url text not null,
  -- The stored picture's version (its file name), or null: the page named no
  -- picture, or it couldn't be fetched. Looked for again a day later.
  version integer,
  checked_at timestamptz not null default now(),

  constraint hub_link_thumbnails_version_check check (version is null or version > 0)
);

alter table public.hub_link_thumbnails enable row level security;
revoke all on table public.hub_link_thumbnails from anon, authenticated;

-- A creator reads their own links' pictures (the editor's preview). Visitors
-- read through hub_page(); only the server writes.
grant select on table public.hub_link_thumbnails to authenticated;
create policy hub_link_thumbnails_own on public.hub_link_thumbnails
  for select to authenticated
  using (exists (
    select 1 from public.hub_links l
     where l.id = link_id and l.user_id = public.current_user_id()
  ));

-- Every link of one creator with its picture so far, for the thumbnail job.
create function public.hub_link_thumbnail_state(creator uuid)
returns table (
  link_id uuid,
  url text,
  media_key text,
  thumbnail_url text,
  version integer,
  checked_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.url, p.media_key::text, t.url, t.version, t.checked_at
    from public.hub_links l
    join public.influencer_profiles p on p.user_id = l.user_id
    left join public.hub_link_thumbnails t on t.link_id = l.id
   where l.user_id = creator
   order by l.position
$$;

-- Records what was found for a link at an address. Writes nothing (and
-- answers 'stale') if the link is gone or its address changed while the
-- picture was fetched, so the caller deletes the file it just stored.
-- Otherwise answers 'saved' with the version it replaced, whose file the
-- caller deletes.
create function public.set_hub_link_thumbnail(link uuid, for_url text, new_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous integer;
begin
  perform 1 from public.hub_links l where l.id = link and l.url = for_url for update;
  if not found then
    return jsonb_build_object('result', 'stale');
  end if;
  select t.version into previous from public.hub_link_thumbnails t where t.link_id = link;
  insert into public.hub_link_thumbnails (link_id, url, version, checked_at)
  values (link, for_url, new_version, now())
  on conflict (link_id) do update
    set url = excluded.url, version = excluded.version, checked_at = excluded.checked_at;
  return jsonb_build_object(
    'result', 'saved',
    'previous', case when previous is distinct from new_version then previous end
  );
end;
$$;

revoke all on function public.hub_link_thumbnail_state(uuid) from public, anon, authenticated;
revoke all on function public.set_hub_link_thumbnail(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.hub_link_thumbnail_state(uuid) to service_role;
grant execute on function public.set_hub_link_thumbnail(uuid, text, integer) to service_role;

-- Body as 20261207102200_hub_rate_card.sql, plus each link's thumbnailVersion
-- (null unless its picture was made for the link's current address).
create or replace function public.hub_page(h text)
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
           'cover', jsonb_build_object('mediaKey', p.media_key, 'coverVersion', p.cover_version),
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
                      jsonb_build_object(
                        'id', l.id, 'title', l.title, 'url', l.url, 'featured', l.featured,
                        'thumbnailVersion', (
                          select t.version from public.hub_link_thumbnails t
                           where t.link_id = l.id and t.url = l.url
                        ))
                      order by l.position)
               from public.hub_links l
              where l.user_id = p.user_id
           ), '[]'::jsonb),
           'rateCard', public.public_rate_card(p.slug),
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

revoke all on function public.hub_page(text) from public;
grant execute on function public.hub_page(text) to anon, authenticated, service_role;
