-- Proves the media_delete_on_remove migration: a file taken off a draft is
-- deleted at once and its path returned (so the object can be deleted too);
-- loose uploads are left for the sweep; a draft that never went live is deleted
-- with its files' paths returned, only by its owner; a live campaign or someone
-- else's draft is refused with null and nothing is touched.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000dd001', 'dd5b5b5b-0000-0000-0000-0000000dd001', 'a.del@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000dd002', 'dd5b5b5b-0000-0000-0000-0000000dd002', 'b.del@example.com', 'business');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000dd001', 'Ada Del Kitchen', 'Ada', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000dd002', 'Bola Del Shop', 'Bola', 'Oyo', 'Ibadan');

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by) values
  ('dd000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000dd001', 'draft', 'Del D1',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20),
  ('dd000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000dd001', 'draft', 'Del D2',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20);
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at) values
  ('dd000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000dd001', 'open', 'Del live',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20, now(), now());

-- D1 carries a banner, a video and an image; one more image is loose (never attached).
insert into public.campaign_files (id, owner_id, campaign_id, kind, state, path, bytes, position) values
  ('f2000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000dd001', 'dd000000-0000-0000-0000-000000000001',
   'banner', 'ready', 'f2000000-0000-0000-0000-000000000001.jpg', 1000, null),
  ('f2000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000dd001', 'dd000000-0000-0000-0000-000000000001',
   'video', 'ready', 'f2000000-0000-0000-0000-000000000002.mp4', 5000000, null),
  ('f2000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000dd001', 'dd000000-0000-0000-0000-000000000001',
   'image', 'ready', 'f2000000-0000-0000-0000-000000000003.jpg', 1000, 1),
  ('f2000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000dd001', null,
   'image', 'ready', 'f2000000-0000-0000-0000-000000000004.jpg', 1000, null);
-- D2 (Ada's) and D3 (live) each carry one file.
insert into public.campaign_files (id, owner_id, campaign_id, kind, state, path, bytes) values
  ('f2000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000dd001', 'dd000000-0000-0000-0000-000000000002',
   'banner', 'ready', 'f2000000-0000-0000-0000-000000000005.jpg', 1000),
  ('f2000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000dd001', 'dd000000-0000-0000-0000-000000000003',
   'banner', 'ready', 'f2000000-0000-0000-0000-000000000006.jpg', 1000);

-- Taking files off a draft ---------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "dd5b5b5b-0000-0000-0000-0000000dd001"}'; -- Ada
select is(array(select unnest(public.set_campaign_attachments('dd000000-0000-0000-0000-000000000001', '[]',
    array['f2000000-0000-0000-0000-000000000003']::uuid[])) order by 1),
  array['f2000000-0000-0000-0000-000000000001.jpg', 'f2000000-0000-0000-0000-000000000002.mp4'],
  'keeping only the image returns the banner''s and the video''s paths');
reset role;
select is((select array_agg(id::text order by id) from public.campaign_files
            where id in ('f2000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000002',
                         'f2000000-0000-0000-0000-000000000003')),
  array['f2000000-0000-0000-0000-000000000003'], 'the banner and the video rows are deleted, the image stays');
select is((select count(*)::integer from public.campaign_files where id = 'f2000000-0000-0000-0000-000000000004'), 1,
  'a loose upload that was never attached is left for the sweep');

set local role authenticated;
set local request.jwt.claims = '{"sub": "dd5b5b5b-0000-0000-0000-0000000dd001"}';
select is(public.set_campaign_attachments('dd000000-0000-0000-0000-000000000001', '[]',
    array['f2000000-0000-0000-0000-000000000003']::uuid[]), '{}'::text[],
  'saving again with nothing taken off returns no paths');
select throws_ok($$ select public.set_campaign_attachments('dd000000-0000-0000-0000-000000000003', '[]', '{}') $$,
  'P0001', 'campaign_locked', 'a live campaign still can''t change its attachments');
reset role;
select is((select count(*)::integer from public.campaign_files where id = 'f2000000-0000-0000-0000-000000000006'), 1,
  'and its file was not touched');

-- Deleting a draft -----------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "dd5b5b5b-0000-0000-0000-0000000dd002"}'; -- Bola
select is(public.delete_draft_campaign('dd000000-0000-0000-0000-000000000001'), null::text[],
  'someone else''s draft is not deleted (null)');
select is(public.delete_draft_campaign('dd000000-0000-0000-0000-000000000003'), null::text[],
  'neither is a live campaign');
set local request.jwt.claims = '{"sub": "dd5b5b5b-0000-0000-0000-0000000dd001"}'; -- Ada
select is(public.delete_draft_campaign('dd000000-0000-0000-0000-000000000003'), null::text[],
  'the owner can''t delete her live campaign either');
select is(public.delete_draft_campaign('dd000000-0000-0000-0000-000000000001'),
  array['f2000000-0000-0000-0000-000000000003.jpg'],
  'the owner deletes her draft and gets its files'' paths');
reset role;
select is((select count(*)::integer from public.campaigns where id in
            ('dd000000-0000-0000-0000-000000000001', 'dd000000-0000-0000-0000-000000000003')), 1,
  'only the draft is gone');
select is((select count(*)::integer from public.campaign_files where id = 'f2000000-0000-0000-0000-000000000003'), 0,
  'and its file row with it');

select * from finish();
rollback;
