-- Proves the deletion paths from 20261214100000-20261214100200: a creator with
-- audience checks can have their profile deleted once their figures are purged
-- (it could not before); the purge deletes the checks and post figures it is
-- asked to and nothing else, closes a recheck request answered by a deleted
-- check, leaves one record with counts only, and puts the append-only triggers
-- back; disconnecting or losing a YouTube connection deletes YouTube's figures
-- and TikTok's stay; a connection that needs reconnecting loses its tokens; and
-- the daily sweep ends only the connections whose tokens can't be refreshed.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(28);

-- Setup, as the database owner ------------------------------------------------
-- Ada has YouTube and TikTok connections, a check and a post figure on each, and
-- a hire. Bola has one TikTok check and no hire. Dara (YouTube) and Efe (TikTok)
-- are marked as needing reconnecting. Gbenga's token has run out; Hauwa's has not.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000fa001', 'fafafafa-0000-0000-0000-0000000fa001', 'ada.purge@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000fa002', 'fafafafa-0000-0000-0000-0000000fa002', 'bola.purge@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000fa003', 'fafafafa-0000-0000-0000-0000000fa003', 'dara.purge@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000fa004', 'fafafafa-0000-0000-0000-0000000fa004', 'efe.purge@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000fa005', 'fafafafa-0000-0000-0000-0000000fa005', 'gbenga.purge@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000fa006', 'fafafafa-0000-0000-0000-0000000fa006', 'hauwa.purge@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000fa007', 'fafafafa-0000-0000-0000-0000000fa007', 'kemi.purge@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000fa008', 'fafafafa-0000-0000-0000-0000000fa008', 'dayo.purge@example.com', 'admin');

insert into public.influencer_profiles (user_id, display_name, state, city, niches, published) values
  ('00000000-0000-0000-0000-0000000fa001', 'Ada Purge', 'Lagos', 'Yaba', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000fa002', 'Bola Purge', 'Lagos', 'Yaba', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000fa003', 'Dara Purge', 'Lagos', 'Yaba', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000fa004', 'Efe Purge', 'Lagos', 'Yaba', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000fa005', 'Gbenga Purge', 'Lagos', 'Yaba', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000fa006', 'Hauwa Purge', 'Lagos', 'Yaba', '{fashion}', true);
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000fa007', 'Kemi Purge Shop', 'Kemi A', 'Lagos', 'Ikeja');

insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000fa001', 'youtube', 'adatube', '1k_5k'),
  ('00000000-0000-0000-0000-0000000fa001', 'tiktok', 'adatok', '1k_5k'),
  ('00000000-0000-0000-0000-0000000fa002', 'tiktok', 'bolatok', '1k_5k'),
  ('00000000-0000-0000-0000-0000000fa003', 'youtube', 'daratube', '1k_5k'),
  ('00000000-0000-0000-0000-0000000fa003', 'tiktok', 'daratok', '1k_5k'),
  ('00000000-0000-0000-0000-0000000fa004', 'tiktok', 'efetok', '1k_5k'),
  ('00000000-0000-0000-0000-0000000fa005', 'tiktok', 'gbengatok', '1k_5k'),
  ('00000000-0000-0000-0000-0000000fa006', 'tiktok', 'hauwatok', '1k_5k');

insert into public.social_connections
  (user_id, platform, external_id, handle, access_token_enc, refresh_token_enc,
   access_expires_at, refresh_expires_at)
values
  ('00000000-0000-0000-0000-0000000fa001', 'youtube', 'UC-ada', 'adatube', 'v1:a', 'v1:r', now() + interval '1 hour', now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000fa001', 'tiktok', 'open-ada', 'adatok', 'v1:a', 'v1:r', now() + interval '1 hour', now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000fa002', 'tiktok', 'open-bola', 'bolatok', 'v1:a', 'v1:r', now() + interval '1 hour', now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000fa003', 'youtube', 'UC-dara', 'daratube', 'v1:a', 'v1:r', now() + interval '1 hour', now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000fa003', 'tiktok', 'open-dara', 'daratok', 'v1:a', 'v1:r', now() + interval '1 hour', now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000fa004', 'tiktok', 'open-efe', 'efetok', 'v1:a', 'v1:r', now() + interval '1 hour', now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000fa005', 'tiktok', 'open-gbenga', 'gbengatok', 'v1:a', 'v1:r', now() - interval '2 days', now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000fa006', 'tiktok', 'open-hauwa', 'hauwatok', 'v1:a', 'v1:r', now() - interval '1 hour', now() + interval '10 days');

insert into public.audience_checks
  (id, user_id, platform, handle, follower_count, recent_views, median_views, source, checked_by)
values
  ('fa000000-0000-0000-0000-0000000c0001', '00000000-0000-0000-0000-0000000fa001', 'youtube', 'adatube', 5000, '{900,1100,1000,1200,950}', 1000, 'admin', '00000000-0000-0000-0000-0000000fa008'),
  ('fa000000-0000-0000-0000-0000000c0002', '00000000-0000-0000-0000-0000000fa001', 'tiktok', 'adatok', 5000, '{900,1100,1000,1200,950}', 1000, 'admin', '00000000-0000-0000-0000-0000000fa008'),
  ('fa000000-0000-0000-0000-0000000c0003', '00000000-0000-0000-0000-0000000fa002', 'tiktok', 'bolatok', 3000, '{500,600,700,800,900}', 700, 'admin', '00000000-0000-0000-0000-0000000fa008'),
  ('fa000000-0000-0000-0000-0000000c0004', '00000000-0000-0000-0000-0000000fa003', 'youtube', 'daratube', 4000, '{800,900,1000,1100,1200}', 1000, 'admin', '00000000-0000-0000-0000-0000000fa008'),
  ('fa000000-0000-0000-0000-0000000c0005', '00000000-0000-0000-0000-0000000fa003', 'tiktok', 'daratok', 4000, '{800,900,1000,1100,1200}', 1000, 'admin', '00000000-0000-0000-0000-0000000fa008'),
  ('fa000000-0000-0000-0000-0000000c0006', '00000000-0000-0000-0000-0000000fa004', 'tiktok', 'efetok', 2000, '{300,400,500,600,700}', 500, 'admin', '00000000-0000-0000-0000-0000000fa008');

-- A recheck of Ada's YouTube that the first check answered.
insert into public.audience_recheck_requests (user_id, platform, handle, status, check_id, finished_at)
values ('00000000-0000-0000-0000-0000000fa001', 'youtube', 'adatube', 'done',
        'fa000000-0000-0000-0000-0000000c0001', now());

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at)
values ('fa000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000fa007', 'open',
        'Purge figures', 'A brief that is long enough for the checks.', 5000000, 5,
        public.lagos_today() + 10, public.lagos_today() + 30, now(), now());
insert into public.applications (id, campaign_id, creator_id, status) values
  ('fa000000-0000-0000-0000-0000000a0001', 'fa000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-0000000fa001', 'approved');
insert into public.engagements
  (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by, status)
values ('fa000000-0000-0000-0000-0000000e0001', 'fa000000-0000-0000-0000-0000000a0001',
        'fa000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000fa007',
        '00000000-0000-0000-0000-0000000fa001', 5000000, now() + interval '48 hours', 'in_progress');

insert into public.post_metric_snapshots (engagement_id, platform, post_id, url, views, likes, comments, shares, source)
values
  ('fa000000-0000-0000-0000-0000000e0001', 'youtube', 'yt1', 'https://www.youtube.com/watch?v=yt1', 500, 50, 5, null, 'connected'),
  ('fa000000-0000-0000-0000-0000000e0001', 'tiktok', 'tt1', 'https://www.tiktok.com/@adatok/video/1', 700, 70, 7, 3, 'connected');

-- The defect the purge fixes ---------------------------------------------------

select throws_ok(
  $$ delete from public.influencer_profiles where user_id = '00000000-0000-0000-0000-0000000fa002' $$,
  'P0001', 'audience_checks_append_only',
  'a profile with an audience check can not be deleted while the check is there');

-- Who may call what -------------------------------------------------------------

select ok(
  has_function_privilege('service_role',
    'public.purge_social_figures(uuid, public.social_platform, text, uuid)', 'execute')
  and not has_function_privilege('authenticated',
    'public.purge_social_figures(uuid, public.social_platform, text, uuid)', 'execute')
  and not has_function_privilege('anon',
    'public.purge_social_figures(uuid, public.social_platform, text, uuid)', 'execute'),
  'only the service role can run a purge');

select ok(
  has_function_privilege('service_role', 'public.expire_idle_social_connections()', 'execute')
  and not has_function_privilege('authenticated', 'public.expire_idle_social_connections()', 'execute')
  and not has_function_privilege('anon', 'public.expire_idle_social_connections()', 'execute'),
  'only the service role can run the idle sweep');

select throws_ok(
  $$ select public.purge_social_figures('00000000-0000-0000-0000-0000000fa002', null, ' ', null) $$,
  'P0001', 'purge_reason_required',
  'a purge needs a reason');

-- A purge of one platform -----------------------------------------------------------

select is(
  (select row(checks_deleted, figures_deleted)::text
     from public.purge_social_figures('00000000-0000-0000-0000-0000000fa001', 'youtube', 'creator asked', null)),
  '(1,1)',
  'a YouTube purge deletes that platform''s check and post figure and says how many');

select is(
  (select count(*)::int from public.audience_checks where user_id = '00000000-0000-0000-0000-0000000fa001' and platform = 'youtube'),
  0, 'Ada''s YouTube check is gone');
select is(
  (select count(*)::int from public.audience_checks where user_id = '00000000-0000-0000-0000-0000000fa001' and platform = 'tiktok'),
  1, 'Ada''s TikTok check stays');
select is(
  (select count(*)::int from public.post_metric_snapshots where platform = 'youtube'),
  0, 'her YouTube post figure is gone');
select is(
  (select count(*)::int from public.post_metric_snapshots where platform = 'tiktok'),
  1, 'her TikTok post figure stays');

select is(
  (select row(status, check_id is null)::text from public.audience_recheck_requests
    where user_id = '00000000-0000-0000-0000-0000000fa001' and platform = 'youtube'),
  '(closed,t)',
  'a recheck answered by a deleted check is closed, not left pointing at it');

select is(
  (select row(reason, detail, actor_id is null)::text from public.moderation_events
    where user_id = '00000000-0000-0000-0000-0000000fa001' and kind = 'social_data_purged'),
  '("creator asked","audience checks 1, post figures 1, youtube",t)',
  'the purge leaves one record: the reason and the counts, no figures');

select throws_ok(
  $$ delete from public.audience_checks where user_id = '00000000-0000-0000-0000-0000000fa001' $$,
  'P0001', 'audience_checks_append_only',
  'audience checks are append-only again after a purge');
select throws_ok(
  $$ delete from public.post_metric_snapshots where platform = 'tiktok' $$,
  'P0001', 'post_metric_snapshots_append_only',
  'post figures are append-only again after a purge');

-- A purge of everything, then the profile can go -----------------------------------------

select is(
  (select row(checks_deleted, figures_deleted)::text
     from public.purge_social_figures('00000000-0000-0000-0000-0000000fa002', null, 'account deletion request', null)),
  '(1,0)',
  'a purge for every platform deletes Bola''s check');

select lives_ok(
  $$ delete from public.influencer_profiles where user_id = '00000000-0000-0000-0000-0000000fa002' $$,
  'the profile can be deleted once the figures are purged');

select is(
  (select count(*)::int from public.social_connections where user_id = '00000000-0000-0000-0000-0000000fa002'),
  0, 'deleting the profile took the connection with it');

-- Disconnecting ----------------------------------------------------------------------

insert into public.audience_checks
  (user_id, platform, handle, follower_count, recent_views, median_views, source, checked_by)
values ('00000000-0000-0000-0000-0000000fa001', 'youtube', 'adatube', 5000, '{900,1100,1000,1200,950}', 1000, 'admin', '00000000-0000-0000-0000-0000000fa008');
insert into public.post_metric_snapshots (engagement_id, platform, post_id, url, views, likes, comments, shares, source)
values ('fa000000-0000-0000-0000-0000000e0001', 'youtube', 'yt2', 'https://www.youtube.com/watch?v=yt2', 100, 10, 1, null, 'connected');

select public.delete_social_connection('00000000-0000-0000-0000-0000000fa001', 'tiktok');

select is(
  (select row(
     (select count(*) from public.audience_checks where user_id = '00000000-0000-0000-0000-0000000fa001' and platform = 'tiktok'),
     (select count(*) from public.post_metric_snapshots where platform = 'tiktok'),
     (select count(*) from public.social_connections where user_id = '00000000-0000-0000-0000-0000000fa001' and platform = 'tiktok'))::text),
  '(1,1,0)',
  'disconnecting TikTok deletes the connection and keeps the figures');

select public.delete_social_connection('00000000-0000-0000-0000-0000000fa001', 'youtube');

select is(
  (select row(
     (select count(*) from public.audience_checks where user_id = '00000000-0000-0000-0000-0000000fa001' and platform = 'youtube'),
     (select count(*) from public.post_metric_snapshots where platform = 'youtube'),
     (select count(*) from public.social_connections where user_id = '00000000-0000-0000-0000-0000000fa001' and platform = 'youtube'))::text),
  '(0,0,0)',
  'disconnecting YouTube deletes the connection and the YouTube figures');

-- A connection that needs reconnecting -------------------------------------------------

select public.mark_social_needs_reconnect(
  '00000000-0000-0000-0000-0000000fa003', 'youtube', 'refresh_refused',
  (select access_expires_at from public.social_connections
    where user_id = '00000000-0000-0000-0000-0000000fa003' and platform = 'youtube'));

select is(
  (select row(status, last_error, access_token_enc, refresh_token_enc)::text from public.social_connections
    where user_id = '00000000-0000-0000-0000-0000000fa003' and platform = 'youtube'),
  '(needs_reconnect,refresh_refused,"","")',
  'a refused YouTube connection loses its tokens');

select is(
  (select row(
     (select count(*) from public.audience_checks where user_id = '00000000-0000-0000-0000-0000000fa003' and platform = 'youtube'),
     (select count(*) from public.audience_checks where user_id = '00000000-0000-0000-0000-0000000fa003' and platform = 'tiktok'))::text),
  '(0,1)',
  'and its YouTube check is deleted while the TikTok one stays');

select is(
  (select count(*)::int from public.notifications
    where user_id = '00000000-0000-0000-0000-0000000fa003' and kind = 'social_needs_reconnect'),
  1, 'the creator is told once');

select public.mark_social_needs_reconnect(
  '00000000-0000-0000-0000-0000000fa004', 'tiktok', 'refresh_refused',
  (select access_expires_at from public.social_connections
    where user_id = '00000000-0000-0000-0000-0000000fa004' and platform = 'tiktok'));

select is(
  (select row(status, access_token_enc, refresh_token_enc)::text from public.social_connections
    where user_id = '00000000-0000-0000-0000-0000000fa004' and platform = 'tiktok'),
  '(needs_reconnect,"","")',
  'a refused TikTok connection loses its tokens too');

select is(
  (select count(*)::int from public.audience_checks where user_id = '00000000-0000-0000-0000-0000000fa004'),
  1, 'and its figures are kept');

select public.mark_social_needs_reconnect(
  '00000000-0000-0000-0000-0000000fa004', 'tiktok', 'refresh_refused', now() - interval '5 days');

select is(
  (select count(*)::int from public.notifications
    where user_id = '00000000-0000-0000-0000-0000000fa004' and kind = 'social_needs_reconnect'),
  1, 'marking a connection that is no longer connected tells no one again');

-- The daily sweep ---------------------------------------------------------------------------

select is(public.expire_idle_social_connections(), 1,
  'the sweep finds the one connection whose tokens can no longer be refreshed');

select is(
  (select row(status, last_error, access_token_enc)::text from public.social_connections
    where user_id = '00000000-0000-0000-0000-0000000fa005'),
  '(needs_reconnect,refresh_expired,"")',
  'it is marked, with its tokens emptied');

select is(
  (select status from public.social_connections where user_id = '00000000-0000-0000-0000-0000000fa006'),
  'connected',
  'a connection whose access token ran out but whose refresh token is good is left alone');

select is(public.expire_idle_social_connections(), 0, 'a second sweep finds nothing');

select * from finish();
rollback;
