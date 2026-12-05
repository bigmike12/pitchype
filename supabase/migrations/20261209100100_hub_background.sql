-- A creator's Hub background (design
-- docs/superpowers/specs/2026-12-05-hub-background-and-crop-design.md): a
-- tall 4:5 picture for the Hub's hero, chosen and cropped on My page, apart
-- from the marketplace's wide cover. The hero uses it first, then the cover,
-- then the photo. Stored like the cover (<media key>/hub-bg-<version>.webp in
-- the public profile-photos bucket); only the server sets the version, so
-- authenticated gets no update grant on it.

alter table public.influencer_profiles
  add column hub_background_version integer,
  add constraint influencer_profiles_hub_background_version_check
    check (hub_background_version > 0);

-- An admin removes it with a reason, as clear_cover() does for covers: the
-- version is cleared, the decision recorded and the creator told. Returns
-- the version removed (the server deletes that file), or null when there was
-- none.
create function public.clear_hub_background(creator uuid, reason text)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  admin_id uuid := public.current_user_id();
  clean_reason text := btrim(reason);
  previous integer;
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins remove hub backgrounds' using errcode = '42501';
  end if;
  if clean_reason is null or char_length(clean_reason) not between 2 and 200 then
    raise exception 'give a reason of 2 to 200 characters' using errcode = '22023';
  end if;

  select p.hub_background_version into previous
    from public.influencer_profiles p
   where p.user_id = creator
     for update;
  if previous is null then
    return null;
  end if;

  update public.influencer_profiles p set hub_background_version = null
   where p.user_id = creator;
  insert into public.moderation_events (user_id, kind, actor_id, reason)
  values (creator, 'hub_background_removed', admin_id, clean_reason);
  perform public.notify(creator, 'hub_background_removed',
                        jsonb_build_object('note', clean_reason));
  return previous;
end;
$$;

revoke all on function public.clear_hub_background(uuid, text) from public, anon;
grant execute on function public.clear_hub_background(uuid, text) to authenticated;

-- Body as 20261208100100_hub_custom_colours.sql, plus the background's
-- version (null when there is none).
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
           'hubBackgroundVersion', p.hub_background_version,
           'theme', p.hub_theme,
           'accent', p.hub_accent,
           'sections', to_jsonb(p.hub_sections),
           'colours', case when p.hub_colour_background is not null then jsonb_build_object(
             'background', p.hub_colour_background,
             'text', p.hub_colour_text,
             'button', p.hub_colour_button,
             'buttonText', p.hub_colour_button_text) end,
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
