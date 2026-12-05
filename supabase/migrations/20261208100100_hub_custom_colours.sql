-- A creator's own colours for their Hub, over the theme's (owner's decision
-- 2026-12-04, replacing "4 presets plus 8 accents, no free colour picker"
-- from 2026-12-02). Four colours, all set or none: background, text, buttons
-- and button text. The theme still sets the shape. The editor's action
-- refuses text or button text under 4.5:1 contrast (checkHubColours() in
-- src/lib/hub.ts); the database only holds the format, because a creator
-- writing their own row directly can only make their own page harder to read.

alter table public.influencer_profiles
  add column hub_colour_background text,
  add column hub_colour_text text,
  add column hub_colour_button text,
  add column hub_colour_button_text text,
  -- num_nonnulls, not "a is null and …", because a regex test on a null is
  -- null, and a check that comes out null passes.
  add constraint influencer_profiles_hub_colours_check check (
    num_nonnulls(hub_colour_background, hub_colour_text, hub_colour_button,
                 hub_colour_button_text) in (0, 4)
    and coalesce(hub_colour_background ~ '^#[0-9a-f]{6}$', true)
    and coalesce(hub_colour_text ~ '^#[0-9a-f]{6}$', true)
    and coalesce(hub_colour_button ~ '^#[0-9a-f]{6}$', true)
    and coalesce(hub_colour_button_text ~ '^#[0-9a-f]{6}$', true)
  );

grant update (hub_colour_background, hub_colour_text, hub_colour_button, hub_colour_button_text)
  on table public.influencer_profiles to authenticated;

-- Body as 20261208100000_hub_link_thumbnails.sql, plus colours (null when
-- the creator uses their theme's own).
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
