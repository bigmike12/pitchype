-- Proves the rules from 20261205100700_rating_admin_tools: only admins read the
-- report queue (now with ids, the rated person's role and creator slugs),
-- dismiss a report or list hidden ratings; dismissing resolves one open report
-- and nothing else, and a second dismissal is refused; only a revealed rating
-- can be hidden; the rated person reads their own summary under the 3-rater
-- rule; and when a hire is revealed by a second rating while the first is
-- hidden, nobody is told about the hidden one, then or by the daily step.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(41);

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
  ('00000000-0000-0000-0000-0000000ea001', 'eaeaeaea-0000-0000-0000-0000000ea001', 'ada.adm@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ea002', 'eaeaeaea-0000-0000-0000-0000000ea002', 'kemi.adm@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ea003', 'eaeaeaea-0000-0000-0000-0000000ea003', 'tola.adm@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ea011', 'eaeaeaea-0000-0000-0000-0000000ea011', 'bayo.adm@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ea021', 'eaeaeaea-0000-0000-0000-0000000ea021', 'efe.adm@example.com', 'admin');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000ea001', 'Ada Admin Kitchen', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000ea002', 'Kemi Admin Shop', 'Kemi A', 'Oyo', 'Ibadan'),
  ('00000000-0000-0000-0000-0000000ea003', 'Tola Admin Studio', 'Tola B', 'Lagos', 'Yaba');

insert into public.influencer_profiles (user_id, display_name, state, city, slug) values
  ('00000000-0000-0000-0000-0000000ea011', 'Bayo Admins', 'Oyo', 'Ibadan', 'bayo-admins');

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at)
select ('ea000000-0000-0000-0000-00000000c00' || n)::uuid, b::uuid, 'open',
       'Admin tools test ' || n, 'A brief that is long enough for the checks.', 5000000, 5,
       public.lagos_today() + 10, public.lagos_today() + 20, now(), now()
  from (values
    (1, '00000000-0000-0000-0000-0000000ea001'),
    (2, '00000000-0000-0000-0000-0000000ea002'),
    (3, '00000000-0000-0000-0000-0000000ea003'),
    (4, '00000000-0000-0000-0000-0000000ea001')
  ) as t (n, b);

insert into public.applications (id, campaign_id, creator_id, status)
select ('ea000000-0000-0000-0000-00000000a00' || n)::uuid, ('ea000000-0000-0000-0000-00000000c00' || n)::uuid,
       '00000000-0000-0000-0000-0000000ea011', 'approved'
  from generate_series(1, 4) n;

insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by,
                                status, started_at, settled_at, settle_outcome, released_kobo, refunded_kobo)
select ('ea000000-0000-0000-0000-00000000e00' || n)::uuid, ('ea000000-0000-0000-0000-00000000a00' || n)::uuid,
       ('ea000000-0000-0000-0000-00000000c00' || n)::uuid, c.business_id,
       '00000000-0000-0000-0000-0000000ea011', 5000000, now() + interval '48 hours',
       'accepted', se - interval '5 days', se, 'release', 5000000, 0
  from (values
    (1, now() - interval '20 days'),
    (2, now() - interval '20 days'),
    (3, now() - interval '20 days'),
    (4, now())
  ) as t (n, se)
  join public.campaigns c on c.id = ('ea000000-0000-0000-0000-00000000c00' || n)::uuid;

update public.ratings_launch set launched_at = now() - interval '30 days';

insert into public.hire_ratings (id, engagement_id, rater_id, rated_id, rater_role, stars, comment, reveal_notified_at) values
  ('ea000000-0000-0000-0000-00000000f001', 'ea000000-0000-0000-0000-00000000e001',
   '00000000-0000-0000-0000-0000000ea001', '00000000-0000-0000-0000-0000000ea011', 'business', 5, 'Great work', now()),
  ('ea000000-0000-0000-0000-00000000f002', 'ea000000-0000-0000-0000-00000000e002',
   '00000000-0000-0000-0000-0000000ea002', '00000000-0000-0000-0000-0000000ea011', 'business', 4, 'Good', now()),
  ('ea000000-0000-0000-0000-00000000f003', 'ea000000-0000-0000-0000-00000000e003',
   '00000000-0000-0000-0000-0000000ea003', '00000000-0000-0000-0000-0000000ea011', 'business', 3, 'Fine', now()),
  ('ea000000-0000-0000-0000-00000000f004', 'ea000000-0000-0000-0000-00000000e004',
   '00000000-0000-0000-0000-0000000ea001', '00000000-0000-0000-0000-0000000ea011', 'business', 2, 'Unrevealed', null),
  ('ea000000-0000-0000-0000-00000000f005', 'ea000000-0000-0000-0000-00000000e001',
   '00000000-0000-0000-0000-0000000ea011', '00000000-0000-0000-0000-0000000ea001', 'influencer', 4, null, now());

-- Two open reports from Bayo: on Ada's and on Kemi's rating.
insert into public.rating_reports (id, rating_id, reporter_id, reason, note, created_at) values
  ('ea000000-0000-0000-0000-00000000d001', 'ea000000-0000-0000-0000-00000000f001',
   '00000000-0000-0000-0000-0000000ea011', 'untrue', 'Never happened', now() - interval '2 hours'),
  ('ea000000-0000-0000-0000-00000000d002', 'ea000000-0000-0000-0000-00000000f002',
   '00000000-0000-0000-0000-0000000ea011', 'abusive', null, now() - interval '1 hour');

-- The report queue ----------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea021"}'; -- Efe
select is((select array_agg(report_id::text order by reported_at) from public.list_rating_reports()),
  array['ea000000-0000-0000-0000-00000000d001', 'ea000000-0000-0000-0000-00000000d002'],
  'the admin sees both open reports, oldest first');
select is((select array[reporter_id::text, rater_id::text, rater_name, coalesce(rater_slug, 'none'),
                        rated_id::text, rated_role::text, rated_name, rated_slug]
             from public.list_rating_reports() where report_id = 'ea000000-0000-0000-0000-00000000d001'),
  array['00000000-0000-0000-0000-0000000ea011', '00000000-0000-0000-0000-0000000ea001', 'Ada Admin Kitchen', 'none',
        '00000000-0000-0000-0000-0000000ea011', 'influencer', 'Bayo Admins', 'bayo-admins'],
  'each report carries the reporter, both people, the rated role and the creator''s slug');
select is((select array[stars::text, comment, engagement_id::text, note]
             from public.list_rating_reports() where report_id = 'ea000000-0000-0000-0000-00000000d001'),
  array['5', 'Great work', 'ea000000-0000-0000-0000-00000000e001', 'Never happened'],
  'and the rating, the hire and the reporter''s note');

set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea011"}'; -- Bayo
select throws_ok($$ select * from public.list_rating_reports() $$, '42501', null,
  'a creator can''t read the queue');
set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea002"}'; -- Kemi
select throws_ok($$ select * from public.list_rating_reports() $$, '42501', null,
  'nor can a business');
reset role;

-- Dismissing a report -------------------------------------------------------------
-- Every notice there is before the dismissals, to prove they add none.
create temp table notices_before on commit drop as
  select count(*)::integer as n from public.notifications;

set local role authenticated;
set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea011"}'; -- Bayo
select throws_ok($$ select public.dismiss_rating_report('ea000000-0000-0000-0000-00000000d001') $$,
  '42501', null, 'the reporter can''t dismiss a report');
set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea001"}'; -- Ada
select throws_ok($$ select public.dismiss_rating_report('ea000000-0000-0000-0000-00000000d001') $$,
  '42501', null, 'nor can the rater');

set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea021"}'; -- Efe
select throws_ok($$ select public.dismiss_rating_report('ea000000-0000-0000-0000-00000000d001', repeat('a', 501)) $$,
  '22023', null, 'a note over 500 characters is refused');
select throws_ok($$ select public.dismiss_rating_report('ea000000-0000-0000-0000-00000000d009') $$,
  'P0002', null, 'a report that doesn''t exist is refused');
select lives_ok($$ select public.dismiss_rating_report('ea000000-0000-0000-0000-00000000d001', E'  Fair comment \n') $$,
  'the admin dismisses the report on Ada''s rating, with a note');
select throws_ok($$ select public.dismiss_rating_report('ea000000-0000-0000-0000-00000000d001') $$,
  'P0002', null, 'dismissing it again is refused');
select is((select array_agg(report_id::text) from public.list_rating_reports()),
  array['ea000000-0000-0000-0000-00000000d002'], 'the queue keeps only the other report');
reset role;

select is((select array[resolved_by::text, (resolved_at is not null)::text, resolution_note]
             from public.rating_reports where id = 'ea000000-0000-0000-0000-00000000d001'),
  array['00000000-0000-0000-0000-0000000ea021', 'true', 'Fair comment'],
  'the report records who dismissed it, when, and the trimmed note');
select is((select hidden_at from public.hire_ratings where id = 'ea000000-0000-0000-0000-00000000f001'),
  null, 'dismissing leaves the rating visible');
select is((select count(*)::integer from public.notifications),
  (select n from notices_before), 'and tells nobody');
select is((select count(*)::integer from public.moderation_events
            where user_id = '00000000-0000-0000-0000-0000000ea001'),
  0, 'and records no moderation event');

set local role authenticated;
set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea011"}'; -- Bayo
select lives_ok($$ select public.report_rating('ea000000-0000-0000-0000-00000000f001', 'other') $$,
  'once dismissed, Bayo can report the rating again');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea021"}'; -- Efe
select lives_ok($$ select public.dismiss_rating_report('ea000000-0000-0000-0000-00000000d002', '   ') $$,
  'a blank note is no note');
reset role;
select is((select resolution_note from public.rating_reports where id = 'ea000000-0000-0000-0000-00000000d002'),
  null, 'and is stored as none');

-- Hiding only revealed ratings ------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea021"}'; -- Efe
select throws_ok($$ select public.hide_rating('ea000000-0000-0000-0000-00000000f004', 'Not about the work') $$,
  'P0001', 'rating_not_revealed', 'an admin can''t hide a rating before the reveal');
select throws_ok($$ select public.hide_rating('ea000000-0000-0000-0000-00000000f009', 'Not about the work') $$,
  'P0002', null, 'a rating that doesn''t exist is still "no such rating"');
select lives_ok($$ select public.hide_rating('ea000000-0000-0000-0000-00000000f003', 'Not about the work') $$,
  'a revealed rating can be hidden');
select throws_ok($$ select public.hide_rating('ea000000-0000-0000-0000-00000000f003', 'Again') $$,
  'P0002', null, 'hiding it twice is "no such rating"');
reset role;
select is((select hidden_at from public.hire_ratings where id = 'ea000000-0000-0000-0000-00000000f004'),
  null, 'the unrevealed rating is untouched');
select is((select count(*)::integer from public.notifications
            where kind = 'rating_hidden' and data->>'engagement_id' = 'ea000000-0000-0000-0000-00000000e003'),
  2, 'hiding still tells both people');
select is((select count(*)::integer from public.notifications
            where kind = 'rating_hidden' and data->>'engagement_id' = 'ea000000-0000-0000-0000-00000000e004'),
  0, 'the refused hiding told nobody');

-- Recently hidden ----------------------------------------------------------------------
update public.hire_ratings
   set hidden_at = now() - interval '1 day', hidden_by = '00000000-0000-0000-0000-0000000ea021',
       hidden_reason = 'Older hiding', reply = 'My reply', replied_at = now() - interval '2 days'
 where id = 'ea000000-0000-0000-0000-00000000f002';

set local role authenticated;
set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea021"}'; -- Efe
select is((select array_agg(rating_id::text) from public.list_hidden_ratings()),
  array['ea000000-0000-0000-0000-00000000f003', 'ea000000-0000-0000-0000-00000000f002'],
  'hidden ratings are listed newest hiding first');
select is((select array[stars::text, comment, reply, hidden_reason, rater_name, rated_name, engagement_id::text]
             from public.list_hidden_ratings() where rating_id = 'ea000000-0000-0000-0000-00000000f002'),
  array['4', 'Good', 'My reply', 'Older hiding', 'Kemi Admin Shop', 'Bayo Admins', 'ea000000-0000-0000-0000-00000000e002'],
  'with the rating, the reply, the reason, both names and the hire');
select is((select array_agg(rating_id::text) from public.list_hidden_ratings(1, 1)),
  array['ea000000-0000-0000-0000-00000000f002'], 'a page at a time');
select throws_ok($$ select * from public.list_hidden_ratings(0, 0) $$, '22023', null,
  'a page of no rows is refused');
select throws_ok($$ select * from public.list_hidden_ratings(201, 0) $$, '22023', null,
  'as is one over 200 rows');
select throws_ok($$ select * from public.list_hidden_ratings(10, -1) $$, '22023', null,
  'and a negative offset');
set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea011"}'; -- Bayo
select throws_ok($$ select * from public.list_hidden_ratings() $$, '42501', null,
  'a creator can''t list hidden ratings');
reset role;

-- The rated person's own summary ---------------------------------------------------------
-- Bayo now has one visible voice (Ada's r1), so no average.
set local role authenticated;
set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea011"}'; -- Bayo
select is((select array[raters::text, coalesce(average::text, 'none')] from public.own_rating_summary()),
  array['1', 'none'], 'with one visible rater Bayo sees no average of his own');
reset role;

update public.hire_ratings set hidden_at = null, hidden_by = null, hidden_reason = null
 where id in ('ea000000-0000-0000-0000-00000000f002', 'ea000000-0000-0000-0000-00000000f003');

set local role authenticated;
set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea011"}'; -- Bayo
select is((select array[raters::text, average::text] from public.own_rating_summary()),
  array['3', '4.0'], 'with three visible raters he sees his average, as businesses would');
set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea001"}'; -- Ada
select is((select array[raters::text, coalesce(average::text, 'none')] from public.own_rating_summary()),
  array['1', 'none'], 'Ada reads her own summary, one creator, no average');
reset role;

set local role anon;
select throws_ok($$ select * from public.own_rating_summary() $$, '42501', null,
  'signed-out visitors can''t call it');
reset role;

-- A hidden rating revealed by the second rating ---------------------------------------------
-- Ada's rating on hire 4 was hidden before the reveal (as hide_rating() allowed
-- until this migration). Bayo's rating now reveals the hire: Ada is told about
-- Bayo's rating, Bayo is told nothing (he acted, and Ada's rating is hidden),
-- and the daily step never announces the hidden one later.
update public.hire_ratings
   set hidden_at = now(), hidden_by = '00000000-0000-0000-0000-0000000ea021', hidden_reason = 'Hidden early'
 where id = 'ea000000-0000-0000-0000-00000000f004';

set local role authenticated;
set local request.jwt.claims = '{"sub": "eaeaeaea-0000-0000-0000-0000000ea011"}'; -- Bayo
select lives_ok($$ select public.rate_hire('ea000000-0000-0000-0000-00000000e004', 5, 'Lovely to work with') $$,
  'Bayo''s rating reveals hire 4');
reset role;

select is((select count(*)::integer from public.notifications
            where kind = 'rating_revealed' and data->>'engagement_id' = 'ea000000-0000-0000-0000-00000000e004'
              and user_id = '00000000-0000-0000-0000-0000000ea001'),
  1, 'Ada is told Bayo''s rating is visible');
select is((select count(*)::integer from public.notifications
            where kind = 'rating_revealed' and data->>'engagement_id' = 'ea000000-0000-0000-0000-00000000e004'
              and user_id = '00000000-0000-0000-0000-0000000ea011'),
  0, 'Bayo is told nothing about the hidden rating');
select is(public.run_rating_reveals(), 0, 'and the daily step announces nothing later');

select * from finish();
rollback;
