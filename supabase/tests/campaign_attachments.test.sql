-- Proves the rules from the campaign_attachments migration: only the server
-- registers uploads (20 unattached per business); only the owner changes a
-- campaign's attachments, only while it is a draft, with only their own ready
-- files and within the limits; the viewing rule matches get_campaign() plus
-- creators who were hired; nobody writes the tables directly; the orphan
-- sweep returns only paths older than a day.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(90);

-- Ada and Bola are businesses, Efe is an admin, C1 is hired on Ada's K1, C2 is not.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000ca001', 'ca5b5b5b-0000-0000-0000-0000000ca001', 'ada.attach@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ca002', 'ca5b5b5b-0000-0000-0000-0000000ca002', 'bola.attach@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ca003', 'ca5b5b5b-0000-0000-0000-0000000ca003', 'efe.attach@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000ca101', 'ca5b5b5b-0000-0000-0000-0000000ca101', 'c1.attach@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ca102', 'ca5b5b5b-0000-0000-0000-0000000ca102', 'c2.attach@example.com', 'influencer');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000ca001', 'Ada Attach Kitchen', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000ca002', 'Bola Attach Shop', 'Bola A', 'Oyo', 'Ibadan');

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by) values
  ('ca000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000ca001', 'draft', 'Attachments K1',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20),
  ('ca000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000ca001', 'draft', 'Attachments K2',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20);

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at) values
  ('ca000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000ca001', 'open', 'Attachments K3',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20, now(), now());

-- C1 is hired on K1 (any engagement row counts).
insert into public.applications (id, campaign_id, creator_id, status) values
  ('ca000000-0000-0000-0000-0000000a0001', 'ca000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-0000000ca101', 'approved');
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by) values
  ('ca000000-0000-0000-0000-0000000e0001', 'ca000000-0000-0000-0000-0000000a0001',
   'ca000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000ca001',
   '00000000-0000-0000-0000-0000000ca101', 5000000, now() + interval '48 hours');

-- Registering uploads ------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca001"}'; -- Ada
select throws_ok($$ select public.register_campaign_file('f1000000-0000-0000-0000-000000000099',
    '00000000-0000-0000-0000-0000000ca001', 'image', 'ready', 'f1000000-0000-0000-0000-000000000099.jpg', 1000, null, null) $$,
  '42501', null, 'a signed-in business cannot register a file itself');
select throws_ok($$ select public.finish_campaign_pdf('f1000000-0000-0000-0000-000000000007',
    '00000000-0000-0000-0000-0000000ca001', 'x.pdf', 1000, 1) $$,
  '42501', null, 'a signed-in business cannot finish a PDF itself');
select throws_ok($$ select public.discard_campaign_upload('f1000000-0000-0000-0000-000000000007',
    '00000000-0000-0000-0000-0000000ca001') $$,
  '42501', null, 'a signed-in business cannot discard an upload itself');
select throws_ok($$ select public.delete_orphan_campaign_files() $$,
  '42501', null, 'a signed-in business cannot run the orphan sweep');
reset role;

set local role service_role;
-- Ada: a ready PDF, four ready images, a second ready PDF, an upload still in progress.
select lives_ok($$ select public.register_campaign_file('f1000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-0000000ca001', 'pdf', 'ready', 'f1000000-0000-0000-0000-000000000001.pdf', 200000, 3, 'Brief.pdf') $$,
  'the server registers a ready PDF');
select lives_ok($$ select public.register_campaign_file(('f1000000-0000-0000-0000-00000000000' || n)::uuid,
    '00000000-0000-0000-0000-0000000ca001', 'image', 'ready', 'f1000000-0000-0000-0000-00000000000' || n || '.jpg', 90000, null, null)
    from generate_series(2, 5) n $$,
  'the server registers four ready images');
select lives_ok($$ select public.register_campaign_file('f1000000-0000-0000-0000-000000000006',
    '00000000-0000-0000-0000-0000000ca001', 'pdf', 'ready', 'f1000000-0000-0000-0000-000000000006.pdf', 100000, 1, 'Second.pdf') $$,
  'the server registers a second ready PDF');
select lives_ok($$ select public.register_campaign_file('f1000000-0000-0000-0000-000000000007',
    '00000000-0000-0000-0000-0000000ca001', 'pdf', 'uploading', 'incoming/f1000000-0000-0000-0000-000000000007.pdf', null, null, 'Big.pdf') $$,
  'the server registers an upload that is still in progress, with no size yet');
select lives_ok($$ select public.register_campaign_file('f1000000-0000-0000-0000-000000000008',
    '00000000-0000-0000-0000-0000000ca002', 'image', 'ready', 'f1000000-0000-0000-0000-000000000008.jpg', 90000, null, null) $$,
  'the server registers Bola''s image');

-- Ada has 7 unattached rows; 13 more make 20.
select lives_ok($$ select public.register_campaign_file(('f2000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
    '00000000-0000-0000-0000-0000000ca001', 'image', 'ready', 'f2000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0') || '.jpg', 90000, null, null)
    from generate_series(1, 13) n $$,
  'Ada can hold 20 unattached files');
select throws_ok($$ select public.register_campaign_file('f2000000-0000-0000-0000-000000000099',
    '00000000-0000-0000-0000-0000000ca001', 'image', 'ready', 'f2000000-0000-0000-0000-000000000099.jpg', 90000, null, null) $$,
  'P0001', 'too_many_uploads', 'the 21st unattached file is refused');
select lives_ok($$ select public.register_campaign_file('f1000000-0000-0000-0000-000000000009',
    '00000000-0000-0000-0000-0000000ca002', 'pdf', 'uploading', 'incoming/f1000000-0000-0000-0000-000000000009.pdf', null, null, 'Bola.pdf') $$,
  'the limit is per business: Bola can still register');

-- Finishing and discarding an upload --------------------------------------------------------------------
select throws_ok($$ select public.finish_campaign_pdf('f1000000-0000-0000-0000-000000000007',
    '00000000-0000-0000-0000-0000000ca002', 'f1000000-0000-0000-0000-000000000007.pdf', 4000000, 12) $$,
  'P0002', null, 'another business cannot finish Ada''s upload');
select throws_ok($$ select public.finish_campaign_pdf('f1000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-0000000ca001', 'again.pdf', 4000000, 12) $$,
  'P0002', null, 'a file that is already ready cannot be finished again');
select lives_ok($$ select public.finish_campaign_pdf('f1000000-0000-0000-0000-000000000007',
    '00000000-0000-0000-0000-0000000ca001', 'f1000000-0000-0000-0000-000000000007.pdf', 4000000, 12) $$,
  'the owner''s upload is finished');
reset role;
select is((select array[state, path, bytes::text, pages::text] from public.campaign_files
            where id = 'f1000000-0000-0000-0000-000000000007'),
  array['ready', 'f1000000-0000-0000-0000-000000000007.pdf', '4000000', '12'], 'finishing sets the final path, size and pages');
select is((select name from public.campaign_files where id = 'f1000000-0000-0000-0000-000000000007'),
  'Big.pdf', 'the name given when the upload started survives finishing');

set local role service_role;
select is(public.discard_campaign_upload('f1000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000ca001'),
  null, 'discarding another business''s upload returns nothing');
select is(public.discard_campaign_upload('f1000000-0000-0000-0000-000000000008', '00000000-0000-0000-0000-0000000ca002'),
  null, 'a file that is already ready is not discarded');
select is(public.discard_campaign_upload('f1000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000ca002'),
  'incoming/f1000000-0000-0000-0000-000000000009.pdf', 'discarding your own upload in progress returns its path');
reset role;
select is((select count(*)::integer from public.campaign_files where id = 'f1000000-0000-0000-0000-000000000009'), 0,
  'the discarded row is gone');
select is((select count(*)::integer from public.campaign_files where id = 'f1000000-0000-0000-0000-000000000008'), 1,
  'the ready file is still there');

-- Setting attachments ------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca001"}'; -- Ada
select lives_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000001',
    '[{"url": "https://drive.google.com/x", "label": " Promo "}]',
    array['f1000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000002', 'f1000000-0000-0000-0000-000000000003']::uuid[]) $$,
  'Ada attaches a link, a PDF and two images to her draft');
reset role;
select is((select array[position::text, url, label] from public.campaign_links
            where campaign_id = 'ca000000-0000-0000-0000-000000000001'),
  array['1', 'https://drive.google.com/x', 'Promo'], 'the link is stored in position 1 with a trimmed label');
select is((select array_agg(id::text || ':' || coalesce(position::text, '-') order by id) from public.campaign_files
            where campaign_id = 'ca000000-0000-0000-0000-000000000001'),
  array['f1000000-0000-0000-0000-000000000001:-', 'f1000000-0000-0000-0000-000000000002:1', 'f1000000-0000-0000-0000-000000000003:2'],
  'the PDF has no position and the images are numbered in order');
set local role authenticated;
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca001"}'; -- Ada
select is(public.campaign_attachments('ca000000-0000-0000-0000-000000000001') -> 'files' -> 0 ->> 'name',
  'Brief.pdf', 'campaign_attachments() returns the PDF''s stored name');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca002"}'; -- Bola
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000001', '[]', '{}') $$,
  'P0001', 'campaign_locked', 'another business cannot change Ada''s campaign');
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca001"}'; -- Ada
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000003', '[]', '{}') $$,
  'P0001', 'campaign_locked', 'an open campaign''s attachments are locked');
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-0000000000ff', '[]', '{}') $$,
  'P0001', 'campaign_locked', 'an unknown campaign is refused the same way');
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000001', '[]',
    array['f1000000-0000-0000-0000-000000000008']::uuid[]) $$,
  'P0001', 'file_not_available', 'another business''s file cannot be attached');
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000001', '[]',
    array['f1000000-0000-0000-0000-000000000099']::uuid[]) $$,
  'P0001', 'file_not_available', 'an unknown file cannot be attached');
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000002', '[]',
    array['f1000000-0000-0000-0000-000000000002']::uuid[]) $$,
  'P0001', 'file_not_available', 'a file attached to K1 cannot be attached to K2');
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000001', '[]',
    array['f1000000-0000-0000-0000-000000000002', 'f1000000-0000-0000-0000-000000000002']::uuid[]) $$,
  'P0001', 'file_not_available', 'the same file twice is refused');
reset role;
-- An upload that has not finished is not available.
update public.campaign_files set state = 'uploading' where id = 'f1000000-0000-0000-0000-000000000007';
set local role authenticated;
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca001"}';
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000002', '[]',
    array['f1000000-0000-0000-0000-000000000007']::uuid[]) $$,
  'P0001', 'file_not_available', 'a file still uploading cannot be attached');
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000001', '[]',
    array['f1000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000006']::uuid[]) $$,
  'P0001', 'too_many_attachments', 'two PDFs are refused');
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000001', '[]',
    array['f1000000-0000-0000-0000-000000000002', 'f1000000-0000-0000-0000-000000000003',
          'f1000000-0000-0000-0000-000000000004', 'f1000000-0000-0000-0000-000000000005']::uuid[]) $$,
  'P0001', 'too_many_attachments', 'four images are refused');
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000002',
    (select jsonb_agg(jsonb_build_object('url', 'https://example.com/' || n)) from generate_series(1, 6) n), '{}') $$,
  'P0001', 'too_many_attachments', 'six links are refused');
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000002',
    '[{"url": "http://example.com/a"}]', '{}') $$,
  'P0001', 'link_invalid', 'a link must be https');
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000002',
    jsonb_build_array(jsonb_build_object('url', 'https://example.com/' || repeat('a', 500))), '{}') $$,
  'P0001', 'link_invalid', 'a link over 500 characters is refused');
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000002',
    jsonb_build_array(jsonb_build_object('url', 'https://example.com/a', 'label', repeat('l', 61))), '{}') $$,
  'P0001', 'link_invalid', 'a label over 60 characters is refused');
select throws_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000002',
    '[{"url": "https://exa mple.com/a"}]', '{}') $$,
  'P0001', 'link_invalid', 'a link with a space is refused');
reset role;
select is((select count(*)::integer from public.campaign_links where campaign_id = 'ca000000-0000-0000-0000-000000000002')
        + (select count(*)::integer from public.campaign_files where campaign_id = 'ca000000-0000-0000-0000-000000000002'), 0,
  'refused calls attached nothing to K2');

-- Calling again replaces: only the first image stays.
set local role authenticated;
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca001"}';
select lives_ok($$ select public.set_campaign_attachments('ca000000-0000-0000-0000-000000000001',
    '[{"url": "https://drive.google.com/x", "label": "Promo"}]', array['f1000000-0000-0000-0000-000000000002']::uuid[]) $$,
  'Ada replaces the attachments with one link and one image');
reset role;
select is((select array_agg(id::text || ':' || coalesce(campaign_id::text, '-') || ':' || coalesce(position::text, '-') order by id)
             from public.campaign_files where id in ('f1000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000002',
                                                      'f1000000-0000-0000-0000-000000000003')),
  array['f1000000-0000-0000-0000-000000000002:ca000000-0000-0000-0000-000000000001:1'],
  'the PDF and the second image are deleted (media migration 20261222100600) and the image keeps position 1');

-- Who can see them (campaign_attachments) --------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca001"}'; -- Ada
select is((select jsonb_array_length(public.campaign_attachments('ca000000-0000-0000-0000-000000000001') -> 'links')
         || '/' || jsonb_array_length(public.campaign_attachments('ca000000-0000-0000-0000-000000000001') -> 'files')),
  '1/1', 'Ada sees her own attachments on a draft');
select is(public.campaign_attachments('ca000000-0000-0000-0000-000000000001') -> 'files' -> 0 ->> 'path',
  'f1000000-0000-0000-0000-000000000002.jpg', 'a file comes with its storage path');
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca003"}'; -- Efe
select isnt(public.campaign_attachments('ca000000-0000-0000-0000-000000000001'), null, 'an admin sees them');
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca002"}'; -- Bola
select is(public.campaign_attachments('ca000000-0000-0000-0000-000000000001'), null, 'another business does not');
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca102"}'; -- C2
select is(public.campaign_attachments('ca000000-0000-0000-0000-000000000001'), null, 'a creator does not see a draft');
reset role;

update public.campaigns set content_style = 'storytelling' where status = 'draft' and content_style is null;
update public.campaigns set status = 'open', published_at = now(), submitted_at = now()
 where id = 'ca000000-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca102"}'; -- C2
select isnt(public.campaign_attachments('ca000000-0000-0000-0000-000000000001'), null, 'a creator sees an open campaign''s');
reset role;

-- The date trigger refuses a deadline moving earlier on a live campaign, so
-- go through draft (as postgres) to put it in the past.
update public.campaigns set status = 'draft' where id = 'ca000000-0000-0000-0000-000000000001';
update public.campaigns set applications_close_on = public.lagos_today() - 1
 where id = 'ca000000-0000-0000-0000-000000000001';
update public.campaigns set status = 'open' where id = 'ca000000-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca102"}'; -- C2
select is(public.campaign_attachments('ca000000-0000-0000-0000-000000000001'), null,
  'after applications close a creator who was not hired no longer sees them');
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca101"}'; -- C1, hired
select isnt(public.campaign_attachments('ca000000-0000-0000-0000-000000000001'), null,
  'a hired creator still does');
reset role;

-- Nobody writes the tables directly ----------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca001"}';
select throws_ok($$ insert into public.campaign_links (campaign_id, position, url)
    values ('ca000000-0000-0000-0000-000000000002', 1, 'https://example.com') $$, '42501', null, 'no direct insert into links');
select throws_ok($$ update public.campaign_links set url = 'https://example.com/z' $$, '42501', null, 'no direct update of links');
select throws_ok($$ delete from public.campaign_links $$, '42501', null, 'no direct delete from links');
select throws_ok($$ insert into public.campaign_files (owner_id, kind, state, path, bytes)
    values ('00000000-0000-0000-0000-0000000ca001', 'image', 'ready', 'z.jpg', 10) $$, '42501', null, 'no direct insert into files');
select throws_ok($$ update public.campaign_files set campaign_id = null $$, '42501', null, 'no direct update of files');
select throws_ok($$ delete from public.campaign_files $$, '42501', null, 'no direct delete from files');
reset role;

-- The orphan sweep ---------------------------------------------------------------------------------------
-- A loose upload that was never attached, two days old; every other loose file is fresh.
insert into public.campaign_files (id, owner_id, kind, state, path, bytes)
  values ('f1000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000ca001', 'image', 'ready',
          'f1000000-0000-0000-0000-00000000000a.jpg', 1000);
update public.campaign_files set created_at = now() - interval '2 days' where id = 'f1000000-0000-0000-0000-00000000000a';
set local role service_role;
select is(array(select public.delete_orphan_campaign_files()), array['f1000000-0000-0000-0000-00000000000a.jpg'],
  'the sweep returns only the old loose file''s path');
reset role;
select is((select count(*)::integer from public.campaign_files where id = 'f1000000-0000-0000-0000-00000000000a'), 0,
  'and deletes its row');
select is((select count(*)::integer from public.campaign_files where id = 'f1000000-0000-0000-0000-000000000006'), 1,
  'a fresh loose file stays');

-- Review for campaigns with attachments --------------------------------------------------------------
-- Ada has an approved campaign, so a plain fixed-price submission goes straight
-- to open; with a link attached it waits for an admin. Bola has none.
update public.campaigns set approved_at = now() where id = 'ca000000-0000-0000-0000-000000000003';

create function pg_temp.draft(title text) returns uuid language sql as $$
  select public.save_campaign_draft(
    campaign_id => null, title => title, brief => 'Show our new product to your followers.',
    guidelines => null, niches => '{}', states => '{}', verified_only => false,
    price_kobo => 5000000, places => 2,
    applications_close_on => public.lagos_today() + 5, post_from => public.lagos_today() + 11,
    deliver_by => public.lagos_today() + 30,
    platforms => '[{"platform": "instagram", "min_followers": null}]',
    deliverables => '[{"platform": "instagram", "kind": "post", "quantity": 1}]',
    payment_model => 'fixed', ends_on => public.lagos_today() + 40
  )
$$;
grant execute on function pg_temp.draft(text) to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca001"}'; -- Ada
select isnt(pg_temp.draft('Ada plain'), null, 'Ada saves a draft with no attachments');
select isnt(pg_temp.draft('Ada with link'), null, 'Ada saves a second draft');
select isnt(pg_temp.draft('Ada with image'), null, 'Ada saves a third draft');
select lives_ok($$ select public.set_campaign_attachments((select id from public.campaigns where title = 'Ada with link'),
    '[{"url": "https://drive.google.com/brief"}]', '{}') $$, 'Ada attaches a link to the second draft');
select lives_ok($$ select public.set_campaign_attachments((select id from public.campaigns where title = 'Ada with image'),
    '[]', array['f1000000-0000-0000-0000-000000000006']::uuid[]) $$, 'and a file to the third');
update public.campaigns set content_style = 'storytelling' where status = 'draft' and content_style is null;
select is(public.transition_campaign((select id from public.campaigns where title = 'Ada plain'), 'submit'),
  'open'::public.campaign_status, 'a trusted business''s plain campaign goes straight to open');
update public.campaigns set content_style = 'storytelling' where status = 'draft' and content_style is null;
select is(public.transition_campaign((select id from public.campaigns where title = 'Ada with link'), 'submit'),
  'pending_review'::public.campaign_status, 'a trusted business''s campaign with a link waits for review');
update public.campaigns set content_style = 'storytelling' where status = 'draft' and content_style is null;
select is(public.transition_campaign((select id from public.campaigns where title = 'Ada with image'), 'submit'),
  'pending_review'::public.campaign_status, 'and so does one with a file');

set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca002"}'; -- Bola
select isnt(pg_temp.draft('Bola first'), null, 'Bola saves her first draft');
update public.campaigns set content_style = 'storytelling' where status = 'draft' and content_style is null;
select is(public.transition_campaign((select id from public.campaigns where title = 'Bola first'), 'submit'),
  'pending_review'::public.campaign_status, 'a first campaign waits for review as before');
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca003"}'; -- Efe
select is(public.transition_campaign((select id from public.campaigns where title = 'Ada with link'), 'approve'),
  'open'::public.campaign_status, 'an admin approving a campaign with a link opens it');
reset role;

-- An admin removes one attachment --------------------------------------------------------------------
-- Three attachments sit on Ada's live campaign K3: a PDF, the second image and a link.
insert into public.campaign_files (id, owner_id, campaign_id, kind, state, path, bytes, pages, name, position) values
  ('f1000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000ca001', 'ca000000-0000-0000-0000-000000000003',
   'pdf', 'ready', 'f1000000-0000-0000-0000-0000000000a1.pdf', 200000, 3, 'brief.pdf', null),
  ('f1000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000ca001', 'ca000000-0000-0000-0000-000000000003',
   'image', 'ready', 'f1000000-0000-0000-0000-0000000000a2.jpg', 90000, null, null, 2),
  ('f1000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000ca001', null,
   'image', 'ready', 'f1000000-0000-0000-0000-0000000000a3.jpg', 90000, null, null, null);
insert into public.campaign_links (id, campaign_id, position, url, label) values
  ('11000000-0000-0000-0000-0000000000b1', 'ca000000-0000-0000-0000-000000000003', 1, 'https://drive.google.com/brief', null),
  ('11000000-0000-0000-0000-0000000000b2', 'ca000000-0000-0000-0000-000000000003', 2, 'https://example.com/moodboard', 'Mood board');

set local role authenticated;
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca001"}'; -- Ada
select throws_ok($$ select public.remove_campaign_attachment('file', 'f1000000-0000-0000-0000-0000000000a1', 'Not allowed here') $$,
  '42501', null, 'a business cannot remove an attachment');

set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca003"}'; -- Efe
select throws_ok($$ select public.remove_campaign_attachment('file', 'f1000000-0000-0000-0000-0000000000a1', '') $$,
  '22023', null, 'a removal needs a reason');
select throws_ok($$ select public.remove_campaign_attachment('file', 'f1000000-0000-0000-0000-0000000000a1', repeat('x', 201)) $$,
  '22023', null, 'a reason over 200 characters is refused');
select throws_ok($$ select public.remove_campaign_attachment('thing', 'f1000000-0000-0000-0000-0000000000a1', 'Shows a phone number') $$,
  '22023', null, 'only a file or a link can be removed');
select throws_ok($$ select public.remove_campaign_attachment('file', 'f1000000-0000-0000-0000-0000000000a3', 'Shows a phone number') $$,
  'P0002', null, 'a loose upload on no campaign is not an attachment and cannot be removed here');
select is(public.remove_campaign_attachment('file', 'f1000000-0000-0000-0000-0000000000a1', '  Shows a phone number  '),
  'f1000000-0000-0000-0000-0000000000a1.pdf', 'an admin removes the PDF and gets its storage path');
reset role;

select is((select count(*)::integer from public.campaign_files where id = 'f1000000-0000-0000-0000-0000000000a1'), 0,
  'the PDF row is gone');
select is((select count(*)::integer from public.moderation_events
            where kind = 'campaign_attachment_removed' and user_id = '00000000-0000-0000-0000-0000000ca001'
              and actor_id = '00000000-0000-0000-0000-0000000ca003' and reason = 'Shows a phone number'
              and detail = 'PDF “brief.pdf” on “Attachments K3” (ca000000-0000-0000-0000-000000000003)'), 1,
  'one moderation event records who, why and what');
select is((select count(*)::integer from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000ca001' and kind = 'campaign_attachment_removed'
              and data ->> 'what' = 'pdf' and data ->> 'label' = 'brief.pdf' and data ->> 'note' = 'Shows a phone number'
              and data ->> 'campaign_id' = 'ca000000-0000-0000-0000-000000000003'
              and data ->> 'campaign_title' = 'Attachments K3'), 1,
  'Ada is told which file went, from which campaign, and why');

set local role authenticated;
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca003"}'; -- Efe
select throws_ok($$ select public.remove_campaign_attachment('file', 'f1000000-0000-0000-0000-0000000000a1', 'Shows a phone number') $$,
  'P0002', null, 'removing the same file again finds nothing');
reset role;
select is((select count(*)::integer from public.moderation_events where kind = 'campaign_attachment_removed'), 1,
  'the repeat wrote no second event');
select is((select count(*)::integer from public.notifications where kind = 'campaign_attachment_removed'), 1,
  'and told nobody twice');

set local role authenticated;
set local request.jwt.claims = '{"sub": "ca5b5b5b-0000-0000-0000-0000000ca003"}'; -- Efe
select is(public.remove_campaign_attachment('file', 'f1000000-0000-0000-0000-0000000000a2', 'Not our product'), 'f1000000-0000-0000-0000-0000000000a2.jpg',
  'an admin removes an image');
select is(public.remove_campaign_attachment('link', '11000000-0000-0000-0000-0000000000b1', 'Leads to a shop elsewhere'), null,
  'removing a link returns null');
select is(public.remove_campaign_attachment('link', '11000000-0000-0000-0000-0000000000b2', 'Leads to a shop elsewhere'), null,
  'and so does removing a labelled one');
reset role;

select is((select count(*)::integer from public.campaign_links where campaign_id = 'ca000000-0000-0000-0000-000000000003'), 0,
  'both links are gone');
select is(array(select detail from public.moderation_events
                 where kind = 'campaign_attachment_removed' and detail not like 'PDF%' order by detail),
  array['Image 2 on “Attachments K3” (ca000000-0000-0000-0000-000000000003)',
        'Link https://drive.google.com/brief on “Attachments K3” (ca000000-0000-0000-0000-000000000003)',
        'Link https://example.com/moodboard on “Attachments K3” (ca000000-0000-0000-0000-000000000003)'],
  'the event details name the image, and the link by its address');
select is(array(select data ->> 'label' from public.notifications
                 where kind = 'campaign_attachment_removed' and data ->> 'what' <> 'pdf' order by data ->> 'label'),
  array['https://drive.google.com/brief', 'Image 2', 'Mood board'],
  'the notices label an image by position and a link by its label or address');


select * from finish();
rollback;
