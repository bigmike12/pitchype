-- Proves the post figures from 20261211100200: only the server lists a hire's
-- proof links and records readings; a reading is stored only for a running hire,
-- while the creator's connection exists and for a link on that hire; readings
-- are never changed or removed; and only the people on a hire and admins read
-- the latest one per post. And from 20261211100500: a post the platform no
-- longer returns is recorded as not found and stops being given out.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(63);

-- Setup, as the database owner ------------------------------------------------
-- Ada and Bola are businesses, Efe is an admin. Chidi and Dayo have a connected
-- TikTok; Funke has none. Chidi and Funke are hired by Ada (h1 and h2), Dayo by
-- Bola (h3).

insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000dd0' || n)::uuid,
       ('dddddddd-0000-0000-0000-0000000dd0' || n)::uuid,
       name || '.pm@example.com', role::public.user_role
  from (values
    ('01', 'ada', 'business'),
    ('02', 'bola', 'business'),
    ('03', 'efe', 'admin'),
    ('04', 'chidi', 'influencer'),
    ('05', 'dayo', 'influencer'),
    ('06', 'funke', 'influencer')
  ) as u (n, name, role);

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000dd001', 'Ada Figures Kitchen', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000dd002', 'Bola Figures Shop', 'Bola A', 'Oyo', 'Ibadan');
insert into public.influencer_profiles (user_id, display_name, state, city)
select ('00000000-0000-0000-0000-0000000dd0' || n)::uuid, name, 'Lagos', 'Yaba'
  from (values ('04', 'Chidi'), ('05', 'Dayo'), ('06', 'Funke')) as p (n, name);

insert into public.social_connections
  (user_id, platform, external_id, handle, access_token_enc, refresh_token_enc,
   access_expires_at, refresh_expires_at, sharing_consent_at)
values
  -- Chidi allows businesses he works with to see his figures (a business sees
  -- connected figures only then: connected_figures_sharing.test.sql); Dayo has not.
  ('00000000-0000-0000-0000-0000000dd004', 'tiktok', 'ext-chidi', 'chidi', 'v1:a', 'v1:r', now(), now(), now()),
  ('00000000-0000-0000-0000-0000000dd005', 'tiktok', 'ext-dayo', 'dayo', 'v1:a', 'v1:r', now(), now(), null);

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at)
select id::uuid, business::uuid, 'open', 'Figures', 'A brief that is long enough for the checks.',
       5000000, 5, public.lagos_today() + 10, public.lagos_today() + 30, now(), now()
  from (values
    ('dd000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000dd001'),
    ('dd000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000dd002')
  ) as c (id, business);

insert into public.applications (id, campaign_id, creator_id, status)
select ('dd000000-0000-0000-0000-0000000a000' || n)::uuid,
       ('dd000000-0000-0000-0000-00000000000' || campaign)::uuid,
       ('00000000-0000-0000-0000-0000000dd0' || creator)::uuid, 'approved'
  from (values (1, 1, '04'), (2, 1, '06'), (3, 2, '05')) as a (n, campaign, creator);

insert into public.engagements
  (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by, status)
select ('dd000000-0000-0000-0000-0000000e000' || right(a.id::text, 1))::uuid, a.id, a.campaign_id,
       k.business_id, a.creator_id, 5000000, now() + interval '48 hours', 'in_progress'
  from public.applications a
  join public.campaigns k on k.id = a.campaign_id
 where a.id::text like 'dd000000-%';

-- Chidi's links are split over a submission and a kickoff's evidence, with one
-- (video/2) in both.
insert into public.submissions (engagement_id, round, links, review_deadline_at) values
  ('dd000000-0000-0000-0000-0000000e0001', 1,
   '{https://www.tiktok.com/@chidi/video/1,https://www.tiktok.com/@chidi/video/2}', now() + interval '7 days'),
  ('dd000000-0000-0000-0000-0000000e0002', 1,
   '{https://www.tiktok.com/@funke/video/7}', now() + interval '7 days'),
  ('dd000000-0000-0000-0000-0000000e0003', 1,
   '{https://www.tiktok.com/@dayo/video/9}', now() + interval '7 days');
insert into public.hire_checkpoints (id, engagement_id, kind, due_at, status, evidence_at) values
  ('dd000000-0000-0000-0000-0000000c0001', 'dd000000-0000-0000-0000-0000000e0001', 'kickoff', now(), 'done', now());
insert into public.checkpoint_evidence (hire_checkpoint_id, engagement_id, author_id, links) values
  ('dd000000-0000-0000-0000-0000000c0001', 'dd000000-0000-0000-0000-0000000e0001',
   '00000000-0000-0000-0000-0000000dd004',
   '{https://www.tiktok.com/@chidi/video/2,https://example.com/chidi-blog}');

-- Grants ------------------------------------------------------------------------

select ok(
  (select bool_and(
       has_function_privilege('service_role', f, 'execute')
       and not has_function_privilege('authenticated', f, 'execute')
       and not has_function_privilege('anon', f, 'execute'))
     from unnest(array[
       'public.hire_post_links(uuid)',
       'public.record_post_snapshots(uuid, jsonb)'
     ]) as f),
  'only the server may list a hire''s links or record readings');
select ok(
  has_function_privilege('authenticated', 'public.hire_post_figures(uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.hire_post_figures(uuid[])', 'execute'),
  'signed-in people may ask for figures; visitors may not');
select ok(
  (select bool_and(not has_table_privilege(r, 'public.post_metric_snapshots', 'select, insert, update, delete'))
     from unnest(array['anon', 'authenticated', 'service_role']) as r),
  'no role reads or writes the table directly');

set local role authenticated;
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-0000000dd004"}';
select throws_ok(
  $$ select public.hire_post_links('dd000000-0000-0000-0000-0000000e0001') $$,
  '42501', null, 'the hire''s own creator cannot call the link list');
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "tiktok", "post_id": "1", "url": "https://www.tiktok.com/@chidi/video/1", "views": 999999, "likes": 1, "comments": 1, "shares": 1}]') $$,
  '42501', null, 'nor record their own figures');

-- The hire's links ----------------------------------------------------------------

set local role service_role;
set local request.jwt.claims = '{}';

select results_eq(
  $$ select l from public.hire_post_links('dd000000-0000-0000-0000-0000000e0001') as l order by l $$,
  $$ values ('https://example.com/chidi-blog'),
            ('https://www.tiktok.com/@chidi/video/1'),
            ('https://www.tiktok.com/@chidi/video/2') $$,
  'every link on this hire''s submissions and evidence, once, and no other hire''s');

-- Which hires take a reading ------------------------------------------------------

reset role;
update public.engagements set status = 'funded' where id = 'dd000000-0000-0000-0000-0000000e0001';
set local role service_role;
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "tiktok", "post_id": "1", "url": "https://www.tiktok.com/@chidi/video/1", "views": 100, "likes": 1, "comments": 1, "shares": 1}]') $$,
  'P0001', 'engagement_locked', 'a hire that has not started takes no reading');

reset role;
update public.engagements set status = 'in_progress' where id = 'dd000000-0000-0000-0000-0000000e0001';
set local role service_role;
select lives_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001', '[]'::jsonb) $$,
  'an empty reading raises nothing');
reset role;
select is(
  (select count(*)::int from public.post_metric_snapshots where engagement_id = 'dd000000-0000-0000-0000-0000000e0001'),
  0, 'and writes nothing');
set local role service_role;
select lives_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "tiktok", "post_id": "1", "url": "https://www.tiktok.com/@chidi/video/1", "views": 100, "likes": 10, "comments": 2, "shares": 1},
         {"platform": "tiktok", "post_id": "2", "url": "https://www.tiktok.com/@chidi/video/2", "views": 5000000000, "likes": 20, "comments": 4, "shares": 3}]') $$,
  'the same reading is stored once the hire is in progress');

reset role;
select results_eq(
  $$ select post_id, platform::text, source, url, views, likes, comments, shares,
            read_at between now() and clock_timestamp()
       from public.post_metric_snapshots
      where engagement_id = 'dd000000-0000-0000-0000-0000000e0001'
      order by post_id $$,
  $$ values ('1', 'tiktok', 'connected', 'https://www.tiktok.com/@chidi/video/1',
             100::bigint, 10::bigint, 2::bigint, 1::bigint, true),
            ('2', 'tiktok', 'connected', 'https://www.tiktok.com/@chidi/video/2',
             5000000000::bigint, 20::bigint, 4::bigint, 3::bigint, true) $$,
  'each row is a connected TikTok reading made now, with counts past 2^31');

update public.engagements set status = 'submitted' where id = 'dd000000-0000-0000-0000-0000000e0003';
set local role service_role;
select lives_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0003',
       '[{"platform": "tiktok", "post_id": "9", "url": "https://www.tiktok.com/@dayo/video/9", "views": 70, "likes": 7, "comments": 0, "shares": 0}]') $$,
  'a hire waiting for review is still read');

reset role;
update public.engagements set status = 'denied' where id = 'dd000000-0000-0000-0000-0000000e0003';
set local role service_role;
select lives_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0003',
       '[{"platform": "tiktok", "post_id": "9", "url": "https://www.tiktok.com/@dayo/video/9", "views": 71, "likes": 7, "comments": 0, "shares": 0}]') $$,
  'and so is one sent back');

reset role;
update public.engagements set status = 'accepted' where id = 'dd000000-0000-0000-0000-0000000e0003';
set local role service_role;
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0003',
       '[{"platform": "tiktok", "post_id": "9", "url": "https://www.tiktok.com/@dayo/video/9", "views": 72, "likes": 7, "comments": 0, "shares": 0}]') $$,
  'P0001', 'engagement_locked', 'reading stops once the hire is over');
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0009', '[]') $$,
  'P0001', 'no_such_engagement', 'no reading for a hire that does not exist');

-- Only links on the hire ----------------------------------------------------------

select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "tiktok", "post_id": "3", "url": "https://www.tiktok.com/@chidi/video/3", "views": 1, "likes": 1, "comments": 1, "shares": 1}]') $$,
  'P0001', 'link_not_on_hire', 'a video the creator never submitted is not stored');
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "tiktok", "post_id": "1", "url": "https://www.tiktok.com/@chidi/video/1", "views": 1, "likes": 1, "comments": 1, "shares": 1},
         {"platform": "tiktok", "post_id": "7", "url": "https://www.tiktok.com/@funke/video/7", "views": 1, "likes": 1, "comments": 1, "shares": 1}]') $$,
  'P0001', 'link_not_on_hire', 'nor a link from another hire, even beside a good one');
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "tiktok", "post_id": "1", "views": 1, "likes": 1, "comments": 1, "shares": 1}]') $$,
  'P0001', 'link_not_on_hire', 'nor a reading with no link');
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "tiktok", "post_id": "1", "url": "https://www.tiktok.com/@chidi/video/1", "views": -1, "likes": 1, "comments": 1, "shares": 1}]') $$,
  '23514', null, 'a count cannot be negative');

reset role;
select is(
  (select count(*) from public.post_metric_snapshots
    where engagement_id = 'dd000000-0000-0000-0000-0000000e0001'),
  2::bigint, 'a refused batch writes none of its rows');

-- Only while connected ------------------------------------------------------------

set local role service_role;
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0002',
       '[{"platform": "tiktok", "post_id": "7", "url": "https://www.tiktok.com/@funke/video/7", "views": 5, "likes": 1, "comments": 1, "shares": 1}]') $$,
  'P0001', 'no_connection', 'nothing is stored for a creator with no connection');

reset role;
insert into public.social_connections
  (user_id, platform, external_id, handle, access_token_enc, refresh_token_enc,
   access_expires_at, refresh_expires_at)
values
  ('00000000-0000-0000-0000-0000000dd006', 'tiktok', 'ext-funke', 'funke', 'v1:a', 'v1:r', now(), now());
set local role service_role;
select lives_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0002',
       '[{"platform": "tiktok", "post_id": "7", "url": "https://www.tiktok.com/@funke/video/7", "views": 5, "likes": 1, "comments": 1, "shares": 1}]') $$,
  'the same reading is stored once they are connected');

select public.delete_social_connection('00000000-0000-0000-0000-0000000dd006', 'tiktok');
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0002',
       '[{"platform": "tiktok", "post_id": "7", "url": "https://www.tiktok.com/@funke/video/7", "views": 6, "likes": 1, "comments": 1, "shares": 1}]') $$,
  'P0001', 'no_connection', 'a read that finishes after a disconnect writes nothing');

-- Append-only ---------------------------------------------------------------------

reset role;
select throws_ok(
  $$ update public.post_metric_snapshots set views = 1 $$,
  'P0001', 'post_metric_snapshots_append_only', 'a reading cannot be changed');
select throws_ok(
  $$ delete from public.post_metric_snapshots $$,
  'P0001', 'post_metric_snapshots_append_only', 'nor deleted');
select throws_ok(
  $$ truncate public.post_metric_snapshots $$,
  'P0001', 'post_metric_snapshots_append_only', 'nor truncated');

-- Reading figures -----------------------------------------------------------------
-- An older reading of video 1, which the one made above replaces, and a newer
-- one of video 2, which replaces the one made above.

insert into public.post_metric_snapshots
  (engagement_id, platform, post_id, url, views, likes, comments, shares, read_at, source)
values
  ('dd000000-0000-0000-0000-0000000e0001', 'tiktok', '1', 'https://www.tiktok.com/@chidi/video/1',
   40, 4, 0, 0, now() - interval '1 day', 'connected'),
  ('dd000000-0000-0000-0000-0000000e0001', 'tiktok', '2', 'https://www.tiktok.com/@chidi/video/2',
   5000000001, 21, 4, 3, now() + interval '1 hour', 'connected');

set local role authenticated;
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-0000000dd001"}';
select results_eq(
  $$ select post_id, views from public.hire_post_figures(
       '{dd000000-0000-0000-0000-0000000e0001}') order by post_id $$,
  $$ values ('1', 100::bigint), ('2', 5000000001::bigint) $$,
  'the business gets the latest reading of each post, not a sum');
select results_eq(
  $$ select engagement_id, post_id from public.hire_post_figures(
       '{dd000000-0000-0000-0000-0000000e0001,dd000000-0000-0000-0000-0000000e0002,dd000000-0000-0000-0000-0000000e0003}')
      order by engagement_id, post_id $$,
  $$ values ('dd000000-0000-0000-0000-0000000e0001'::uuid, '1'),
            ('dd000000-0000-0000-0000-0000000e0001'::uuid, '2') $$,
  'asking about another business''s hire returns nothing for it, and Funke, who has disconnected, shares nothing');

set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-0000000dd004"}';
select results_eq(
  $$ select post_id, views from public.hire_post_figures(
       '{dd000000-0000-0000-0000-0000000e0001,dd000000-0000-0000-0000-0000000e0002}') order by post_id $$,
  $$ values ('1', 100::bigint), ('2', 5000000001::bigint) $$,
  'the creator gets their own hire''s figures and not another creator''s');

set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-0000000dd005"}';
select is_empty(
  $$ select * from public.hire_post_figures('{dd000000-0000-0000-0000-0000000e0001}') $$,
  'a creator who is not on the hire gets nothing');
select results_eq(
  $$ select post_id from public.hire_post_figures('{dd000000-0000-0000-0000-0000000e0003}') $$,
  $$ values ('9') $$,
  'though they do get their own');

set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-0000000dd002"}';
select is_empty(
  $$ select * from public.hire_post_figures('{dd000000-0000-0000-0000-0000000e0001}') $$,
  'nor does another business');

set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-0000000dd003"}';
select is(
  (select count(*) from public.hire_post_figures(
     '{dd000000-0000-0000-0000-0000000e0001,dd000000-0000-0000-0000-0000000e0002,dd000000-0000-0000-0000-0000000e0003}')),
  4::bigint, 'an admin gets every hire asked for');

-- A post that is no longer there --------------------------------------------------
-- Chidi's video 1 has two readings by now; video 2 has two. Nothing has ever
-- been read for post 8.

reset role;
set local request.jwt.claims = '{}';
set local role service_role;
select lives_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "tiktok", "post_id": "1", "url": "https://www.tiktok.com/@chidi/video/1", "found": false},
         {"platform": "tiktok", "post_id": "8", "url": "https://example.com/chidi-blog", "found": false}]') $$,
  'the server records that a post was not found');

reset role;
select results_eq(
  $$ select found, views from public.post_metric_snapshots
      where engagement_id = 'dd000000-0000-0000-0000-0000000e0001' and post_id = '1'
      order by read_at $$,
  $$ values (true, 40::bigint), (true, 100::bigint), (false, null::bigint) $$,
  'the miss is a row of its own with no counts, and the old readings remain');
select is_empty(
  $$ select * from public.post_metric_snapshots where post_id = '8' $$,
  'a miss on a post that was never read adds nothing');

set local role authenticated;
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-0000000dd001"}';
select results_eq(
  $$ select post_id from public.hire_post_figures(
       '{dd000000-0000-0000-0000-0000000e0001}') $$,
  $$ values ('2') $$,
  'a post whose latest row is a miss is not given out');

reset role;
set local request.jwt.claims = '{}';
set local role service_role;
select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
  '[{"platform": "tiktok", "post_id": "1", "url": "https://www.tiktok.com/@chidi/video/1", "found": false}]');

reset role;
select is(
  (select count(*) from public.post_metric_snapshots where not found),
  1::bigint, 'a second miss adds nothing');

select throws_ok(
  $$ update public.post_metric_snapshots set found = true where not found $$,
  'P0001', 'post_metric_snapshots_append_only', 'a miss cannot be changed');
select throws_ok(
  $$ delete from public.post_metric_snapshots where not found $$,
  'P0001', 'post_metric_snapshots_append_only', 'nor deleted');

set local role service_role;
select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
  '[{"platform": "tiktok", "post_id": "1", "url": "https://www.tiktok.com/@chidi/video/1", "views": 150, "likes": 11, "comments": 2, "shares": 1}]');

set local role authenticated;
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-0000000dd001"}';
select results_eq(
  $$ select post_id, found, views from public.hire_post_figures(
       '{dd000000-0000-0000-0000-0000000e0001}') order by post_id $$,
  $$ values ('1', true, 150::bigint), ('2', true, 5000000001::bigint) $$,
  'a later reading brings the post back');

-- A miss is refused like a reading, and each shape keeps to itself.

reset role;
set local request.jwt.claims = '{}';
set local role service_role;
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "tiktok", "post_id": "1", "url": "https://www.tiktok.com/@funke/video/7", "found": false}]') $$,
  'P0001', 'link_not_on_hire', 'a miss needs a link on the hire');
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0003',
       '[{"platform": "tiktok", "post_id": "9", "url": "https://www.tiktok.com/@dayo/video/9", "found": false}]') $$,
  'P0001', 'engagement_locked', 'a hire that is over takes no miss');
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0002',
       '[{"platform": "tiktok", "post_id": "7", "url": "https://www.tiktok.com/@funke/video/7", "found": false}]') $$,
  'P0001', 'no_connection', 'nor a creator who has disconnected');
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "tiktok", "post_id": "1", "url": "https://www.tiktok.com/@chidi/video/1", "likes": 1, "comments": 1, "shares": 1}]') $$,
  '23514', null, 'a found reading needs its views');
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "tiktok", "post_id": "1", "url": "https://www.tiktok.com/@chidi/video/1", "found": false, "views": 1}]') $$,
  '23514', null, 'a miss has no counts');

reset role;
select is(
  (select count(*) from public.post_metric_snapshots
    where engagement_id = 'dd000000-0000-0000-0000-0000000e0001' and post_id = '1'),
  4::bigint, 'the refused rows added nothing');
select ok(
  has_function_privilege('service_role', 'public.record_post_snapshots(uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.record_post_snapshots(uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.record_post_snapshots(uuid, jsonb)', 'execute'),
  'recording is still for the server only');
select ok(
  has_function_privilege('authenticated', 'public.hire_post_figures(uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.hire_post_figures(uuid[])', 'execute'),
  'and reading figures still for signed-in people');

-- Any platform ------------------------------------------------------------------
-- From 20261212100000: a row names its platform, a platform may leave likes,
-- comments or shares out, and a post is told apart by platform and id.

reset role;
set local request.jwt.claims = '{}';
-- Assumes X has no connect design; when it gets one, pick another unsupported value or widen deliberately.
select throws_ok(
  $$ insert into public.social_connections
       (user_id, platform, external_id, handle, access_token_enc, refresh_token_enc,
        access_expires_at, refresh_expires_at)
     values ('00000000-0000-0000-0000-0000000dd004', 'x', 'ext-x', 'chidi',
             'v1:a', 'v1:r', now(), now()) $$,
  '23514', null, 'a connection is still refused for a platform that has no design (X)');

-- Chidi submits two YouTube videos on the same hire; video 2 shares its id with
-- his TikTok post 2.
insert into public.checkpoint_evidence (hire_checkpoint_id, engagement_id, author_id, links) values
  ('dd000000-0000-0000-0000-0000000c0001', 'dd000000-0000-0000-0000-0000000e0001',
   '00000000-0000-0000-0000-0000000dd004',
   '{https://www.youtube.com/watch?v=2,https://www.youtube.com/watch?v=other}');

set local role service_role;
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "youtube", "post_id": "2", "url": "https://www.youtube.com/watch?v=2", "views": 10}]') $$,
  'P0001', 'no_connection', 'a YouTube row needs a YouTube connection, not just a TikTok one');
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"post_id": "2", "url": "https://www.youtube.com/watch?v=2", "views": 10}]') $$,
  'P0001', 'platform_required', 'a row with no platform is refused');

reset role;
select lives_ok(
  $$ insert into public.social_connections
       (user_id, platform, external_id, handle, access_token_enc, refresh_token_enc,
        access_expires_at, refresh_expires_at)
     values ('00000000-0000-0000-0000-0000000dd004', 'youtube', 'UC-chidi', 'chidi',
             'v1:a', 'v1:r', now(), now()) $$,
  'a YouTube connection is accepted');

set local role service_role;
select lives_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "youtube", "post_id": "2", "url": "https://www.youtube.com/watch?v=2", "views": 900}]') $$,
  'a YouTube reading may have no likes, comments or shares');

reset role;
select results_eq(
  $$ select platform::text, views, likes, comments, shares
       from public.post_metric_snapshots
      where engagement_id = 'dd000000-0000-0000-0000-0000000e0001' and platform = 'youtube' $$,
  $$ values ('youtube', 900::bigint, null::bigint, null::bigint, null::bigint) $$,
  'the hidden counts are stored as null, not zero');

set local role service_role;
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "youtube", "post_id": "other", "url": "https://www.youtube.com/watch?v=other", "likes": 3}]') $$,
  '23514', null, 'a found reading with no views is refused');
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "youtube", "post_id": "2", "url": "https://www.youtube.com/watch?v=2", "found": false, "comments": 1}]') $$,
  '23514', null, 'a miss carrying any count is refused');
select throws_ok(
  $$ select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
       '[{"platform": "youtube", "post_id": "2", "url": "https://www.youtube.com/watch?v=2", "views": 5, "likes": -1}]') $$,
  '23514', null, 'a count below zero is refused, whichever platform');

set local role authenticated;
-- As Chidi: a business never sees YouTube-derived figures (YouTube's policy),
-- so the per-platform behaviour is proved from the creator's side.
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-0000000dd004"}';
select results_eq(
  $$ select post_id, platform::text, views from public.hire_post_figures(
       '{dd000000-0000-0000-0000-0000000e0001}') order by post_id, platform $$,
  $$ values ('1', 'tiktok', 150::bigint),
            ('2', 'tiktok', 5000000001::bigint),
            ('2', 'youtube', 900::bigint) $$,
  'the same id on two platforms is two posts, each with its own latest reading');

reset role;
set local request.jwt.claims = '{}';
set local role service_role;
select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
  '[{"platform": "youtube", "post_id": "2", "url": "https://www.youtube.com/watch?v=2", "found": false},
    {"platform": "youtube", "post_id": "other", "url": "https://www.youtube.com/watch?v=other", "found": false}]');

reset role;
select is(
  (select count(*) from public.post_metric_snapshots
    where engagement_id = 'dd000000-0000-0000-0000-0000000e0001' and post_id = 'other'),
  0::bigint, 'a YouTube miss on a post never read adds nothing');
select is(
  (select count(*) from public.post_metric_snapshots
    where engagement_id = 'dd000000-0000-0000-0000-0000000e0001' and post_id = '2'
      and platform = 'youtube' and not found),
  1::bigint, 'a YouTube miss on a read post is written');

set local role authenticated;
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-0000000dd004"}';
select results_eq(
  $$ select post_id, platform::text from public.hire_post_figures(
       '{dd000000-0000-0000-0000-0000000e0001}') order by post_id, platform $$,
  $$ values ('1', 'tiktok'), ('2', 'tiktok') $$,
  'the miss takes down only the YouTube video, not the TikTok post with the same id');

reset role;
set local request.jwt.claims = '{}';
set local role service_role;
select public.record_post_snapshots('dd000000-0000-0000-0000-0000000e0001',
  '[{"platform": "tiktok", "post_id": "2", "url": "https://www.tiktok.com/@chidi/video/2", "found": false}]');
reset role;
select is(
  (select count(*) from public.post_metric_snapshots
    where engagement_id = 'dd000000-0000-0000-0000-0000000e0001' and post_id = '2'
      and platform = 'youtube'),
  2::bigint, 'a TikTok miss leaves the YouTube rows as they were');

select * from finish();
rollback;
