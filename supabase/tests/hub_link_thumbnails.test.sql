-- Proves who can read and write Hub link thumbnails, and that a picture shows
-- only for the address it was made for (migration
-- 20261208100000_hub_link_thumbnails). Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

-- Setup, as the database owner: Bayo has a published hub with two links;
-- Chidi is another creator.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-00000000b002', 'aaaaaaaa-0000-0000-0000-000000000002', 'bayo@example.com', 'influencer'),
  ('00000000-0000-0000-0000-00000000c003', 'aaaaaaaa-0000-0000-0000-000000000003', 'chidi@example.com', 'influencer');
insert into public.influencer_profiles (user_id, display_name, state, city, slug) values
  ('00000000-0000-0000-0000-00000000b002', 'Bayo Cooks', 'Oyo', 'Ibadan', 'bayo-cooks'),
  ('00000000-0000-0000-0000-00000000c003', 'Chidi', 'Lagos', 'Yaba', 'chidi-styles');
update public.influencer_profiles set hub_published = true
 where user_id = '00000000-0000-0000-0000-00000000b002';
insert into public.hub_links (id, user_id, title, url, position) values
  ('11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000b002',
   'Recipe book', 'https://shop.example.com/book', 1),
  ('11111111-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000b002',
   'Cook-along', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 2);

-- The server records pictures ---------------------------------------------------
set local role service_role;

select is((public.set_hub_link_thumbnail('11111111-0000-0000-0000-000000000001',
            'https://shop.example.com/book', 1000) ->> 'result'), 'saved',
  'the server records a picture for a link''s current address');
select is((public.set_hub_link_thumbnail('11111111-0000-0000-0000-000000000001',
            'https://shop.example.com/book', 1001) ->> 'previous')::int, 1000,
  'a new picture answers the version it replaced, so its file can go');
select is((public.set_hub_link_thumbnail('11111111-0000-0000-0000-000000000001',
            'https://shop.example.com/book', 1001) ->> 'previous'), null,
  'the same version again replaces nothing');
select is((public.set_hub_link_thumbnail('11111111-0000-0000-0000-000000000001',
            'https://shop.example.com/old-address', 1002) ->> 'result'), 'stale',
  'a picture for an address the link no longer has is refused');
select is((public.set_hub_link_thumbnail('99999999-0000-0000-0000-000000000009',
            'https://shop.example.com/book', 1002) ->> 'result'), 'stale',
  'a picture for a link that is gone is refused');
select is((public.set_hub_link_thumbnail('11111111-0000-0000-0000-000000000002',
            'https://www.youtube.com/watch?v=dQw4w9WgXcQ', null) ->> 'result'), 'saved',
  '"no picture found" is recorded too, so the job doesn''t look again at once');

select is((select count(*)::int from public.hub_link_thumbnail_state('00000000-0000-0000-0000-00000000b002')), 2,
  'the job sees every link of the creator');
select is((select version from public.hub_link_thumbnail_state('00000000-0000-0000-0000-00000000b002')
            where link_id = '11111111-0000-0000-0000-000000000001'), 1001,
  'with the picture recorded so far');

-- Visitors see the picture only for the current address ------------------------
reset role;
set local role anon;
set local request.jwt.claims = '{}';

select is((public.hub_page('bayo-cooks') -> 'links' -> 0 ->> 'thumbnailVersion')::int, 1001,
  'the page carries the link''s picture version');
select is(public.hub_page('bayo-cooks') -> 'links' -> 1 ->> 'thumbnailVersion', null,
  'a link with no picture found has none');

reset role;
update public.hub_links set url = 'https://shop.example.com/new-book'
 where id = '11111111-0000-0000-0000-000000000001';
set local role anon;
select is(public.hub_page('bayo-cooks') -> 'links' -> 0 ->> 'thumbnailVersion', null,
  'once the link''s address changes its old picture is no longer shown');

select throws_ok($$ select * from public.hub_link_thumbnails $$, '42501', null,
  'visitors cannot read the table directly');
select throws_ok($$ select public.set_hub_link_thumbnail('11111111-0000-0000-0000-000000000001', 'https://x.example', 5) $$,
  '42501', null, 'visitors cannot record a picture');

-- Creators read their own, and can't write -----------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from public.hub_link_thumbnails), 0,
  'another creator reads none of Bayo''s pictures');
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.hub_link_thumbnails), 2,
  'Bayo reads his own links'' pictures');
select throws_ok($$ insert into public.hub_link_thumbnails (link_id, url, version)
                   values ('11111111-0000-0000-0000-000000000001', 'https://shop.example.com/new-book', 7) $$,
  '42501', null, 'a creator cannot record a picture themselves');

select * from finish();
rollback;
