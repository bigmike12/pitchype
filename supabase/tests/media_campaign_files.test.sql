-- Proves the media_campaign_files migration: a campaign can carry one banner and
-- one brief video (20 MB at most, still 5 MB for everything else); a video is
-- registered uploading and finished by the server only; only the owner attaches,
-- only on a draft, only their own ready files; the viewers' rule is unchanged;
-- a removed video shows as removed with no path; an admin can remove a banner or
-- a video with a reason.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(30);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000cb001', 'cb5b5b5b-0000-0000-0000-0000000cb001', 'ada.media@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000cb002', 'cb5b5b5b-0000-0000-0000-0000000cb002', 'bola.media@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000cb003', 'cb5b5b5b-0000-0000-0000-0000000cb003', 'efe.media@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000cb101', 'cb5b5b5b-0000-0000-0000-0000000cb101', 'c1.media@example.com', 'influencer');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000cb001', 'Ada Media Kitchen', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000cb002', 'Bola Media Shop', 'Bola A', 'Oyo', 'Ibadan');

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by) values
  ('cb000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000cb001', 'draft', 'Media K1',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20),
  ('cb000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000cb001', 'draft', 'Media K2',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20);

-- The server registers a video as uploading, then finishes it -------------------------------------------
set local role service_role;
select lives_ok($$ select public.register_campaign_file('f2000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-0000000cb001', 'video', 'uploading',
    'incoming/f2000000-0000-0000-0000-000000000001.mp4', null, null, null) $$,
  'the server registers a video as uploading');
select lives_ok($$ select public.finish_campaign_video('f2000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-0000000cb001', 'f2000000-0000-0000-0000-000000000001.mp4', 20971520) $$,
  'the server finishes it at exactly 20 MB');
select is((select state from public.campaign_files where id = 'f2000000-0000-0000-0000-000000000001'),
  'ready', 'a finished video is ready');
select throws_ok($$ select public.finish_campaign_video('f2000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-0000000cb001', 'f2000000-0000-0000-0000-000000000001.mp4', 100) $$,
  'P0002', null, 'a video already ready cannot be finished again');
select lives_ok($$ select public.register_campaign_file('f2000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-0000000cb001', 'video', 'uploading',
    'incoming/f2000000-0000-0000-0000-000000000002.mp4', null, null, null) $$,
  'a second video can be registered (the limit is on attaching)');
select throws_ok($$ select public.finish_campaign_video('f2000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-0000000cb002', 'f2000000-0000-0000-0000-000000000002.mp4', 1000) $$,
  'P0002', null, 'another business cannot finish my video');
select throws_ok($$ select public.finish_campaign_video('f2000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-0000000cb001', 'f2000000-0000-0000-0000-000000000002.mp4', 20971521) $$,
  '23514', null, 'a video over 20 MB is refused by the database');
select throws_ok($$ select public.register_campaign_file('f2000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-0000000cb001', 'image', 'ready',
    'f2000000-0000-0000-0000-000000000003.jpg', 5242881, null, null) $$,
  '23514', null, 'an image over 5 MB is still refused');
select throws_ok($$ select public.register_campaign_file('f2000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-0000000cb001', 'video', 'uploading',
    'incoming/f2000000-0000-0000-0000-000000000004.mov', null, null, null) $$,
  '23514', null, 'only an .mp4 path is accepted for a video');
select throws_ok($$ select public.register_campaign_file('f2000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-0000000cb001', 'banner', 'uploading',
    'incoming/f2000000-0000-0000-0000-000000000005.jpg', null, null, null) $$,
  '23514', null, 'a banner cannot be left uploading (it arrives checked)');
select lives_ok($$ select public.register_campaign_file('f2000000-0000-0000-0000-000000000006',
    '00000000-0000-0000-0000-0000000cb001', 'banner', 'ready',
    'f2000000-0000-0000-0000-000000000006.jpg', 400000, null, null) $$,
  'the server registers a ready banner');

-- Clients cannot do the server's work -----------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cb5b5b5b-0000-0000-0000-0000000cb001"}'; -- Ada
select throws_ok($$ select public.finish_campaign_video('f2000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-0000000cb001', 'x.mp4', 1000) $$,
  '42501', null, 'a signed-in business cannot finish a video itself');

-- Attaching: one banner and one video per campaign ------------------------------------------------------
select lives_ok($$ select public.set_campaign_attachments('cb000000-0000-0000-0000-000000000001', '[]'::jsonb,
    array['f2000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000006']::uuid[]) $$,
  'the owner attaches a video and a banner to a draft');
select is((select count(*)::int from public.campaign_files where campaign_id = 'cb000000-0000-0000-0000-000000000001'),
  2, 'both are attached');
select throws_ok($$ select public.set_campaign_attachments('cb000000-0000-0000-0000-000000000001', '[]'::jsonb,
    array['f2000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000002']::uuid[]) $$,
  'P0001', 'file_not_available', 'a video that is still uploading cannot be attached');

reset role;
-- A second finished video, to prove the limit of one.
update public.campaign_files set state = 'ready', path = 'f2000000-0000-0000-0000-000000000002.mp4', bytes = 1000
 where id = 'f2000000-0000-0000-0000-000000000002';
set local role authenticated;
set local request.jwt.claims = '{"sub": "cb5b5b5b-0000-0000-0000-0000000cb001"}';
select throws_ok($$ select public.set_campaign_attachments('cb000000-0000-0000-0000-000000000001', '[]'::jsonb,
    array['f2000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000002']::uuid[]) $$,
  'P0001', 'too_many_attachments', 'two videos on one campaign are refused');

reset role;
select throws_ok($$ insert into public.campaign_files (owner_id, campaign_id, kind, state, path, bytes)
    values ('00000000-0000-0000-0000-0000000cb001', 'cb000000-0000-0000-0000-000000000001', 'video', 'ready',
            'f2000000-0000-0000-0000-0000000000a1.mp4', 10) $$,
  '23505', null, 'the database itself allows one video per campaign');
select throws_ok($$ update public.campaign_files set removed_at = now()
    where id = 'f2000000-0000-0000-0000-000000000006' $$,
  '23514', null, 'only a video can be marked removed');

-- Another business cannot attach my file ---------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cb5b5b5b-0000-0000-0000-0000000cb002"}'; -- Bola
select throws_ok($$ select public.set_campaign_attachments('cb000000-0000-0000-0000-000000000001', '[]'::jsonb,
    array['f2000000-0000-0000-0000-000000000001']::uuid[]) $$,
  'P0001', 'campaign_locked', 'another business cannot change my campaign');

-- Reading --------------------------------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "cb5b5b5b-0000-0000-0000-0000000cb001"}'; -- Ada
select is((select jsonb_array_length(public.campaign_attachments('cb000000-0000-0000-0000-000000000001') -> 'files')),
  2, 'the owner sees the banner and the video');
select is((select count(*)::int from jsonb_array_elements(public.campaign_attachments('cb000000-0000-0000-0000-000000000001') -> 'files') e
            where e ->> 'kind' = 'video' and e ->> 'path' = 'f2000000-0000-0000-0000-000000000001.mp4'),
  1, 'the video is listed with its kind and path');

set local request.jwt.claims = '{"sub": "cb5b5b5b-0000-0000-0000-0000000cb101"}'; -- a creator with no access to the draft
select is(public.campaign_attachments('cb000000-0000-0000-0000-000000000001'), null,
  'a creator who cannot see the campaign reads no attachments');

-- A removed video: the row stays, the path goes ---------------------------------------------------------------
reset role;
update public.campaign_files set removed_at = now() where id = 'f2000000-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub": "cb5b5b5b-0000-0000-0000-0000000cb001"}';
select is((select count(*)::int from jsonb_array_elements(public.campaign_attachments('cb000000-0000-0000-0000-000000000001') -> 'files') e
            where e ->> 'kind' = 'video' and e ->> 'path' is null and e ->> 'removed_at' is not null),
  1, 'a removed video is listed as removed, with no path');
select throws_ok($$ select public.set_campaign_attachments('cb000000-0000-0000-0000-000000000001', '[]'::jsonb,
    array['f2000000-0000-0000-0000-000000000001']::uuid[]) $$,
  'P0001', 'file_not_available', 'a removed video cannot be attached again');

-- Locked once the campaign leaves draft -----------------------------------------------------------------------
reset role;
-- Only the status matters here; skip the publishing guards, which other tests cover.
set local session_replication_role = replica;
update public.campaigns set status = 'open', published_at = now(), submitted_at = now()
 where id = 'cb000000-0000-0000-0000-000000000001';
set local session_replication_role = origin;
set local role authenticated;
set local request.jwt.claims = '{"sub": "cb5b5b5b-0000-0000-0000-0000000cb001"}';
select throws_ok($$ select public.set_campaign_attachments('cb000000-0000-0000-0000-000000000001', '[]'::jsonb,
    array[]::uuid[]) $$,
  'P0001', 'campaign_locked', 'attachments are fixed once the campaign is open');

-- Admin removal -------------------------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "cb5b5b5b-0000-0000-0000-0000000cb003"}'; -- Efe, admin
select is(public.remove_campaign_attachment('file', 'f2000000-0000-0000-0000-000000000006', 'Not about our product'),
  'f2000000-0000-0000-0000-000000000006.jpg', 'an admin removes a banner and gets its path back to delete');
select is((select detail from public.moderation_events where kind = 'campaign_attachment_removed'
             and actor_id = '00000000-0000-0000-0000-0000000cb003' order by created_at desc limit 1),
  'Banner on “Media K1” (cb000000-0000-0000-0000-000000000001)', 'the record names the banner');
select is(public.remove_campaign_attachment('file', 'f2000000-0000-0000-0000-000000000001', 'Shows a phone number'),
  null, 'removing an already-deleted video returns no path (nothing left to delete)');
reset role; -- notifications are read by their owner only
select is((select data ->> 'label' from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000cb001' and kind = 'campaign_attachment_removed'
              and data ->> 'what' = 'video'),
  'Video', 'the business is told a video was removed');

set local role authenticated;
set local request.jwt.claims = '{"sub": "cb5b5b5b-0000-0000-0000-0000000cb001"}'; -- Ada, not an admin
select throws_ok($$ select public.remove_campaign_attachment('file', 'f2000000-0000-0000-0000-000000000002', 'Because I can') $$,
  '42501', null, 'a business cannot remove an attachment');

select * from finish();
rollback;
