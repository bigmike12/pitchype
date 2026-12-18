-- Proves the Work section on the Creator Hub (migration 20261218100400_hub_work):
-- the section is valid, new pages start with it, and hub_page() carries a
-- creator's visible samples only while they are listed, never a post link.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

-- Kemi is listed (published, with a platform); Uche's hub is published but her
-- marketplace profile is a draft, so she is not listed.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000f1d03', 'f1f1f1f1-0000-0000-0000-000000000d03', 'zara-work@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000f1b01', 'f1f1f1f1-0000-0000-0000-000000000b01', 'kemi-work@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000f1c02', 'f1f1f1f1-0000-0000-0000-000000000c02', 'uche-work@example.com', 'influencer');
insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published) values
  ('00000000-0000-0000-0000-0000000f1b01', 'Kemi', 'Lagos', 'Yaba', 'kemi-work', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000f1c02', 'Uche', 'Enugu', 'Enugu', 'uche-work', '{travel}', false);
insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000f1b01', 'instagram', 'kemiworkxq', '5k_10k'),
  ('00000000-0000-0000-0000-0000000f1c02', 'x', 'ucheworkxq', '1k_5k');
update public.influencer_profiles set hub_published = true
 where user_id in ('00000000-0000-0000-0000-0000000f1b01', '00000000-0000-0000-0000-0000000f1c02');

-- Kemi: position 0 shown, 1 taken down by an admin, 2 still without a picture,
-- 3 shown (inserted first, so ordering by position is tested).
insert into public.portfolio_samples (user_id, position, image_version, caption, platform, post_url) values
  ('00000000-0000-0000-0000-0000000f1b01', 3, 1, 'Second shown', null, null),
  ('00000000-0000-0000-0000-0000000f1b01', 0, 1, 'First shown', 'instagram', 'https://www.instagram.com/p/AbC123/');
insert into public.portfolio_samples (user_id, position, image_version, caption, hidden_at, hidden_reason, hidden_by) values
  ('00000000-0000-0000-0000-0000000f1b01', 1, 1, 'Taken down', now(), 'Test', '00000000-0000-0000-0000-0000000f1d03');
insert into public.portfolio_samples (user_id, position, caption) values
  ('00000000-0000-0000-0000-0000000f1b01', 2, 'No picture yet');
insert into public.portfolio_samples (user_id, position, image_version, caption) values
  ('00000000-0000-0000-0000-0000000f1c02', 0, 1, 'Not listed');

-- The section ---------------------------------------------------------------------
select ok(public.hub_sections_valid('{links,work}'), 'work is a valid section');
select ok(not public.hub_sections_valid('{links,shop}'), 'an unknown section is still refused');
select ok(not public.hub_sections_valid('{work,work}'), 'and a repeated one');
select ok((select 'work' = any (hub_sections) from public.influencer_profiles
            where user_id = '00000000-0000-0000-0000-0000000f1b01'),
  'a new page starts with Work on');

-- What the public page carries ------------------------------------------------------
set local role anon;
select is(jsonb_array_length(public.hub_page('kemi-work') -> 'workSamples'), 2,
  'a listed creator shows her two visible samples, not the taken-down or picture-less ones');
select is(public.hub_page('kemi-work') -> 'workSamples' -> 0 ->> 'caption', 'First shown',
  'they come in position order');
select is(public.hub_page('kemi-work') -> 'workSamples' -> 1 ->> 'caption', 'Second shown',
  'and the second follows');
select is(public.hub_page('kemi-work') -> 'workSamples' -> 0 -> 'postUrl', 'null'::jsonb,
  'a post link is not in the answer while the switch is off');
select is(public.hub_page('uche-work') -> 'workSamples', '[]'::jsonb,
  'a creator who is not listed shows no samples');
reset role;

-- With the switch on, only the samples that have a link carry one.
reset role;
update public.influencer_profiles set hub_work_links = true
 where user_id = '00000000-0000-0000-0000-0000000f1b01';
set local role anon;
select is(public.hub_page('kemi-work') -> 'workSamples' -> 0 ->> 'postUrl',
  'https://www.instagram.com/p/AbC123/',
  'with post links switched on the sample''s link is carried');
select is(public.hub_page('kemi-work') -> 'workSamples' -> 1 -> 'postUrl', 'null'::jsonb,
  'and a sample without a link still has none');
reset role;

-- The owner's name for the section ---------------------------------------------------
select is(public.hub_page('kemi-work') -> 'workTitle', 'null'::jsonb,
  'with no title set the page carries null, so the page says "Work"');
update public.influencer_profiles set hub_work_title = 'Music videos'
 where user_id = '00000000-0000-0000-0000-0000000f1b01';
select is(public.hub_page('kemi-work') ->> 'workTitle', 'Music videos',
  'a title the owner set is carried');
select throws_ok(
  $$ update public.influencer_profiles set hub_work_title = ''
      where user_id = '00000000-0000-0000-0000-0000000f1b01' $$,
  '23514', null, 'a blank title is refused (blank means null)');
select throws_ok(
  $$ update public.influencer_profiles set hub_work_title = repeat('a', 41)
      where user_id = '00000000-0000-0000-0000-0000000f1b01' $$,
  '23514', null, 'and so is one over 40 characters');

-- A taken-down sample stays out even though its row remains.
select is((select count(*)::int from public.portfolio_samples
            where user_id = '00000000-0000-0000-0000-0000000f1b01' and hidden_at is not null), 1,
  'the taken-down sample is still on record');

select * from finish();
rollback;
