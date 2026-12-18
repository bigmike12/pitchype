-- Proves the hub's settings, links and public read (migration
-- 20261207100200_creator_hub). Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(52);

-- Setup, as the database owner ------------------------------------------------
-- Bayo has a published hub; Chidi's hub is off; Efe is hidden by an admin;
-- Funmi is suspended. Dayo is an admin.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-00000000b002', 'aaaaaaaa-0000-0000-0000-000000000002', 'bayo@example.com', 'influencer'),
  ('00000000-0000-0000-0000-00000000c003', 'aaaaaaaa-0000-0000-0000-000000000003', 'chidi@example.com', 'influencer'),
  ('00000000-0000-0000-0000-00000000d004', 'aaaaaaaa-0000-0000-0000-000000000004', 'dayo@example.com', 'admin'),
  ('00000000-0000-0000-0000-00000000e005', 'aaaaaaaa-0000-0000-0000-000000000005', 'efe@example.com', 'influencer'),
  ('00000000-0000-0000-0000-00000000f006', 'aaaaaaaa-0000-0000-0000-000000000006', 'funmi@example.com', 'influencer');

insert into public.influencer_profiles (user_id, display_name, state, city, slug, bio, starting_rate_kobo) values
  ('00000000-0000-0000-0000-00000000b002', 'Bayo Cooks', 'Oyo', 'Ibadan', 'bayo-cooks', 'I cook.', 2500000),
  ('00000000-0000-0000-0000-00000000c003', 'Chidi', 'Lagos', 'Yaba', 'chidi-styles', null, null),
  ('00000000-0000-0000-0000-00000000e005', 'Efe', 'Edo', 'Benin', 'efe-sings', null, null),
  ('00000000-0000-0000-0000-00000000f006', 'Funmi', 'Lagos', 'Ikeja', 'funmi-dances', null, null);

update public.influencer_profiles set hub_published = true
 where user_id in ('00000000-0000-0000-0000-00000000b002', '00000000-0000-0000-0000-00000000e005',
                   '00000000-0000-0000-0000-00000000f006');
update public.influencer_profiles set hidden_at = now(), hidden_reason = 'Test'
 where user_id = '00000000-0000-0000-0000-00000000e005';
update public.users set suspended_at = now() where id = '00000000-0000-0000-0000-00000000f006';

insert into public.influencer_platforms (user_id, platform, handle, follower_range, show_on_hub) values
  ('00000000-0000-0000-0000-00000000b002', 'instagram', 'bayocooks', '10k_50k', true),
  ('00000000-0000-0000-0000-00000000b002', 'tiktok', 'bayo.secret', '1k_5k', false);
insert into public.hub_social_links (user_id, platform, url) values
  ('00000000-0000-0000-0000-00000000b002', 'website', 'https://bayo.example.com');

-- The public read ------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{}';

select isnt(public.hub_page('bayo-cooks'), null, 'a published hub is readable');
select is(public.hub_page('chidi-styles'), null, 'an unpublished hub reads as nothing');
select is(public.hub_page('efe-sings'), null, 'a hidden creator''s hub reads as nothing');
select is(public.hub_page('funmi-dances'), null, 'a suspended creator''s hub reads as nothing');
select is(public.hub_page('nobody-here'), null, 'an unknown handle reads as nothing');

select is(public.hub_page('bayo-cooks') ->> 'handle', 'bayo-cooks', 'the page carries the handle');
select is(public.hub_page('bayo-cooks') ->> 'displayName', 'Bayo Cooks', 'and the display name');
select is(public.hub_page('bayo-cooks') ->> 'theme', 'porcelain', 'the default theme is porcelain');
select is(public.hub_page('bayo-cooks') -> 'sections', '["socials", "links", "rate_card", "work", "hype", "work_with_me"]'::jsonb,
  'the default sections, in order, with the rate card after the links and Work after it');
select is((public.hub_page('bayo-cooks') ->> 'hypeEnabled')::boolean, false, 'Hype is off by default');
select ok(public.hub_page('bayo-cooks') ? 'cover', 'the page has a cover field');
reset role;
update public.influencer_profiles set cover_version = 3 where slug = 'bayo-cooks';
select is(public.hub_page('bayo-cooks') -> 'cover' ->> 'mediaKey',
  (select media_key::text from public.influencer_profiles where slug = 'bayo-cooks'),
  'the cover carries the media key it lives under');
set local role anon;
select is((public.hub_page('bayo-cooks') -> 'cover' ->> 'coverVersion')::int, 3,
  'and the cover version');
select ok(public.hub_page('bayo-cooks') -> 'socials' @> '[{"platform": "instagram", "handle": "bayocooks"}]',
  'a platform shown on the hub is listed');
select ok(not (public.hub_page('bayo-cooks')::text like '%bayo.secret%'),
  'a platform not shown on the hub is absent');
select ok(public.hub_page('bayo-cooks') -> 'socials' @> '[{"platform": "website", "url": "https://bayo.example.com"}]',
  'other social links are listed');
select ok(not (public.hub_page('bayo-cooks') ?| array['email', 'legal_name', 'starting_rate_kobo', 'userId']),
  'the page never carries email, legal name, rate or user id');
select ok(not (public.hub_page('bayo-cooks')::text like '%bayo@example.com%'), 'no email anywhere in it');
select ok(not (public.hub_page('bayo-cooks')::text like '%2500000%'), 'no rate anywhere in it');

select throws_ok($$ select * from public.hub_links $$, '42501', null, 'visitors cannot read links directly');
select throws_ok($$ select * from public.hub_social_links $$, '42501', null,
  'visitors cannot read social links directly');

select is((select count(*)::int from public.list_hub_handles() where handle in
            ('bayo-cooks', 'chidi-styles', 'efe-sings', 'funmi-dances')), 1,
  'the sitemap lists only visible, published hubs');

-- Bayo edits his hub ------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000002"}';

select lives_ok($$
  insert into public.hub_links (user_id, title, url, featured, position)
  select '00000000-0000-0000-0000-00000000b002', 'Link ' || n, 'https://example.com/' || n, n = 1, n
    from generate_series(1, 20) n $$,
  'Bayo adds 20 links, one featured');
select throws_ok($$
  insert into public.hub_links (user_id, title, url, position)
  values ('00000000-0000-0000-0000-00000000b002', 'One more', 'https://example.com/21', 21) $$,
  '23514', null, 'a 21st link is refused');
select throws_ok($$
  update public.hub_links set featured = true
   where user_id = '00000000-0000-0000-0000-00000000b002' and position = 2 $$,
  '23505', null, 'a second featured link is refused');
select throws_ok($$
  insert into public.hub_links (user_id, title, url, position)
  values ('00000000-0000-0000-0000-00000000c003', 'Not mine', 'https://example.com', 1) $$,
  '42501', null, 'Bayo cannot add a link to Chidi''s hub');
select throws_ok($$
  update public.hub_links set url = 'http://example.com'
   where user_id = '00000000-0000-0000-0000-00000000b002' and position = 3 $$,
  '23514', null, 'a link must be https');

select is(jsonb_array_length(public.hub_page('bayo-cooks') -> 'links'), 20, 'the page shows his 20 links');
select is(public.hub_page('bayo-cooks') -> 'links' -> 0 ->> 'title', 'Link 1', 'in position order');

select lives_ok($$
  update public.influencer_profiles
     set hub_theme = 'midnight', hub_accent = 'coral', hub_sections = '{links,socials}', hype_enabled = true
   where user_id = '00000000-0000-0000-0000-00000000b002' $$,
  'Bayo changes his theme, accent, sections and Hype');
select throws_ok($$
  update public.influencer_profiles set hub_sections = '{links,links}'
   where user_id = '00000000-0000-0000-0000-00000000b002' $$,
  '23514', null, 'a repeated section is refused');
select throws_ok($$
  update public.influencer_profiles set hub_sections = '{links,shop}'
   where user_id = '00000000-0000-0000-0000-00000000b002' $$,
  '23514', null, 'an unknown section is refused');
select throws_ok($$
  update public.influencer_profiles set hype_early_release_blocked_at = null
   where user_id = '00000000-0000-0000-0000-00000000b002' $$,
  '42501', null, 'a creator cannot touch the early-release block');
select lives_ok($$
  update public.influencer_platforms set show_on_hub = false
   where user_id = '00000000-0000-0000-0000-00000000b002' and platform = 'instagram' $$,
  'Bayo can hide a platform from his hub');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000003"}';
select is((select count(*)::int from public.hub_links), 0, 'Chidi sees none of Bayo''s links');

-- A hub cannot be published without a handle.
reset role;
select throws_ok($$
  insert into public.influencer_profiles (user_id, display_name, state, city, hub_published)
  values ('00000000-0000-0000-0000-00000000d004', 'No Handle', 'Lagos', 'Ikeja', true) $$,
  '23514', null, 'a hub needs a handle to be published');

-- Saving the whole list at once (migration 20261207100300) ----------------------
reset role;
delete from public.hub_links where user_id = '00000000-0000-0000-0000-00000000b002';
insert into public.hub_links (id, user_id, title, url, position) values
  ('11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000b002', 'First', 'https://example.com/1', 1),
  ('11111111-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000b002', 'Second', 'https://example.com/2', 2);
insert into public.hub_links (id, user_id, title, url, position) values
  ('22222222-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000c003', 'Chidi''s', 'https://example.com/c', 1);
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000002"}';

select lives_ok($$ select public.save_hub_links('[
  {"id": "11111111-0000-0000-0000-000000000002", "title": "Second, now first", "url": "https://example.com/2", "featured": true},
  {"title": "Brand new", "url": "https://example.com/new", "featured": false}
]'::jsonb) $$, 'Bayo saves a reordered list with one new link');
select results_eq(
  $$ select title, featured from public.hub_links
      where user_id = '00000000-0000-0000-0000-00000000b002' order by position $$,
  $$ values ('Second, now first', true), ('Brand new', false) $$,
  'the list is replaced in the new order, the first link deleted');
select is((select position::int from public.hub_links where id = '11111111-0000-0000-0000-000000000002'), 1,
  'a kept link keeps its id and moves');
select throws_ok($$ select public.save_hub_links(
  (select jsonb_agg(jsonb_build_object('title', 'L' || n, 'url', 'https://example.com/' || n, 'featured', false))
     from generate_series(1, 21) n)) $$,
  '23514', null, '21 links are refused');
select throws_ok($$ select public.save_hub_links('[
  {"title": "A", "url": "https://example.com/a", "featured": true},
  {"title": "B", "url": "https://example.com/b", "featured": true}
]'::jsonb) $$, '23514', null, 'two featured links are refused');
select is((select count(*)::int from public.hub_links where user_id = '00000000-0000-0000-0000-00000000b002'), 2,
  'a refused save changes nothing');
select lives_ok($$ select public.save_hub_links('[
  {"id": "22222222-0000-0000-0000-000000000001", "title": "Taken over", "url": "https://evil.example.com", "featured": false}
]'::jsonb) $$, 'naming another creator''s link id only adds a link of his own');
reset role;
select is((select title from public.hub_links where id = '22222222-0000-0000-0000-000000000001'), 'Chidi''s',
  'Chidi''s link is untouched');

-- The rate card on the page (migration 20261207102200) ----------------------------
select ok(public.hub_sections_valid(array['links', 'rate_card']), 'rate_card is a known section');
select is((select column_default from information_schema.columns
            where table_schema = 'public' and table_name = 'influencer_profiles' and column_name = 'hub_sections'),
  '''{socials,links,rate_card,work,hype,work_with_me}''::text[]', 'new pages start with the rate card and Work on');

-- Bayo has no lines yet, then three (one switched off), but his marketplace
-- profile is not published: the card shows only for a listed creator.
set local role anon;
set local request.jwt.claims = '{}';
select is(public.hub_page('bayo-cooks') -> 'rateCard', '[]'::jsonb, 'no lines is an empty card');
reset role;
insert into public.rate_card_lines (user_id, platform, kind, price_kobo, turnaround_days, note, position, active) values
  ('00000000-0000-0000-0000-00000000b002', 'instagram', 'reel', 4000000, 5, 'One reshoot', 1, true),
  ('00000000-0000-0000-0000-00000000b002', 'instagram', 'post', 2500000, 7, null, 2, false),
  ('00000000-0000-0000-0000-00000000b002', 'tiktok', 'video', 6000000, 3, null, 3, true);
set local role anon;
select is(public.hub_page('bayo-cooks') -> 'rateCard', '[]'::jsonb,
  'lines of a creator who is not listed in the marketplace are not shown');
reset role;
update public.influencer_profiles set niches = '{food-and-drinks}', published = true
 where user_id = '00000000-0000-0000-0000-00000000b002';
set local role anon;
select is(jsonb_array_length(public.hub_page('bayo-cooks') -> 'rateCard'), 2,
  'once listed, the active lines show and the switched-off one does not');
select is((public.hub_page('bayo-cooks') -> 'rateCard' -> 0) - 'id',
  '{"platform": "instagram", "kind": "reel", "priceKobo": 4000000, "turnaroundDays": 5, "note": "One reshoot"}'::jsonb,
  'a line carries platform, kind, price, days and note, in position order');
select is(public.hub_page('bayo-cooks') -> 'rateCard' -> 1 ->> 'kind', 'video', 'and the next line follows');
reset role;

-- The admin ------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000004"}';
select is((select count(*)::int from public.hub_links
            where user_id = '00000000-0000-0000-0000-00000000b002'), 1, 'an admin sees every link');

select * from finish();
rollback;
