-- Proves the media_retention migration: a creator's submission video is due 90
-- days after its hire settled and a campaign's brief video 90 days after the
-- campaign ended; warned 14 days before; never while a dispute is open; a
-- refunded hire counts like a paid one; open and paused campaigns never expire;
-- deletion waits for a warning at least a day old; marking is once-only and
-- tells each person once; nobody but the server runs the job's functions; an
-- admin can remove a submission video with a reason.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(32);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000cd001', 'cd5b5b5b-0000-0000-0000-0000000cd001', 'ada.ret@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000cd003', 'cd5b5b5b-0000-0000-0000-0000000cd003', 'efe.ret@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000cd101', 'cd5b5b5b-0000-0000-0000-0000000cd101', 'c1.ret@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cd102', 'cd5b5b5b-0000-0000-0000-0000000cd102', 'c2.ret@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cd103', 'cd5b5b5b-0000-0000-0000-0000000cd103', 'c3.ret@example.com', 'influencer');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000cd001', 'Ada Ret Kitchen', 'Ada Obi', 'Lagos', 'Ikeja');

-- Fixtures go in as the table owner with triggers off: only the retention rules are under test.
set local session_replication_role = replica;

-- K1: a campaign with three hires; K2 open, K3 paused, K4 closed, K5 cancelled, K6 completed (each with a brief video).
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at, closed_at) values
  ('cd000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000cd001', 'open', 'Ret K1',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20, now(), now(), null),
  ('cd000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000cd001', 'open', 'Ret K2',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20, now(), now(), null),
  ('cd000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000cd001', 'paused', 'Ret K3',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20, now(), now(), null),
  ('cd000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000cd001', 'closed', 'Ret K4',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20, now(), now(), now() - interval '91 days'),
  ('cd000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000cd001', 'cancelled', 'Ret K5',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20, now(), now(), now() - interval '80 days'),
  ('cd000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000cd001', 'completed', 'Ret K6',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20, now(), now(), now() - interval '10 days');
-- K2, K3 and K6 have open/paused/recent ends; K4 ended 91 days ago, K5 80 days ago.

insert into public.campaign_files (id, owner_id, campaign_id, kind, state, path, bytes)
select ('f3000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-0000000cd001',
       ('cd000000-0000-0000-0000-00000000000' || n)::uuid, 'video', 'ready',
       'f3000000-0000-0000-0000-00000000000' || n || '.mp4', 1000
  from generate_series(2, 6) n;

-- Three hires on K1, each with a submission and a video.
insert into public.applications (id, campaign_id, creator_id, status)
select ('cd000000-0000-0000-0000-0000000a000' || n)::uuid, 'cd000000-0000-0000-0000-000000000001',
       ('00000000-0000-0000-0000-0000000cd10' || n)::uuid, 'approved' from generate_series(1, 3) n;
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by, status)
select ('cd000000-0000-0000-0000-0000000e000' || n)::uuid, ('cd000000-0000-0000-0000-0000000a000' || n)::uuid,
       'cd000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000cd001',
       ('00000000-0000-0000-0000-0000000cd10' || n)::uuid, 5000000, now() + interval '48 hours', 'in_progress'
  from generate_series(1, 3) n;
insert into public.submissions (id, engagement_id, round, links, review_deadline_at)
select ('cd000000-0000-0000-0000-0000000b000' || n)::uuid, ('cd000000-0000-0000-0000-0000000e000' || n)::uuid,
       1, array['https://x.com/p/' || n], now() + interval '7 days' from generate_series(1, 3) n;
insert into public.proof_files (id, owner_id, path, content_type, bytes, state, submission_id)
select ('f4000000-0000-0000-0000-00000000000' || n)::uuid, ('00000000-0000-0000-0000-0000000cd10' || n)::uuid,
       '00000000-0000-0000-0000-0000000cd10' || n || '/f4000000-0000-0000-0000-00000000000' || n || '.mp4',
       'video/mp4', 1000, 'ready', ('cd000000-0000-0000-0000-0000000b000' || n)::uuid
  from generate_series(1, 3) n;

-- Hire 1 settled 89 days ago (paid), hire 2 settled 91 days ago (refunded), hire 3 settled 91 days ago but in dispute.
update public.engagements set status = 'accepted', settled_at = now() - interval '89 days',
       settle_outcome = 'release', released_kobo = 5000000, refunded_kobo = 0
 where id = 'cd000000-0000-0000-0000-0000000e0001';
update public.engagements set status = 'refunded', settled_at = now() - interval '91 days',
       settle_outcome = 'refund', released_kobo = 0, refunded_kobo = 5000000
 where id = 'cd000000-0000-0000-0000-0000000e0002';
update public.engagements set status = 'disputed', settled_at = now() - interval '91 days',
       settle_outcome = 'release', released_kobo = 5000000, refunded_kobo = 0
 where id = 'cd000000-0000-0000-0000-0000000e0003';
insert into public.disputes (engagement_id, opened_by, opened_from, reason)
values ('cd000000-0000-0000-0000-0000000e0003', '00000000-0000-0000-0000-0000000cd103', 'in_progress',
        'The work was delivered but the business says it was not, so we need an admin to look.');
set local session_replication_role = origin;

set local role service_role;

-- Warnings: 14 days before day 90 ---------------------------------------------------------------------------------
select is((select array_agg(file_id order by file_id) from public.media_due_for_warning(90, 14)),
  array['f3000000-0000-0000-0000-000000000004', 'f3000000-0000-0000-0000-000000000005',
        'f4000000-0000-0000-0000-000000000001', 'f4000000-0000-0000-0000-000000000002']::uuid[],
  'warnings: the two old hires'' videos (89 and 91 days) and the closed and cancelled campaigns'' brief videos');
select is((select count(*)::int from public.media_due_for_warning(90, 14) where file_id = 'f4000000-0000-0000-0000-000000000003'),
  0, 'a hire in dispute is never warned');
select is((select count(*)::int from public.media_due_for_warning(90, 14)
            where file_id in ('f3000000-0000-0000-0000-000000000002', 'f3000000-0000-0000-0000-000000000003', 'f3000000-0000-0000-0000-000000000006')),
  0, 'open, paused and recently completed campaigns'' videos are not due');
select is((select due_on from public.media_due_for_warning(90, 14) where file_id = 'f4000000-0000-0000-0000-000000000001'),
  ((now() - interval '89 days' + interval '90 days') at time zone 'Africa/Lagos')::date,
  'the due date is the settle day plus 90');

-- Deletion waits for a warning --------------------------------------------------------------------------------------
select is((select count(*)::int from public.media_due_for_deletion(90)), 0, 'nothing is deleted before anyone was warned');

select is(public.mark_media_warned(array['f4000000-0000-0000-0000-000000000002', 'f3000000-0000-0000-0000-000000000004']::uuid[], 90, 14),
  2, 'the server marks two files warned');
select is(public.mark_media_warned(array['f4000000-0000-0000-0000-000000000002', 'f3000000-0000-0000-0000-000000000004']::uuid[], 90, 14),
  0, 'marking again does nothing');
select is(public.mark_media_warned(array['f3000000-0000-0000-0000-000000000002']::uuid[], 90, 14),
  0, 'a file not due for a warning is not marked');
reset role;
select is((select count(*)::int from public.notifications where kind = 'media_expiring'
            and user_id = '00000000-0000-0000-0000-0000000cd102' and data ->> 'audience' = 'creator'
            and (data ->> 'count')::int = 1), 1, 'the creator of the refunded hire is warned once');
select is((select count(*)::int from public.notifications where kind = 'media_expiring'
            and user_id = '00000000-0000-0000-0000-0000000cd001' and data ->> 'audience' = 'business'), 2,
  'the business is warned about the hire video and about the cancelled campaign video (two notices)');
select is((select count(*)::int from public.media_due_for_warning(90, 14)
            where file_id in ('f4000000-0000-0000-0000-000000000002', 'f3000000-0000-0000-0000-000000000004')), 0,
  'warned files leave the warning list');

-- A warning less than a day old does not allow deletion -----------------------------------------------------------
set local role service_role;
select is((select count(*)::int from public.media_due_for_deletion(90)), 0,
  'a file warned just now is not yet due for deletion');
reset role;
update public.proof_files set expiry_notified_at = now() - interval '2 days' where id = 'f4000000-0000-0000-0000-000000000002';
update public.campaign_files set expiry_notified_at = now() - interval '2 days' where id = 'f3000000-0000-0000-0000-000000000004';
set local role service_role;
select is((select array_agg(file_id order by file_id) from public.media_due_for_deletion(90)),
  array['f3000000-0000-0000-0000-000000000004', 'f4000000-0000-0000-0000-000000000002']::uuid[],
  'warned over a day ago and past 90 days: due for deletion (the 80-day cancelled campaign is not)');
select is((select count(*)::int from public.media_due_for_deletion(90) where file_id = 'f4000000-0000-0000-0000-000000000001'), 0,
  'the 89-day video is not due for deletion');

-- Removal -----------------------------------------------------------------------------------------------------------
select is(public.mark_media_removed(array['f4000000-0000-0000-0000-000000000002', 'f4000000-0000-0000-0000-000000000001']::uuid[], 90),
  1, 'only the file that is due is marked removed');
select is(public.mark_media_removed(array['f4000000-0000-0000-0000-000000000002']::uuid[], 90), 0, 'removing twice does nothing');
reset role;
select isnt((select removed_at from public.proof_files where id = 'f4000000-0000-0000-0000-000000000002'), null, 'the row says removed');
select is((select removed_at from public.proof_files where id = 'f4000000-0000-0000-0000-000000000001'), null, 'the 89-day video is untouched');
select is((select count(*)::int from public.notifications where kind = 'media_removed'
            and user_id in ('00000000-0000-0000-0000-0000000cd102', '00000000-0000-0000-0000-0000000cd001')), 2,
  'the creator and the business are each told once');
select is((select count(*)::int from public.disputes where status = 'open'), 1, 'the dispute is untouched');

-- The dispute ends: its video becomes due 90 days after settlement as usual ------------------------------------------
update public.disputes set status = 'withdrawn', closed_at = now(), closed_by = '00000000-0000-0000-0000-0000000cd103'
 where engagement_id = 'cd000000-0000-0000-0000-0000000e0003';
set local role service_role;
select is((select count(*)::int from public.media_due_for_warning(90, 14) where file_id = 'f4000000-0000-0000-0000-000000000003'), 1,
  'once the dispute is closed the video follows the normal clock');

-- A closed campaign's brief video, 91 days after it ended ---------------------------------------------------------------
select is((select count(*)::int from public.media_due_for_warning(90, 14) where file_id = 'f3000000-0000-0000-0000-000000000004'), 0,
  'already warned');
reset role;
update public.campaign_files set removed_at = null where id = 'f3000000-0000-0000-0000-000000000004';
set local role service_role;
select is((select count(*)::int from public.media_due_for_deletion(90) where file_id = 'f3000000-0000-0000-0000-000000000004'), 1,
  'a closed campaign''s brief video is due 90 days after it closed');

-- Grants ---------------------------------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cd5b5b5b-0000-0000-0000-0000000cd001"}'; -- Ada
select throws_ok($$ select * from public.media_due_for_deletion(90) $$, '42501', null, 'a business cannot list what is due');
select throws_ok($$ select public.mark_media_removed(array[]::uuid[], 90) $$, '42501', null, 'a business cannot mark removals');
select throws_ok($$ select public.mark_media_warned(array[]::uuid[], 90, 14) $$, '42501', null, 'a business cannot mark warnings');
select throws_ok($$ select public.remove_proof_video_as_admin('f4000000-0000-0000-0000-000000000001', 'Because') $$,
  '42501', null, 'a business cannot remove a video as an admin');

-- Admin removal ------------------------------------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "cd5b5b5b-0000-0000-0000-0000000cd003"}'; -- Efe, admin
select throws_ok($$ select public.remove_proof_video_as_admin('f4000000-0000-0000-0000-000000000001', 'x') $$,
  '22023', null, 'the reason must be 2 to 200 characters');
select is(public.remove_proof_video_as_admin('f4000000-0000-0000-0000-000000000001', 'Shows a phone number'),
  '00000000-0000-0000-0000-0000000cd101/f4000000-0000-0000-0000-000000000001.mp4', 'an admin removes a video and gets its path to delete');
select is(public.remove_proof_video_as_admin('f4000000-0000-0000-0000-000000000001', 'Shows a phone number'),
  null, 'removing it again returns nothing');
reset role;
select is((select count(*)::int from public.moderation_events where kind = 'proof_video_removed'), 1, 'one moderation record');
select is((select count(*)::int from public.notifications where kind = 'media_removed' and data ->> 'note' = 'Shows a phone number'), 2,
  'both people are told, with the reason');

select * from finish();
rollback;
