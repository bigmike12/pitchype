-- Proves a creator's Hub background (migration 20261209100100): only the
-- server sets it, the public page carries its version, and only an admin
-- removes it, with a reason, a record and a notice. Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-00000000b002', 'aaaaaaaa-0000-0000-0000-000000000002', 'bayo.bg@example.com', 'influencer'),
  ('00000000-0000-0000-0000-00000000e005', 'aaaaaaaa-0000-0000-0000-000000000005', 'zara.bg@example.com', 'admin');
insert into public.influencer_profiles (user_id, display_name, state, city, slug) values
  ('00000000-0000-0000-0000-00000000b002', 'Bayo Cooks', 'Oyo', 'Ibadan', 'bayo-bg');
update public.influencer_profiles set hub_published = true
 where user_id = '00000000-0000-0000-0000-00000000b002';

set local role anon;
set local request.jwt.claims = '{}';
select is(public.hub_page('bayo-bg') -> 'hubBackgroundVersion', 'null'::jsonb,
  'a page without a background says so');
reset role;

-- The creator can't set it through their own session: only the server does.
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000002", "role": "authenticated"}';
select throws_ok($$
  update public.influencer_profiles set hub_background_version = 1
   where user_id = '00000000-0000-0000-0000-00000000b002' $$,
  '42501', null, 'a creator cannot set the version directly');
select throws_ok($$ select public.clear_hub_background('00000000-0000-0000-0000-00000000b002', 'Mine') $$,
  '42501', null, 'a creator cannot use the admin removal');
reset role;

-- What the server does after storing the picture.
update public.influencer_profiles set hub_background_version = 3
 where user_id = '00000000-0000-0000-0000-00000000b002';
select throws_ok($$
  update public.influencer_profiles set hub_background_version = 0
   where user_id = '00000000-0000-0000-0000-00000000b002' $$,
  '23514', null, 'a version is positive');

set local role anon;
select is(public.hub_page('bayo-bg') -> 'hubBackgroundVersion', '3'::jsonb,
  'the public page carries the version');
reset role;

-- Zara, an admin.
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000005", "role": "authenticated"}';
select throws_ok($$ select public.clear_hub_background('00000000-0000-0000-0000-00000000b002', 'x') $$,
  '22023', null, 'a reason of 2 to 200 characters is needed');
select is(public.clear_hub_background('00000000-0000-0000-0000-00000000b002', 'Shows a phone number'), 3,
  'an admin removes it and gets the old version back');
select is(public.clear_hub_background('00000000-0000-0000-0000-00000000b002', 'Again'), null::integer,
  'removing one that is already gone does nothing');
reset role;

select is((select hub_background_version from public.influencer_profiles
            where user_id = '00000000-0000-0000-0000-00000000b002'), null::integer,
  'the background is gone');
select is((select array_agg(kind::text) from public.moderation_events
            where user_id = '00000000-0000-0000-0000-00000000b002'),
  array['hub_background_removed'], 'the removal is recorded once');
select is((select data ->> 'note' from public.notifications
            where user_id = '00000000-0000-0000-0000-00000000b002' and kind = 'hub_background_removed'),
  'Shows a phone number', 'the creator is told, with the reason');
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-00000000b002' and kind = 'hub_background_removed'), 1,
  'once: a second removal of nothing tells nobody');

select * from finish();
rollback;
