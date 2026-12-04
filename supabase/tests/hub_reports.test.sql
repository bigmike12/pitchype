-- Proves a visitor can report a creator from their Hub (migration
-- 20261207100400_report_hub). Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(5);

-- Gbenga has only a Hub (no marketplace listing); Hauwa's Hub is off and she
-- isn't listed; Ifeoma is listed in the marketplace and has no Hub.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000a0001', 'bbbbbbbb-0000-0000-0000-000000000001', 'gbenga@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000a0002', 'bbbbbbbb-0000-0000-0000-000000000002', 'hauwa@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000a0003', 'bbbbbbbb-0000-0000-0000-000000000003', 'ifeoma@example.com', 'influencer');

insert into public.influencer_profiles (user_id, display_name, state, city, slug) values
  ('00000000-0000-0000-0000-0000000a0001', 'Gbenga', 'Lagos', 'Yaba', 'gbenga-hub'),
  ('00000000-0000-0000-0000-0000000a0002', 'Hauwa', 'Kano', 'Kano', 'hauwa-off'),
  ('00000000-0000-0000-0000-0000000a0003', 'Ifeoma', 'Enugu', 'Enugu', 'ifeoma-listed');
update public.influencer_profiles set hub_published = true
 where user_id = '00000000-0000-0000-0000-0000000a0001';
insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000a0003', 'instagram', 'ifeoma', '1k_5k');
update public.influencer_profiles set published = true, niches = '{food-and-drinks}'
 where user_id = '00000000-0000-0000-0000-0000000a0003';

set local role anon;
set local request.jwt.claims = '{}';

select lives_ok($$ select public.report_creator('gbenga-hub', 'spam_or_scam', 'Odd links') $$,
  'a creator with only a published Hub can be reported');
select lives_ok($$ select public.report_creator('ifeoma-listed', 'spam_or_scam') $$,
  'a creator listed in the marketplace can still be reported');
select throws_ok($$ select public.report_creator('hauwa-off', 'spam_or_scam') $$,
  'P0002', null, 'a creator with no Hub and no listing cannot be reported');

reset role;
update public.influencer_profiles set hidden_at = now(), hidden_reason = 'Test'
 where user_id = '00000000-0000-0000-0000-0000000a0001';
set local role anon;
select throws_ok($$ select public.report_creator('gbenga-hub', 'spam_or_scam') $$,
  'P0002', null, 'a hidden creator''s Hub cannot be reported');

reset role;
select is((select count(*)::int from public.profile_reports
            where user_id = '00000000-0000-0000-0000-0000000a0001' and details = 'Odd links'), 1,
  'the Hub report is stored like any other');

select * from finish();
rollback;
