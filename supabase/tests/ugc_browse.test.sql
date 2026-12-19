-- Proves UGC and influencer campaigns stay apart in creator-facing lists
-- (migration 20261220100200): browse, the open counts, the card and get_campaign.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

insert into public.users (id, auth_user_id, email, role, suspended_at) values
  ('00000000-0000-0000-0000-0000000d7001', 'd7d7d7d7-0000-0000-0000-0000000d7001', 'browse-biz@example.com', 'business', null),
  ('00000000-0000-0000-0000-0000000d7002', 'd7d7d7d7-0000-0000-0000-0000000d7002', 'browse-susp@example.com', 'business', now()),
  ('00000000-0000-0000-0000-0000000d7003', 'd7d7d7d7-0000-0000-0000-0000000d7003', 'browse-admin@example.com', 'admin', null),
  ('00000000-0000-0000-0000-0000000d7101', 'd7d7d7d7-0000-0000-0000-0000000d7101', 'browse-creator@example.com', 'influencer', null);
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000d7001', 'Browse Ltd', 'Bola Browse', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000d7002', 'Suspended Browse Ltd', 'Seyi Susp', 'Lagos', 'Ikeja');
-- A creator with a platform that no campaign in this file asks for, and a niche
-- that matches neither campaign below (so niche problems can be proved).
insert into public.influencer_profiles (user_id, display_name, state, city, niches, published) values
  ('00000000-0000-0000-0000-0000000d7101', 'Cleo Browse', 'Oyo', 'Ibadan', '{fashion}', true);
insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000d7101', 'tiktok', 'cleobrowse', '10k_50k');

-- 1 open influencer campaign, 1 open UGC, 1 draft UGC, 1 open UGC of a suspended business.
insert into public.campaigns (id, business_id, status, campaign_type, title, brief, price_kobo, places,
                              niches, applications_close_on, deliver_by, published_at, approved_at, submitted_at)
values
  ('d7000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000d7001', 'open', 'influencer', 'Browse influencer',
   'A brief that is long enough for the checks.', 500000, 2, '{beauty-and-skincare}',
   public.lagos_today() + 5, public.lagos_today() + 10, now(), now(), now()),
  ('d7000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000d7001', 'open', 'ugc', 'Browse ugc',
   'A brief that is long enough for the checks.', 500000, 2, '{beauty-and-skincare}',
   public.lagos_today() + 5, public.lagos_today() + 10, now(), now(), now()),
  ('d7000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000d7001', 'draft', 'ugc', 'Browse ugc draft',
   'A brief that is long enough for the checks.', 500000, 2, '{beauty-and-skincare}',
   public.lagos_today() + 5, public.lagos_today() + 10, null, null, null),
  ('d7000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000d7002', 'open', 'ugc', 'Browse ugc suspended',
   'A brief that is long enough for the checks.', 500000, 2, '{beauty-and-skincare}',
   public.lagos_today() + 5, public.lagos_today() + 10, now(), now(), now());
insert into public.campaign_platforms (campaign_id, platform, min_followers) values
  ('d7000000-0000-0000-0000-000000000001', 'instagram', null);
insert into public.ugc_campaign_terms (campaign_id, product, objective, content_format, deliverables_per_creator,
                                       script_mode, rights_organic_social, rights_territory)
select id, 'Shea body butter', 'Show how it feels', 'video', 2, 'creator_writes', true, 'nigeria'
  from public.campaigns where campaign_type = 'ugc' and id::text like 'd7000000%';

-- Browse -----------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d7d7d7d7-0000-0000-0000-0000000d7101"}'; -- creator

select is(
  (select array_agg(c.campaign ->> 'title' order by c.campaign ->> 'title') from public.list_open_campaigns() c),
  array['Browse influencer'], 'browse with no filter lists influencer campaigns only');
select is(
  (select array_agg(c.campaign ->> 'title') from public.list_open_campaigns(campaign_type_filter => 'ugc') c),
  array['Browse ugc'], 'the ugc filter lists open ugc campaigns only, not a draft or a suspended business''s');
select is(
  (select array_agg(c.campaign ->> 'title') from public.list_open_campaigns(campaign_type_filter => 'influencer') c),
  array['Browse influencer'], 'the influencer filter lists influencer campaigns only');
select is(
  (select count(*)::integer from public.list_open_campaigns(search => 'Browse')),
  1, 'a search with no filter still finds influencer campaigns only');
select is(
  (select count(*)::integer from public.list_open_campaigns(on_platform => 'instagram')),
  1, 'the platform filter still works on the influencer list');
select is(
  (select count(*)::integer from public.list_open_campaigns(on_platform => 'instagram', campaign_type_filter => 'ugc')),
  0, 'a ugc campaign has no platform, so a platform filter finds none');
select is(
  (select total_count from public.list_open_campaigns(campaign_type_filter => 'ugc') limit 1),
  1::bigint, 'the ugc list counts only ugc campaigns');

-- Counts -----------------------------------------------------------------------------------
reset role;
select is(public.open_campaign_count(), (
  select count(*)::integer from public.campaigns k
   where k.status = 'open' and k.campaign_type = 'influencer'
     and k.applications_close_on >= public.lagos_today()
     and public.held_places(k.id) < k.places and not public.is_suspended(k.business_id)),
  'open_campaign_count counts influencer campaigns only');
select is((select count(*)::integer from public.campaigns k
            where k.status = 'open' and k.campaign_type = 'ugc'
              and k.business_id = '00000000-0000-0000-0000-0000000d7001'), 1,
  'fixture: one open ugc campaign for the active business');
select is(public.open_ugc_campaign_count(), (
  select count(*)::integer from public.campaigns k
   where k.status = 'open' and k.campaign_type = 'ugc'
     and k.applications_close_on >= public.lagos_today()
     and public.held_places(k.id) < k.places and not public.is_suspended(k.business_id)),
  'open_ugc_campaign_count counts open ugc campaigns only');
select ok(has_function_privilege('anon', 'public.open_ugc_campaign_count()', 'execute')
      and has_function_privilege('authenticated', 'public.open_ugc_campaign_count()', 'execute'),
  'open_ugc_campaign_count is readable by anon and authenticated like its sibling');
select ok(not has_function_privilege('anon', 'public.list_open_campaigns(text, public.social_platform, boolean, integer, integer, text, text, text)', 'execute')
      and has_function_privilege('authenticated', 'public.list_open_campaigns(text, public.social_platform, boolean, integer, integer, text, text, text)', 'execute'),
  'list_open_campaigns keeps its grants: signed-in only');
select is((select count(*)::integer from pg_proc where proname = 'list_open_campaigns'
            and pronamespace = 'public'::regnamespace), 1,
  'only one list_open_campaigns signature is left');

-- The card ----------------------------------------------------------------------------------
select is(public.campaign_card((select k from public.campaigns k where id = 'd7000000-0000-0000-0000-000000000002'), null) ->> 'campaign_type',
  'ugc', 'the ugc card says campaign_type ugc');
select is(public.campaign_card((select k from public.campaigns k where id = 'd7000000-0000-0000-0000-000000000002'), null) -> 'ugc' ->> 'deliverables_per_creator',
  '2', 'the ugc card carries the terms');
select ok(not (public.campaign_card((select k from public.campaigns k where id = 'd7000000-0000-0000-0000-000000000002'), null) -> 'ugc') ? 'campaign_id',
  'the ugc object leaves out campaign_id');
select is(public.campaign_card((select k from public.campaigns k where id = 'd7000000-0000-0000-0000-000000000001'), null) ->> 'campaign_type',
  'influencer', 'the influencer card says campaign_type influencer');
select is(public.campaign_card((select k from public.campaigns k where id = 'd7000000-0000-0000-0000-000000000001'), null) -> 'ugc',
  'null'::jsonb, 'the influencer card has ugc as JSON null');

-- get_campaign -------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d7d7d7d7-0000-0000-0000-0000000d7101"}'; -- creator
select is(public.get_campaign('d7000000-0000-0000-0000-000000000002') -> 'ugc' ->> 'rights_territory',
  'nigeria', 'get_campaign gives a creator the ugc terms');
select is(public.get_campaign('d7000000-0000-0000-0000-000000000003'), null,
  'a draft ugc campaign is not visible to a creator');

-- campaign_problems -----------------------------------------------------------------------------
reset role;
select is(public.campaign_problems('d7000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000d7101'),
  '[{"code": "niche"}]'::jsonb,
  'a ugc campaign gives no platform problem, and still reports a niche mismatch');
update public.influencer_profiles set niches = '{beauty-and-skincare}' where user_id = '00000000-0000-0000-0000-0000000d7101';
select is(public.campaign_problems('d7000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000d7101'),
  '[]'::jsonb, 'a creator with a matching niche has no problems on a ugc campaign');
select is(public.campaign_problems('d7000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000d7101') -> 0 ->> 'code',
  'missing_platform', 'an influencer campaign still reports a missing platform');

-- A ugc campaign's card for a creator carries the problems list too
set local role authenticated;
set local request.jwt.claims = '{"sub": "d7d7d7d7-0000-0000-0000-0000000d7101"}';
select is(public.get_campaign('d7000000-0000-0000-0000-000000000002') -> 'problems', '[]'::jsonb,
  'the ugc card shows a qualifying creator no problems');
reset role;

select * from finish();
rollback;
