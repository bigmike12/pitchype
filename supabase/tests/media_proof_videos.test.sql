-- Proves the media_proof_videos migration: the server registers, finishes and
-- discards creator videos (20 MB at most, paths inside the owner's folder, 3
-- loose at a time); an unfinished video can't be attached; a video attaches to a
-- submission through the unchanged submit_work(), once per submission, never to
-- a dispute statement; a video alone is enough proof; screenshots still stop at 5 MB.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(22);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000cc001', 'cc5b5b5b-0000-0000-0000-0000000cc001', 'ada.pv@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000cc101', 'cc5b5b5b-0000-0000-0000-0000000cc101', 'c1.pv@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cc102', 'cc5b5b5b-0000-0000-0000-0000000cc102', 'c2.pv@example.com', 'influencer');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000cc001', 'Ada PV Kitchen', 'Ada Obi', 'Lagos', 'Ikeja');

-- One open campaign and an in-progress hire for creator 1 (fixtures go in as the
-- table owner with triggers off: only the proof rules are under test here).
set local session_replication_role = replica;
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at) values
  ('cc000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000cc001', 'open', 'PV test',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20, now(), now());
insert into public.applications (id, campaign_id, creator_id, status) values
  ('cc000000-0000-0000-0000-0000000a0001', 'cc000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-0000000cc101', 'approved');
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by, status)
values ('cc000000-0000-0000-0000-0000000e0001', 'cc000000-0000-0000-0000-0000000a0001',
        'cc000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000cc001',
        '00000000-0000-0000-0000-0000000cc101', 5000000, now() + interval '48 hours', 'in_progress');
set local session_replication_role = origin;

set local role service_role;
select isnt(public.register_proof_video('00000000-0000-0000-0000-0000000cc101',
    '00000000-0000-0000-0000-0000000cc101/incoming-aaaaaaaa-0000-0000-0000-000000000001.mp4', 10000000), null,
  'the server registers an uploading video');
select throws_ok($$ select public.register_proof_video('00000000-0000-0000-0000-0000000cc101',
    '00000000-0000-0000-0000-0000000cc102/incoming-aaaaaaaa-0000-0000-0000-000000000002.mp4', 1000) $$,
  'P0001', 'proof_invalid', 'a path in someone else''s folder is refused');
select throws_ok($$ select public.register_proof_video('00000000-0000-0000-0000-0000000cc101',
    '00000000-0000-0000-0000-0000000cc101/incoming-aaaaaaaa-0000-0000-0000-000000000002.mp4', 20971521) $$,
  '23514', null, 'a video over 20 MB is refused');
select throws_ok($$ select public.register_proof_video('00000000-0000-0000-0000-0000000cc101',
    '00000000-0000-0000-0000-0000000cc101/aaaaaaaa-0000-0000-0000-000000000002.mp4', 1000) $$,
  '23514', null, 'an uploading video must sit under incoming-');

-- Finish it ------------------------------------------------------------------------------------------------------
select throws_ok($$ select public.finish_proof_video(
    (select id from public.proof_files where path like '%incoming-aaaaaaaa-0000-0000-0000-000000000001.mp4'),
    '00000000-0000-0000-0000-0000000cc102',
    '00000000-0000-0000-0000-0000000cc102/aaaaaaaa-0000-0000-0000-000000000001.mp4', 9000000, 'video/mp4') $$,
  'P0002', null, 'another creator cannot finish my video');
reset role;
-- Unfinished: attaching it to anything is refused by the guard.
select throws_ok($$ update public.proof_files set submission_id = gen_random_uuid()
    where path like '%incoming-aaaaaaaa-0000-0000-0000-000000000001.mp4' $$,
  'P0001', 'not_your_file', 'the database refuses to attach a video that is still uploading');
set local role service_role;
select lives_ok($$ select public.finish_proof_video(
    (select id from public.proof_files where path like '%incoming-aaaaaaaa-0000-0000-0000-000000000001.mp4'),
    '00000000-0000-0000-0000-0000000cc101',
    '00000000-0000-0000-0000-0000000cc101/aaaaaaaa-0000-0000-0000-000000000001.mp4', 9000000, 'video/quicktime') $$,
  'the server finishes a checked video as a quicktime movie');
select is((select content_type || ' ' || state from public.proof_files where path like '%/aaaaaaaa-0000-0000-0000-000000000001.mp4'),
  'video/quicktime ready', 'it is ready with the kind its bytes showed');

-- 3 loose videos at a time ---------------------------------------------------------------------------------------
select lives_ok($$ select public.register_proof_video('00000000-0000-0000-0000-0000000cc101',
    '00000000-0000-0000-0000-0000000cc101/incoming-aaaaaaaa-0000-0000-0000-000000000003.mp4', 1000) $$, 'a second loose video');
select lives_ok($$ select public.register_proof_video('00000000-0000-0000-0000-0000000cc101',
    '00000000-0000-0000-0000-0000000cc101/incoming-aaaaaaaa-0000-0000-0000-000000000004.mp4', 1000) $$, 'a third loose video');
select throws_ok($$ select public.register_proof_video('00000000-0000-0000-0000-0000000cc101',
    '00000000-0000-0000-0000-0000000cc101/incoming-aaaaaaaa-0000-0000-0000-000000000005.mp4', 1000) $$,
  'P0001', 'too_many_uploads', 'a fourth loose video is refused');
select is(public.discard_proof_upload((select id from public.proof_files where path like '%incoming-aaaaaaaa-0000-0000-0000-000000000004.mp4'),
    '00000000-0000-0000-0000-0000000cc101'),
  '00000000-0000-0000-0000-0000000cc101/incoming-aaaaaaaa-0000-0000-0000-000000000004.mp4', 'discarding an upload returns its path');
select is(public.discard_proof_upload((select id from public.proof_files where path like '%/aaaaaaaa-0000-0000-0000-000000000001.mp4'),
    '00000000-0000-0000-0000-0000000cc101'),
  null, 'a ready video is never discarded');

-- Clients cannot do the server's work --------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cc5b5b5b-0000-0000-0000-0000000cc101"}';
select throws_ok($$ select public.register_proof_video('00000000-0000-0000-0000-0000000cc101',
    '00000000-0000-0000-0000-0000000cc101/incoming-aaaaaaaa-0000-0000-0000-000000000009.mp4', 1000) $$,
  '42501', null, 'a signed-in creator cannot register a video itself');

-- submit_work (unchanged) takes the ready video; the unfinished one is refused ------------------------------
select throws_ok($$ select public.submit_work('cc000000-0000-0000-0000-0000000e0001', null, null,
    array[(select id from public.proof_files where path like '%incoming-aaaaaaaa-0000-0000-0000-000000000003.mp4')]) $$,
  'P0001', 'not_your_file', 'an unfinished video cannot be submitted');
select lives_ok($$ select public.submit_work('cc000000-0000-0000-0000-0000000e0001', 'Done', null,
    array[(select id from public.proof_files where path like '%/aaaaaaaa-0000-0000-0000-000000000001.mp4')]) $$,
  'a video alone is enough proof');
select is((select count(*)::int from public.proof_files where submission_id is not null and content_type like 'video/%'),
  1, 'the video is attached to the submission');

-- Who can read the row (and so be handed a signed link) ---------------------------------------------------------
set local request.jwt.claims = '{"sub": "cc5b5b5b-0000-0000-0000-0000000cc102"}'; -- another creator
select is((select count(*)::int from public.proof_files where content_type like 'video/%' and submission_id is not null),
  0, 'another creator cannot read the video');
set local request.jwt.claims = '{"sub": "cc5b5b5b-0000-0000-0000-0000000cc001"}'; -- the hire's business
select is((select count(*)::int from public.proof_files where content_type like 'video/%' and submission_id is not null),
  1, 'the business of the hire reads it');

-- Never on a dispute statement, never twice ------------------------------------------------------------------------
reset role;
select throws_ok($$ update public.proof_files set dispute_statement_id = gen_random_uuid()
    where path like '%/aaaaaaaa-0000-0000-0000-000000000001.mp4' $$,
  'P0001', 'proof_invalid', 'a video cannot go on a dispute statement');
select throws_ok($$ insert into public.proof_files (owner_id, path, content_type, bytes, state, submission_id)
    values ('00000000-0000-0000-0000-0000000cc101',
            '00000000-0000-0000-0000-0000000cc101/aaaaaaaa-0000-0000-0000-000000000007.mp4', 'video/mp4', 10, 'ready',
            (select submission_id from public.proof_files where path like '%/aaaaaaaa-0000-0000-0000-000000000001.mp4')) $$,
  '23505', null, 'one video per submission');
select throws_ok($$ insert into public.proof_files (owner_id, path, content_type, bytes)
    values ('00000000-0000-0000-0000-0000000cc101', '00000000-0000-0000-0000-0000000cc101/x.webp', 'image/webp', 5242881) $$,
  '23514', null, 'a screenshot over 5 MB is still refused');

select * from finish();
rollback;
