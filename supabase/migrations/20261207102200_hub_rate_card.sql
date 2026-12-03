-- The rate card on the Hub (design §5.3 in
-- docs/superpowers/specs/2026-12-03-rate-card-design.md). `rate_card` joins the
-- page's sections: a creator can move it or switch it off like Links, new
-- pages start with it on, and hub_page() carries the creator's active lines
-- (public_rate_card(), 20261207101800) so the page reads one answer.

create or replace function public.hub_sections_valid(sections text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select sections <@ array['socials', 'links', 'rate_card', 'hype', 'work_with_me', 'supporters']
     and cardinality(sections) = (select count(distinct s) from unnest(sections) as s)
$$;

alter table public.influencer_profiles
  alter column hub_sections set default '{socials,links,rate_card,hype,work_with_me}';

-- Pages that already exist get the card too, right after their Links, or at
-- the end when they've taken Links off. A creator with no lines shows nothing
-- on the page, and the editor lets them turn it off.
update public.influencer_profiles
   set hub_sections = case
         when array_position(hub_sections, 'links') is not null
           then hub_sections[1:array_position(hub_sections, 'links')]
                || array['rate_card']
                || hub_sections[array_position(hub_sections, 'links') + 1:]
         else hub_sections || array['rate_card']
       end
 where not ('rate_card' = any (hub_sections));

-- Body as 20261207101700_hub_page_cover.sql, plus rateCard.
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
