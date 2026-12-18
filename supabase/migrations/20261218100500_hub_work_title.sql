-- A name for the Work section (CLAUDE.md §5 "Creator Hub"). The Hub is for
-- artists and makers as well as influencers, so "Work" may be "Music videos"
-- or "Shop": the owner can set their own title, up to 40 characters; null
-- keeps "Work". Contact details are refused by the app, as in link titles.

alter table public.influencer_profiles
  add column hub_work_title text,
  add constraint influencer_profiles_hub_work_title_check
    check (hub_work_title = btrim(hub_work_title)
           and char_length(hub_work_title) between 1 and 40);

grant update (hub_work_title) on table public.influencer_profiles to authenticated;

-- Body as 20261218100400_hub_work.sql, plus workTitle.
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
           'workSamples', coalesce((
             select jsonb_agg(
                      jsonb_build_object(
                        'id', s.id, 'imageVersion', s.image_version,
                        'caption', s.caption, 'platform', s.platform)
                      order by s.position)
               from public.portfolio_samples s
              where s.user_id = p.user_id
                and s.hidden_at is null
                and s.image_version is not null
                and exists (select 1 from public.listed_creators c where c.user_id = p.user_id)
           ), '[]'::jsonb),
           'workTitle', p.hub_work_title,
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
