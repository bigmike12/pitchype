-- Proves who can read the sample links applicants sent (migration 20261220100600):
-- the campaign's business and admins read every applicant's links, a creator reads
-- only their own, and everyone else, a missing campaign and an influencer campaign
-- get an empty object.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(15);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000e9001', 'e9e9e9e9-0000-0000-0000-0000000e9001', 'smp-biz-a@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000e9002', 'e9e9e9e9-0000-0000-0000-0000000e9002', 'smp-biz-b@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000e9003', 'e9e9e9e9-0000-0000-0000-0000000e9003', 'smp-admin@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000e9101', 'e9e9e9e9-0000-0000-0000-0000000e9101', 'smp-cleo@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000e9102', 'e9e9e9e9-0000-0000-0000-0000000e9102', 'smp-dara@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000e9103', 'e9e9e9e9-0000-0000-0000-0000000e9103', 'smp-eze@example.com', 'influencer');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000e9001', 'Samples A Ltd', 'Ada Sample', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000e9002', 'Samples B Ltd', 'Bayo Sample', 'Lagos', 'Ikeja');

-- 1 and 2 are UGC campaigns of business A, 3 is an influencer campaign of A.
insert into public.campaigns (id, business_id, status, campaign_type, title, brief, price_kobo, places,
                              niches, applications_close_on, deliver_by, published_at, approved_at, submitted_at)
select ('e9000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-0000000e9001', 'open',
       case when n = 3 then 'influencer' else 'ugc' end,
       'Samples campaign ' || n, 'A brief that is long enough for the checks.', 500000, 5,
       '{beauty-and-skincare}', public.lagos_today() + 5, public.lagos_today() + 10, now(), now(), now()
  from generate_series(1, 3) n;

-- Cleo and Dara applied to campaign 1 (Eze did not); Cleo also applied to campaign 2 and to 3.
insert into public.applications (id, campaign_id, creator_id, status) values
  ('e9a00000-0000-0000-0000-000000000001', 'e9000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000e9101', 'submitted'),
  ('e9a00000-0000-0000-0000-000000000002', 'e9000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000e9102', 'submitted'),
  ('e9a00000-0000-0000-0000-000000000003', 'e9000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000e9101', 'submitted'),
  ('e9a00000-0000-0000-0000-000000000004', 'e9000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000e9101', 'submitted');
insert into public.application_samples (application_id, position, url, caption) values
  ('e9a00000-0000-0000-0000-000000000001', 2, 'https://www.instagram.com/reel/abc/', null),
  ('e9a00000-0000-0000-0000-000000000001', 1, 'https://www.tiktok.com/@cleo/video/1', 'A skincare review'),
  ('e9a00000-0000-0000-0000-000000000002', 1, 'https://youtu.be/dara', 'Dara''s best'),
  ('e9a00000-0000-0000-0000-000000000003', 1, 'https://youtu.be/other-campaign', null),
  ('e9a00000-0000-0000-0000-000000000004', 1, 'https://youtu.be/influencer-campaign', null);

select ok(
  not has_function_privilege('anon', 'public.application_sample_links(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.application_sample_links(uuid)', 'execute'),
  'the function is for signed-in people only');

set local role authenticated;

-- The campaign's business ----------------------------------------------------------------
set local request.jwt.claims = '{"sub": "e9e9e9e9-0000-0000-0000-0000000e9001"}';
select is(
  (select count(*)::integer from jsonb_object_keys(public.application_sample_links('e9000000-0000-0000-0000-000000000001'))),
  2, 'the business reads the links of both applicants on its campaign');
select is(
  public.application_sample_links('e9000000-0000-0000-0000-000000000001') -> 'e9a00000-0000-0000-0000-000000000001',
  '[{"url": "https://www.tiktok.com/@cleo/video/1", "caption": "A skincare review"}, {"url": "https://www.instagram.com/reel/abc/", "caption": null}]'::jsonb,
  'links come in position order with their captions');
select ok(
  not public.application_sample_links('e9000000-0000-0000-0000-000000000001') ? 'e9a00000-0000-0000-0000-000000000003',
  'and not another campaign''s applications');
select is(public.application_sample_links('e9000000-0000-0000-0000-000000000003'), '{}'::jsonb,
  'an influencer campaign answers an empty object');
select is(public.application_sample_links('e9000000-0000-0000-0000-0000000000ff'), '{}'::jsonb,
  'a campaign that does not exist answers an empty object');

-- A creator ------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "e9e9e9e9-0000-0000-0000-0000000e9101"}'; -- Cleo
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.application_sample_links('e9000000-0000-0000-0000-000000000001')) k),
  array['e9a00000-0000-0000-0000-000000000001'],
  'a creator reads only their own application''s links');
select is(
  public.application_sample_links('e9000000-0000-0000-0000-000000000001') -> 'e9a00000-0000-0000-0000-000000000001' -> 0 ->> 'caption',
  'A skincare review', 'including the caption');
select is(public.application_sample_links('e9000000-0000-0000-0000-000000000003'), '{}'::jsonb,
  'an influencer campaign answers an empty object even to a creator who applied');

set local request.jwt.claims = '{"sub": "e9e9e9e9-0000-0000-0000-0000000e9103"}'; -- Eze, did not apply
select is(public.application_sample_links('e9000000-0000-0000-0000-000000000001'), '{}'::jsonb,
  'a creator who did not apply reads nothing');

-- Strangers --------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "e9e9e9e9-0000-0000-0000-0000000e9002"}'; -- business B
select is(public.application_sample_links('e9000000-0000-0000-0000-000000000001'), '{}'::jsonb,
  'another business reads nothing');

-- An admin -------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "e9e9e9e9-0000-0000-0000-0000000e9003"}';
select is(
  (select count(*)::integer from jsonb_object_keys(public.application_sample_links('e9000000-0000-0000-0000-000000000001'))),
  2, 'an admin reads every applicant''s links');

-- No session and no table access -------------------------------------------------------------
set local request.jwt.claims = '';
select is(public.application_sample_links('e9000000-0000-0000-0000-000000000001'), '{}'::jsonb,
  'without a session the answer is empty');
reset role;
select ok(
  not has_table_privilege('authenticated', 'public.application_samples', 'select'),
  'the table itself still has no client grant');
set local role anon;
select throws_ok(
  $$ select public.application_sample_links('e9000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'a signed-out visitor may not call it');
reset role;

select * from finish();
rollback;
