-- Proves the database accepts Instagram (20261213200000): a creator connects an
-- Instagram account whose handle matches the profile, which verifies the handle
-- like any connection; a mismatch is refused; one creator per account; post
-- figures take Instagram rows (views only, or a miss); the same media id on
-- YouTube and Instagram is two posts; and an unknown platform is still refused.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

-- Setup, as the database owner ------------------------------------------------
-- Ada and Bola are creators with Instagram handles; Ada also has a YouTube
-- channel. Kemi is the business that hired Ada.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000ee001', 'eeeeeeee-0000-0000-0000-0000000ee001', 'ada.ig@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ee002', 'eeeeeeee-0000-0000-0000-0000000ee002', 'bola.ig@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ee003', 'eeeeeeee-0000-0000-0000-0000000ee003', 'kemi.ig@example.com', 'business');

insert into public.influencer_profiles (user_id, display_name, state, city, niches, published) values
  ('00000000-0000-0000-0000-0000000ee001', 'Ada Insta', 'Lagos', 'Yaba', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000ee002', 'Bola Insta', 'Lagos', 'Yaba', '{fashion}', true);
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000ee003', 'Kemi Insta Shop', 'Kemi A', 'Lagos', 'Ikeja');

insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000ee001', 'instagram', 'adainsta', '1k_5k'),
  ('00000000-0000-0000-0000-0000000ee001', 'youtube', 'adainsta', '1k_5k'),
  ('00000000-0000-0000-0000-0000000ee002', 'instagram', 'bolainsta', '1k_5k');

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at)
values ('ee000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000ee003', 'open',
        'Insta figures', 'A brief that is long enough for the checks.', 5000000, 5,
        public.lagos_today() + 10, public.lagos_today() + 30, now(), now());
insert into public.applications (id, campaign_id, creator_id, status) values
  ('ee000000-0000-0000-0000-0000000a0001', 'ee000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-0000000ee001', 'approved');
insert into public.engagements
  (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by, status)
values ('ee000000-0000-0000-0000-0000000e0001', 'ee000000-0000-0000-0000-0000000a0001',
        'ee000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000ee003',
        '00000000-0000-0000-0000-0000000ee001', 5000000, now() + interval '48 hours', 'in_progress');
insert into public.submissions (engagement_id, round, links, review_deadline_at) values
  ('ee000000-0000-0000-0000-0000000e0001', 1,
   '{https://www.instagram.com/reel/abc/,https://www.youtube.com/watch?v=abc}', now() + interval '7 days');

-- Connecting ------------------------------------------------------------------

set local role service_role;

select lives_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000ee001', 'instagram', 'ig-ada', 'AdaInsta',
       array['instagram_business_basic'], 'v1:a', 'v1:r', now(), now(), 2500) $$,
  'a creator connects an Instagram account whose handle matches');

reset role;
select results_eq(
  $$ select status::text, source, handle, follower_count_seen
       from public.verification_requests
      where user_id = '00000000-0000-0000-0000-0000000ee001' and platform = 'instagram' $$,
  $$ values ('verified', 'connected', 'adainsta', 2500) $$,
  'which verifies the handle, source connected');

set local role service_role;
select throws_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000ee002', 'instagram', 'ig-bola', 'someoneelse',
       array['instagram_business_basic'], 'v1:a', 'v1:r', now(), now(), 900) $$,
  'P0001', 'handle_mismatch', 'a mismatched handle is refused');
select throws_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000ee002', 'instagram', 'ig-ada', 'bolainsta',
       array['instagram_business_basic'], 'v1:a', 'v1:r', now(), now(), 900) $$,
  'P0001', 'account_connected_elsewhere', 'a second creator cannot connect the same Instagram account');

-- Post figures ----------------------------------------------------------------

select lives_ok(
  $$ select public.record_post_snapshots('ee000000-0000-0000-0000-0000000e0001',
       '[{"platform": "instagram", "post_id": "abc", "url": "https://www.instagram.com/reel/abc/", "views": 700}]') $$,
  'an Instagram row with only views is accepted');

reset role;
select results_eq(
  $$ select platform::text, views, likes, comments, shares from public.post_metric_snapshots
      where engagement_id = 'ee000000-0000-0000-0000-0000000e0001' $$,
  $$ values ('instagram', 700::bigint, null::bigint, null::bigint, null::bigint) $$,
  'the counts it left out are null, not zero');

insert into public.social_connections
  (user_id, platform, external_id, handle, access_token_enc, refresh_token_enc,
   access_expires_at, refresh_expires_at)
values ('00000000-0000-0000-0000-0000000ee001', 'youtube', 'UC-ada', 'adainsta',
        'v1:a', 'v1:r', now(), now());

set local role service_role;
select lives_ok(
  $$ select public.record_post_snapshots('ee000000-0000-0000-0000-0000000e0001',
       '[{"platform": "youtube", "post_id": "abc", "url": "https://www.youtube.com/watch?v=abc", "views": 40}]') $$,
  'a YouTube video with the same id is accepted');

set local role authenticated;
-- Read as Ada, who owns the figures: a business sees them only with her consent
-- (post_figures_sharing.test.sql), and never YouTube's.
set local request.jwt.claims = '{"sub": "eeeeeeee-0000-0000-0000-0000000ee001"}';
select results_eq(
  $$ select platform::text, views from public.hire_post_figures(
       '{ee000000-0000-0000-0000-0000000e0001}') order by platform $$,
  $$ values ('instagram', 700::bigint), ('youtube', 40::bigint) $$,
  'the same id on YouTube and Instagram is two posts');

reset role;
set local request.jwt.claims = '{}';
set local role service_role;
select lives_ok(
  $$ select public.record_post_snapshots('ee000000-0000-0000-0000-0000000e0001',
       '[{"platform": "instagram", "post_id": "abc", "url": "https://www.instagram.com/reel/abc/", "found": false}]') $$,
  'an Instagram miss with no counts is accepted');

reset role;
set local request.jwt.claims = '{"sub": "eeeeeeee-0000-0000-0000-0000000ee001"}';
set local role authenticated;
select results_eq(
  $$ select platform::text from public.hire_post_figures('{ee000000-0000-0000-0000-0000000e0001}') $$,
  $$ values ('youtube') $$,
  'and takes down only the Instagram post');

-- Unknown platform ------------------------------------------------------------

reset role;
set local request.jwt.claims = '{}';
-- Assumes X has no connect design; when it gets one, pick another unsupported value or widen deliberately.
select throws_ok(
  $$ insert into public.social_connections
       (user_id, platform, external_id, handle, access_token_enc, refresh_token_enc,
        access_expires_at, refresh_expires_at)
     values ('00000000-0000-0000-0000-0000000ee002', 'x', 'x-1', 'bolainsta',
             'v1:a', 'v1:r', now(), now()) $$,
  '23514', null, 'a platform with no connection design (X) is still refused');
select is(
  (select count(*)::int from public.social_connections where platform = 'instagram'),
  1, 'and only the one Instagram connection exists');

select * from finish();
rollback;
