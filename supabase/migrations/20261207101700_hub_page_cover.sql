-- The Hub redesign (docs/superpowers/specs/2026-12-03-hub-redesign-design.md
-- §5.5): the page's header shows the creator's marketplace cover, so
-- hub_page() also returns where it lives (a null version: no cover). Nothing
-- else changes; the body is 20261207100200_creator_hub.sql's.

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

revoke all on function public.hub_page(text) from public;
grant execute on function public.hub_page(text) to anon, authenticated, service_role;
