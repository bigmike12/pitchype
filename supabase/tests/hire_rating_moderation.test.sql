-- Proves the rules from 20261205100300_rating_replies_and_reports: the rated
-- person can reply once to a revealed, visible rating and change the reply for
-- 7 days from the first one; contact details are refused (not a strike) and a
-- block doesn't stop replying; the rated person can report a revealed rating,
-- with one open report at a time; only admins hide and unhide, each with a
-- reason, written to moderation_events; hiding resolves the rating's open
-- reports, and a hidden rating stops counting towards the 3-rater minimum;
-- the rated person's own list gives a hidden rating without its stars,
-- comment or reply (20261205100800_hidden_rating_reads).
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(72);

-- Setup, as the database owner ------------------------------------------------
-- Ada, Kemi and Tola are businesses, Bayo is a creator, Efe is an admin.
-- Hires 1–3 are Ada's, Kemi's and Tola's with Bayo, settled 20 days ago, so
-- their ratings are revealed by time. Hire 4 is Ada's with Bayo, settled now,
-- and Ada's rating on it is still hidden by the double-blind.
--   rating r1: Ada  → Bayo 5 "Great work"   (hire 1)
--   rating r2: Kemi → Bayo 4 "Good"         (hire 2)
--   rating r3: Tola → Bayo 3 "Fine"         (hire 3)
--   rating r4: Ada  → Bayo 2 "Unrevealed"   (hire 4)
--   rating r5: Bayo → Ada  4                (hire 1)

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000cd001', 'cdcdcdcd-0000-0000-0000-0000000cd001', 'ada.mod@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000cd002', 'cdcdcdcd-0000-0000-0000-0000000cd002', 'kemi.mod@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000cd003', 'cdcdcdcd-0000-0000-0000-0000000cd003', 'tola.mod@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000cd011', 'cdcdcdcd-0000-0000-0000-0000000cd011', 'bayo.mod@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cd021', 'cdcdcdcd-0000-0000-0000-0000000cd021', 'efe.mod@example.com', 'admin');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000cd001', 'Ada Mod Kitchen', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000cd002', 'Kemi Mod Shop', 'Kemi A', 'Oyo', 'Ibadan'),
  ('00000000-0000-0000-0000-0000000cd003', 'Tola Mod Studio', 'Tola B', 'Lagos', 'Yaba');

insert into public.influencer_profiles (user_id, display_name, state, city) values
  ('00000000-0000-0000-0000-0000000cd011', 'Bayo Mods', 'Oyo', 'Ibadan');

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at)
select ('cd000000-0000-0000-0000-00000000c00' || n)::uuid, b::uuid, 'open',
       'Moderation test ' || n, 'A brief that is long enough for the checks.', 5000000, 5,
       public.lagos_today() + 10, public.lagos_today() + 20, now(), now()
  from (values
    (1, '00000000-0000-0000-0000-0000000cd001'),
    (2, '00000000-0000-0000-0000-0000000cd002'),
    (3, '00000000-0000-0000-0000-0000000cd003'),
    (4, '00000000-0000-0000-0000-0000000cd001')
  ) as t (n, b);

insert into public.applications (id, campaign_id, creator_id, status)
select ('cd000000-0000-0000-0000-00000000a00' || n)::uuid, ('cd000000-0000-0000-0000-00000000c00' || n)::uuid,
       '00000000-0000-0000-0000-0000000cd011', 'approved'
  from generate_series(1, 4) n;

insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by,
                                status, started_at, settled_at, settle_outcome, released_kobo, refunded_kobo)
select ('cd000000-0000-0000-0000-00000000e00' || n)::uuid, ('cd000000-0000-0000-0000-00000000a00' || n)::uuid,
       ('cd000000-0000-0000-0000-00000000c00' || n)::uuid, c.business_id,
       '00000000-0000-0000-0000-0000000cd011', 5000000, now() + interval '48 hours',
       'accepted', se - interval '5 days', se, 'release', 5000000, 0
  from (values
    (1, now() - interval '20 days'),
    (2, now() - interval '20 days'),
    (3, now() - interval '20 days'),
    (4, now())
  ) as t (n, se)
  join public.campaigns c on c.id = ('cd000000-0000-0000-0000-00000000c00' || n)::uuid;

update public.ratings_launch set launched_at = now() - interval '30 days';

insert into public.hire_ratings (id, engagement_id, rater_id, rated_id, rater_role, stars, comment) values
  ('cd000000-0000-0000-0000-00000000f001', 'cd000000-0000-0000-0000-00000000e001',
   '00000000-0000-0000-0000-0000000cd001', '00000000-0000-0000-0000-0000000cd011', 'business', 5, 'Great work'),
  ('cd000000-0000-0000-0000-00000000f002', 'cd000000-0000-0000-0000-00000000e002',
   '00000000-0000-0000-0000-0000000cd002', '00000000-0000-0000-0000-0000000cd011', 'business', 4, 'Good'),
  ('cd000000-0000-0000-0000-00000000f003', 'cd000000-0000-0000-0000-00000000e003',
   '00000000-0000-0000-0000-0000000cd003', '00000000-0000-0000-0000-0000000cd011', 'business', 3, 'Fine'),
  ('cd000000-0000-0000-0000-00000000f004', 'cd000000-0000-0000-0000-00000000e004',
   '00000000-0000-0000-0000-0000000cd001', '00000000-0000-0000-0000-0000000cd011', 'business', 2, 'Unrevealed'),
  ('cd000000-0000-0000-0000-00000000f005', 'cd000000-0000-0000-0000-00000000e001',
   '00000000-0000-0000-0000-0000000cd011', '00000000-0000-0000-0000-0000000cd001', 'influencer', 4, null);

-- Bayo has blocked Ada; it must not stop him replying to her rating.
insert into public.user_blocks (blocker_id, blocked_id)
values ('00000000-0000-0000-0000-0000000cd011', '00000000-0000-0000-0000-0000000cd001');

select ok(public.hire_rating_revealed('cd000000-0000-0000-0000-00000000e002'), 'hire 2 is revealed by time');
select ok(not public.hire_rating_revealed('cd000000-0000-0000-0000-00000000e004'), 'hire 4 is not revealed');

-- Replies -----------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd011"}'; -- Bayo
select lives_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f001', E'  Thank you, Ada \n') $$,
  'Bayo replies to Ada''s revealed rating, blocked or not');
select is((select array[reply, reply_editable::text] from public.own_received_ratings()
            where rating_id = 'cd000000-0000-0000-0000-00000000f001'),
  array['Thank you, Ada', 'true'], 'he sees his reply, trimmed, and can still change it');
select throws_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f001', 'Call me on 08012345678') $$,
  'P0001', 'rating_contact_details', 'a reply with contact details is refused');
select throws_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f001', E'  \t ') $$,
  '22023', null, 'a blank reply is refused');
select throws_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f001', null) $$,
  '22023', null, 'a missing reply is refused');
select throws_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f001', repeat('a', 501)) $$,
  '22023', null, 'a reply over 500 characters is refused');
select lives_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f002', repeat('a', 500)) $$,
  'a reply of exactly 500 characters is fine');
select throws_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f004', 'Thanks') $$,
  'P0002', null, 'Bayo can''t reply to a rating that isn''t revealed');
select throws_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f009', 'Thanks') $$,
  'P0002', null, 'nor to one that doesn''t exist');
select throws_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f005', 'My own rating') $$,
  'P0002', null, 'nor to a rating he wrote');

set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd001"}'; -- Ada
select throws_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f001', 'Adding to my rating') $$,
  'P0002', null, 'the rater can''t reply to her own rating');
set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd002"}'; -- Kemi
select throws_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f001', 'Not mine') $$,
  'P0002', null, 'nor can someone else');
select is((select reply from public.list_creator_ratings('00000000-0000-0000-0000-0000000cd011')
            where rating_id = 'cd000000-0000-0000-0000-00000000f001'),
  'Thank you, Ada', 'other businesses see the reply under the rating');
set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd001"}'; -- Ada
select is(public.hire_rating_state('cd000000-0000-0000-0000-00000000e001') #>> '{mine,reply}',
  'Thank you, Ada', 'Ada sees Bayo''s reply under her own rating on the hire page');
reset role;

-- A reply can't be written before the reveal; if one were stored, the rater
-- still wouldn't see it until then (20261205100600).
update public.hire_ratings set reply = 'Too early', replied_at = now()
 where id = 'cd000000-0000-0000-0000-00000000f004';
set local role authenticated;
set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd001"}'; -- Ada
select is(public.hire_rating_state('cd000000-0000-0000-0000-00000000e004') -> 'mine',
  '{"stars": 2, "comment": "Unrevealed", "reply": null, "hidden": false}'::jsonb,
  'before the reveal the rater sees no reply');
reset role;
update public.hire_ratings set reply = null, replied_at = null
 where id = 'cd000000-0000-0000-0000-00000000f004';

select is((select count(*)::integer from public.moderation_events
            where user_id = '00000000-0000-0000-0000-0000000cd011' and kind = 'strike'),
  0, 'a reply refused for contact details is not a strike');

-- The 7 days run from the first reply; an edit doesn't move them.
update public.hire_ratings set replied_at = now() - interval '3 days'
 where id = 'cd000000-0000-0000-0000-00000000f001';

set local role authenticated;
set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd011"}'; -- Bayo
select lives_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f001', 'Thank you, Ada. It was fun.') $$,
  'Bayo changes his reply 3 days later');
reset role;

select is((select array[reply, (replied_at = now() - interval '3 days')::text] from public.hire_ratings
            where id = 'cd000000-0000-0000-0000-00000000f001'),
  array['Thank you, Ada. It was fun.', 'true'], 'the edit changes the reply, not when it was first written');

update public.hire_ratings set replied_at = now() - interval '7 days 1 second'
 where id = 'cd000000-0000-0000-0000-00000000f001';

set local role authenticated;
set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd011"}'; -- Bayo
select throws_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f001', 'One more change') $$,
  'P0001', 'reply_closed', 'after 7 days the reply is fixed');
select is((select reply_editable from public.own_received_ratings()
            where rating_id = 'cd000000-0000-0000-0000-00000000f001'),
  false, 'and the list says so');
reset role;

select is((select reply from public.hire_ratings where id = 'cd000000-0000-0000-0000-00000000f001'),
  'Thank you, Ada. It was fun.', 'the refused edit changed nothing');

-- Reports -----------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd011"}'; -- Bayo
select isnt(public.report_rating('cd000000-0000-0000-0000-00000000f002', 'untrue', E'  It never happened \n'), null,
  'Bayo reports Kemi''s rating');
select throws_ok($$ select public.report_rating('cd000000-0000-0000-0000-00000000f002', 'abusive') $$,
  'P0001', 'report_open', 'a second report while the first is open is refused');
select lives_ok($$ select public.report_rating('cd000000-0000-0000-0000-00000000f003', 'other', '   ') $$,
  'he reports Tola''s rating with no note');
select throws_ok($$ select public.report_rating('cd000000-0000-0000-0000-00000000f001', 'other', repeat('a', 501)) $$,
  '22023', null, 'a note over 500 characters is refused');
select throws_ok($$ select public.report_rating('cd000000-0000-0000-0000-00000000f001', null) $$,
  '22023', null, 'a report needs a reason');
select throws_ok($$ select public.report_rating('cd000000-0000-0000-0000-00000000f004', 'untrue') $$,
  'P0002', null, 'he can''t report a rating that isn''t revealed');
select throws_ok($$ select public.report_rating('cd000000-0000-0000-0000-00000000f005', 'untrue') $$,
  'P0002', null, 'nor his own rating');
select throws_ok($$ select public.report_rating('cd000000-0000-0000-0000-00000000f009', 'untrue') $$,
  'P0002', null, 'nor one that doesn''t exist');
select throws_ok($$ select public.list_rating_reports() $$,
  '42501', null, 'only admins read the report queue');

set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd002"}'; -- Kemi
select throws_ok($$ select public.report_rating('cd000000-0000-0000-0000-00000000f001', 'abusive') $$,
  'P0002', null, 'only the rated person reports a rating');
select throws_ok($$ select * from public.rating_reports $$,
  '42501', null, 'nobody reads reports directly');
reset role;

select is((select array[reason::text, note, reporter_id::text] from public.rating_reports
            where rating_id = 'cd000000-0000-0000-0000-00000000f002'),
  array['untrue', 'It never happened', '00000000-0000-0000-0000-0000000cd011'], 'the report is stored with its note trimmed');
select is((select note from public.rating_reports where rating_id = 'cd000000-0000-0000-0000-00000000f003'),
  null, 'a blank note is stored as none');
select throws_ok($$ insert into public.rating_reports (rating_id, reporter_id, reason)
                    values ('cd000000-0000-0000-0000-00000000f002', '00000000-0000-0000-0000-0000000cd011', 'other') $$,
  '23505', null, 'one open report per rating and reporter');

-- The report on Kemi's rating came first.
update public.rating_reports set created_at = now() - interval '1 hour'
 where rating_id = 'cd000000-0000-0000-0000-00000000f002';

set local role authenticated;
set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd021"}'; -- Efe
select results_eq(
  $$ select rating_id::text, engagement_id::text, reason::text, note, stars::integer, comment,
            rater_name, rated_name from public.list_rating_reports() $$,
  $$ values ('cd000000-0000-0000-0000-00000000f002', 'cd000000-0000-0000-0000-00000000e002', 'untrue',
             'It never happened', 4, 'Good', 'Kemi Mod Shop', 'Bayo Mods'),
            ('cd000000-0000-0000-0000-00000000f003', 'cd000000-0000-0000-0000-00000000e003', 'other',
             null, 3, 'Fine', 'Tola Mod Studio', 'Bayo Mods') $$,
  'an admin sees the open reports, oldest first, with the rating, both names and the hire');
select is((select reply from public.list_rating_reports()
            where rating_id = 'cd000000-0000-0000-0000-00000000f002'),
  repeat('a', 500), 'and the reply under the rating');

-- Hiding ------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd002"}'; -- Kemi
select is((select array[raters::text, average::text] from public.creator_rating_summaries(
             array['00000000-0000-0000-0000-0000000cd011']::uuid[])),
  array['3', '4.0'], 'before hiding, Bayo has 3 raters and an average');
select throws_ok($$ select public.hide_rating('cd000000-0000-0000-0000-00000000f002', 'Not about the job') $$,
  '42501', null, 'a business can''t hide a rating');
set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd011"}'; -- Bayo
select throws_ok($$ select public.hide_rating('cd000000-0000-0000-0000-00000000f002', 'Not about the job') $$,
  '42501', null, 'nor can the rated person');

set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd021"}'; -- Efe
select throws_ok($$ select public.hide_rating('cd000000-0000-0000-0000-00000000f002', null) $$,
  '22023', null, 'hiding needs a reason');
select throws_ok($$ select public.hide_rating('cd000000-0000-0000-0000-00000000f002', E'  \n ') $$,
  '22023', null, 'a blank reason is refused');
select throws_ok($$ select public.hide_rating('cd000000-0000-0000-0000-00000000f002', ' ab ') $$,
  '22023', null, 'a reason under 3 characters is refused');
select throws_ok($$ select public.hide_rating('cd000000-0000-0000-0000-00000000f002', repeat('a', 501)) $$,
  '22023', null, 'a reason over 500 characters is refused');
select throws_ok($$ select public.hide_rating('cd000000-0000-0000-0000-00000000f009', 'No such rating') $$,
  'P0002', null, 'hiding a rating that doesn''t exist is refused');
select lives_ok($$ select public.hide_rating('cd000000-0000-0000-0000-00000000f002', '  Not about the job  ') $$,
  'Efe hides Kemi''s rating of Bayo');
select throws_ok($$ select public.hide_rating('cd000000-0000-0000-0000-00000000f002', 'Again') $$,
  'P0002', null, 'hiding it twice is refused');
select is((select count(*)::integer from public.list_rating_reports()), 1,
  'hiding resolved the report on that rating, and only that one');

set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd002"}'; -- Kemi
select is((select array[raters::text, coalesce(average::text, 'none')] from public.creator_rating_summaries(
             array['00000000-0000-0000-0000-0000000cd011']::uuid[])),
  array['2', 'none'], 'after hiding, Bayo has 2 raters and no average');
select is((select count(*)::integer from public.list_creator_ratings('00000000-0000-0000-0000-0000000cd011')),
  0, 'and businesses see no list');
select is(public.hire_rating_state('cd000000-0000-0000-0000-00000000e002') -> 'mine',
  '{"stars": 4, "comment": "Good", "reply": null, "hidden": true}'::jsonb,
  'Kemi sees her rating marked hidden, without the reply it took with it');

set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd011"}'; -- Bayo
select is((select array[hidden::text, coalesce(comment, 'none'), coalesce(stars::text, 'none'), coalesce(reply, 'none')]
             from public.own_received_ratings()
            where rating_id = 'cd000000-0000-0000-0000-00000000f002'),
  array['true', 'none', 'none', 'none'], 'Bayo sees it as hidden, without its stars, comment or his reply');
select throws_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f002', 'Changing my reply') $$,
  'P0002', null, 'he can''t reply to a hidden rating');
select throws_ok($$ select public.report_rating('cd000000-0000-0000-0000-00000000f002', 'abusive') $$,
  'P0002', null, 'nor report it');
reset role;

select is((select array[hidden_by::text, hidden_reason] from public.hire_ratings
            where id = 'cd000000-0000-0000-0000-00000000f002'),
  array['00000000-0000-0000-0000-0000000cd021', 'Not about the job'], 'the rating records who hid it and why');
select is((select array[resolved_by::text, (resolved_at is not null)::text] from public.rating_reports
            where rating_id = 'cd000000-0000-0000-0000-00000000f002'),
  array['00000000-0000-0000-0000-0000000cd021', 'true'], 'the report is resolved by the admin who hid it');
select is((select array[user_id::text, actor_id::text, reason] from public.moderation_events
            where kind = 'rating_hidden'),
  array['00000000-0000-0000-0000-0000000cd002', '00000000-0000-0000-0000-0000000cd021', 'Not about the job'],
  'moderation_events records the hiding against the rating''s author, with the reason');

-- Unhiding ----------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd002"}'; -- Kemi
select throws_ok($$ select public.unhide_rating('cd000000-0000-0000-0000-00000000f002', 'Please put it back') $$,
  '42501', null, 'a business can''t unhide a rating');
set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd021"}'; -- Efe
select throws_ok($$ select public.unhide_rating('cd000000-0000-0000-0000-00000000f002', 'no') $$,
  '22023', null, 'unhiding needs a reason of 3 characters or more');
select throws_ok($$ select public.unhide_rating('cd000000-0000-0000-0000-00000000f001', 'Not hidden') $$,
  'P0002', null, 'unhiding a rating that isn''t hidden is refused');
select lives_ok($$ select public.unhide_rating('cd000000-0000-0000-0000-00000000f002', 'Checked again: it is fair') $$,
  'Efe unhides it');

set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd002"}'; -- Kemi
select is((select array[raters::text, average::text] from public.creator_rating_summaries(
             array['00000000-0000-0000-0000-0000000cd011']::uuid[])),
  array['3', '4.0'], 'unhiding restores the 3 raters and the average');
select is((select count(*)::integer from public.list_creator_ratings('00000000-0000-0000-0000-0000000cd011')),
  3, 'and the list');
set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd011"}'; -- Bayo
select lives_ok($$ select public.report_rating('cd000000-0000-0000-0000-00000000f002', 'abusive') $$,
  'with the old report resolved, Bayo can report it again');
reset role;

select is((select array[(hidden_at is null)::text, (hidden_by is null)::text, (hidden_reason is null)::text]
             from public.hire_ratings where id = 'cd000000-0000-0000-0000-00000000f002'),
  array['true', 'true', 'true'], 'the rating is no longer marked hidden');
select is((select array[user_id::text, actor_id::text, reason] from public.moderation_events
            where kind = 'rating_unhidden'),
  array['00000000-0000-0000-0000-0000000cd002', '00000000-0000-0000-0000-0000000cd021', 'Checked again: it is fair'],
  'moderation_events records the unhiding too');

-- A reason can be as long as 500 characters. (Hiding a rating before the
-- reveal is refused since 20261205100700; hire_rating_admin.test.sql.)
set local role authenticated;
set local request.jwt.claims = '{"sub": "cdcdcdcd-0000-0000-0000-0000000cd021"}'; -- Efe
select lives_ok($$ select public.hide_rating('cd000000-0000-0000-0000-00000000f001', repeat('b', 500)) $$,
  'an admin can hide a rating with a 500-character reason');
reset role;
select is((select char_length(reason) from public.moderation_events where kind = 'rating_hidden'
            and user_id = '00000000-0000-0000-0000-0000000cd001'),
  500, 'and moderation_events keeps the whole reason');

-- Grants ------------------------------------------------------------------------
set local role anon;
select throws_ok($$ select public.reply_to_rating('cd000000-0000-0000-0000-00000000f001', 'Hi') $$,
  '42501', null, 'signed-out visitors can''t reply');
select throws_ok($$ select public.report_rating('cd000000-0000-0000-0000-00000000f001', 'other') $$,
  '42501', null, 'nor report');
reset role;

select * from finish();
rollback;
