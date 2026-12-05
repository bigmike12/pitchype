-- Proves a creator's own Hub colours: all four or none, hex only, theirs to
-- set, and carried on the public page (migration
-- 20261208100100_hub_custom_colours). Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-00000000b002', 'aaaaaaaa-0000-0000-0000-000000000002', 'bayo@example.com', 'influencer'),
  ('00000000-0000-0000-0000-00000000c003', 'aaaaaaaa-0000-0000-0000-000000000003', 'chidi@example.com', 'influencer');
insert into public.influencer_profiles (user_id, display_name, state, city, slug) values
  ('00000000-0000-0000-0000-00000000b002', 'Bayo Cooks', 'Oyo', 'Ibadan', 'bayo-cooks'),
  ('00000000-0000-0000-0000-00000000c003', 'Chidi', 'Lagos', 'Yaba', 'chidi-styles');
update public.influencer_profiles set hub_published = true
 where user_id = '00000000-0000-0000-0000-00000000b002';

set local role anon;
set local request.jwt.claims = '{}';
select is(public.hub_page('bayo-cooks') -> 'colours', 'null'::jsonb,
  'a page on its theme''s colours has none of its own');
reset role;

-- Bayo sets his colours through his own session.
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000002", "role": "authenticated"}';
select lives_ok($$
  update public.influencer_profiles
     set hub_colour_background = '#1d3fd1', hub_colour_text = '#ffffff',
         hub_colour_button = '#f4e7c3', hub_colour_button_text = '#1d3fd1'
   where user_id = '00000000-0000-0000-0000-00000000b002' $$,
  'a creator sets their own four colours');
select throws_ok($$
  update public.influencer_profiles set hub_colour_text = null
   where user_id = '00000000-0000-0000-0000-00000000b002' $$,
  '23514', null, 'colours are all four or none');
select throws_ok($$
  update public.influencer_profiles set hub_colour_button = 'red'
   where user_id = '00000000-0000-0000-0000-00000000b002' $$,
  '23514', null, 'a colour must be #rrggbb');
select throws_ok($$
  update public.influencer_profiles set hub_colour_button = '#F4E7C3'
   where user_id = '00000000-0000-0000-0000-00000000b002' $$,
  '23514', null, 'stored lowercase, as the app sends it');

-- Chidi can't touch Bayo's page.
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000003", "role": "authenticated"}';
update public.influencer_profiles set hub_colour_background = '#000000', hub_colour_text = '#ffffff',
       hub_colour_button = '#ffffff', hub_colour_button_text = '#000000'
 where user_id = '00000000-0000-0000-0000-00000000b002';
reset role;
select is((select hub_colour_background from public.influencer_profiles
            where user_id = '00000000-0000-0000-0000-00000000b002'), '#1d3fd1',
  'another creator cannot change them');

set local role anon;
set local request.jwt.claims = '{}';
select is(public.hub_page('bayo-cooks') -> 'colours',
  '{"background": "#1d3fd1", "text": "#ffffff", "button": "#f4e7c3", "buttonText": "#1d3fd1"}'::jsonb,
  'the public page carries the four colours');
reset role;

-- Back to the theme's colours.
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000002", "role": "authenticated"}';
select lives_ok($$
  update public.influencer_profiles
     set hub_colour_background = null, hub_colour_text = null,
         hub_colour_button = null, hub_colour_button_text = null
   where user_id = '00000000-0000-0000-0000-00000000b002' $$,
  'a creator can go back to the theme''s colours');
reset role;
set local role anon;
select is(public.hub_page('bayo-cooks') -> 'colours', 'null'::jsonb,
  'and the page has none of its own again');

select * from finish();
rollback;
