-- Proves the reads from 20261205100100_hire_rating_reads: a rated person's
-- summary and list count one voice per rater (their latest revealed, visible
-- rating), show nothing to others under 3 raters, and never return an
-- unrevealed or hidden rating; the rated person sees every revealed rating
-- they received; creator ratings are for businesses and admins, business
-- ratings for creators, admins and that business; campaign cards carry the
-- business's summary for creators, admins and the owner only; and closes_at
-- is given only while the hire is open for rating.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(76);

-- Setup, as the database owner ------------------------------------------------
-- Businesses: Ada, Kemi, Tola, Nkem. Creators: Bayo, Dayo, Funmi. Admin: Efe.
-- One campaign and application per hire. Ratings are written directly here;
-- a hire settled 20 or 30 days ago is revealed by time, one settled now with
-- one rating is not.
--   hire  business creator settled   ratings
--    1    Ada      Bayo    20d ago   Ada→Bayo 5 (replied), Bayo→Ada 4
--    2    Kemi     Bayo    20d ago   Kemi→Bayo 4 (replied 8 days ago)
--    3    Tola     Bayo    20d ago   Tola→Bayo 4 (Tola's latest)
--    4    Tola     Bayo    30d ago   Tola→Bayo 1 (Tola's older one)
--    5    Nkem     Bayo    now       Nkem→Bayo 1 (unrevealed)
--    6    Ada      Bayo    now       Ada→Bayo 2  (unrevealed, Ada's newest)
--    7    Kemi     Bayo    20d ago   Kemi→Bayo 3 (hidden, Kemi's newest revealed)
--    8    Ada      Dayo    20d ago   Ada→Dayo 3, Dayo→Ada 5
--    9    Ada      Dayo    20d ago   Ada→Dayo 4, Dayo→Ada 3 (Dayo's latest)
--   10    Ada      Dayo    20d ago   Ada→Dayo 5
--   11    Ada      Funmi   20d ago   Funmi→Ada 4
--   12    Ada      Funmi   now       Funmi→Ada 1 (unrevealed)
--   13    Ada      Bayo    not settled

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000bd001', 'bdbdbdbd-0000-0000-0000-0000000bd001', 'ada.reads@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000bd002', 'bdbdbdbd-0000-0000-0000-0000000bd002', 'kemi.reads@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000bd003', 'bdbdbdbd-0000-0000-0000-0000000bd003', 'tola.reads@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000bd004', 'bdbdbdbd-0000-0000-0000-0000000bd004', 'nkem.reads@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000bd011', 'bdbdbdbd-0000-0000-0000-0000000bd011', 'bayo.reads@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000bd012', 'bdbdbdbd-0000-0000-0000-0000000bd012', 'dayo.reads@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000bd013', 'bdbdbdbd-0000-0000-0000-0000000bd013', 'funmi.reads@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000bd021', 'bdbdbdbd-0000-0000-0000-0000000bd021', 'efe.reads@example.com', 'admin');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000bd001', 'Ada Reads Kitchen', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000bd002', 'Kemi Reads Shop', 'Kemi A', 'Oyo', 'Ibadan'),
  ('00000000-0000-0000-0000-0000000bd003', 'Tola Reads Bakery', 'Tola B', 'Lagos', 'Yaba'),
  ('00000000-0000-0000-0000-0000000bd004', 'Nkem Reads Salon', 'Nkem C', 'Enugu', 'Enugu');

insert into public.influencer_profiles (user_id, display_name, state, city) values
  ('00000000-0000-0000-0000-0000000bd011', 'Bayo Reads', 'Oyo', 'Ibadan'),
  ('00000000-0000-0000-0000-0000000bd012', 'Dayo Creates', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000bd013', 'Funmi Makes', 'Lagos', 'Yaba');

create temporary table hires (n integer, business uuid, creator uuid, settled timestamptz) on commit drop;
insert into hires values
  (1,  '00000000-0000-0000-0000-0000000bd001', '00000000-0000-0000-0000-0000000bd011', now() - interval '20 days'),
  (2,  '00000000-0000-0000-0000-0000000bd002', '00000000-0000-0000-0000-0000000bd011', now() - interval '20 days'),
  (3,  '00000000-0000-0000-0000-0000000bd003', '00000000-0000-0000-0000-0000000bd011', now() - interval '20 days'),
  (4,  '00000000-0000-0000-0000-0000000bd003', '00000000-0000-0000-0000-0000000bd011', now() - interval '30 days'),
  (5,  '00000000-0000-0000-0000-0000000bd004', '00000000-0000-0000-0000-0000000bd011', now()),
  (6,  '00000000-0000-0000-0000-0000000bd001', '00000000-0000-0000-0000-0000000bd011', now()),
  (7,  '00000000-0000-0000-0000-0000000bd002', '00000000-0000-0000-0000-0000000bd011', now() - interval '20 days'),
  (8,  '00000000-0000-0000-0000-0000000bd001', '00000000-0000-0000-0000-0000000bd012', now() - interval '20 days'),
  (9,  '00000000-0000-0000-0000-0000000bd001', '00000000-0000-0000-0000-0000000bd012', now() - interval '20 days'),
  (10, '00000000-0000-0000-0000-0000000bd001', '00000000-0000-0000-0000-0000000bd012', now() - interval '20 days'),
  (11, '00000000-0000-0000-0000-0000000bd001', '00000000-0000-0000-0000-0000000bd013', now() - interval '20 days'),
  (12, '00000000-0000-0000-0000-0000000bd001', '00000000-0000-0000-0000-0000000bd013', now()),
  (13, '00000000-0000-0000-0000-0000000bd001', '00000000-0000-0000-0000-0000000bd011', null);

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at)
select ('bd000000-0000-0000-0000-00000000c0' || lpad(h.n::text, 2, '0'))::uuid, h.business, 'open',
       'Rating reads ' || h.n, 'A brief that is long enough for the checks.', 5000000, 5,
       public.lagos_today() + 10, public.lagos_today() + 20, now(), now()
  from hires h;

insert into public.applications (id, campaign_id, creator_id, status)
select ('bd000000-0000-0000-0000-00000000a0' || lpad(h.n::text, 2, '0'))::uuid,
       ('bd000000-0000-0000-0000-00000000c0' || lpad(h.n::text, 2, '0'))::uuid, h.creator, 'approved'
  from hires h;

insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by,
                                status, started_at, settled_at, settle_outcome, released_kobo, refunded_kobo)
select ('bd000000-0000-0000-0000-00000000e0' || lpad(h.n::text, 2, '0'))::uuid,
       ('bd000000-0000-0000-0000-00000000a0' || lpad(h.n::text, 2, '0'))::uuid,
       ('bd000000-0000-0000-0000-00000000c0' || lpad(h.n::text, 2, '0'))::uuid,
       h.business, h.creator, 5000000, now() + interval '48 hours',
       (case when h.settled is null then 'in_progress' else 'accepted' end)::public.engagement_status,
       coalesce(h.settled, now()) - interval '5 days', h.settled,
       case when h.settled is not null then 'release' end,
       case when h.settled is not null then 5000000 end,
       case when h.settled is not null then 0 end
  from hires h;

update public.ratings_launch set launched_at = now() - interval '60 days';

insert into public.hire_ratings (engagement_id, rater_id, rated_id, rater_role, stars, comment, created_at, reply, replied_at)
select ('bd000000-0000-0000-0000-00000000e0' || lpad(r.n::text, 2, '0'))::uuid,
       ('00000000-0000-0000-0000-0000000bd0' || r.rater)::uuid, ('00000000-0000-0000-0000-0000000bd0' || r.rated)::uuid,
       r.role::public.user_role, r.stars, r.comment, now() - r.age, r.reply, now() - r.replied
  from (values
    (1,  '01', '11', 'business',   5, 'Ada on time',       interval '19 days',        'Thanks Ada',  interval '1 day'),
    (1,  '11', '01', 'influencer', 4, 'Bayo on Ada',       interval '19 days',        null,          null),
    (2,  '02', '11', 'business',   4, 'Kemi good',         interval '18 days',        'Thanks Kemi', interval '8 days'),
    (3,  '03', '11', 'business',   4, 'Tola fine',         interval '17 days',        null,          null),
    (4,  '03', '11', 'business',   1, 'Tola old job',      interval '29 days',        null,          null),
    (5,  '04', '11', 'business',   1, 'Secret unrevealed', interval '0 days',         null,          null),
    (6,  '01', '11', 'business',   2, 'Ada unrevealed',    interval '0 days',         null,          null),
    (7,  '02', '11', 'business',   3, 'Hidden words',      interval '10 days',        null,          null),
    (8,  '01', '12', 'business',   3, null,                interval '19 days',        null,          null),
    (8,  '12', '01', 'influencer', 5, 'Dayo first',        interval '19 days 6 hours', null,         null),
    (9,  '01', '12', 'business',   4, null,                interval '18 days',        null,          null),
    (9,  '12', '01', 'influencer', 3, 'Dayo latest',       interval '15 days',        null,          null),
    (10, '01', '12', 'business',   5, null,                interval '17 days',        null,          null),
    (11, '13', '01', 'influencer', 4, 'Funmi fair',        interval '16 days',        null,          null),
    (12, '13', '01', 'influencer', 1, 'Funmi unrevealed',  interval '0 days',         null,          null)
  ) as r (n, rater, rated, role, stars, comment, age, reply, replied);

update public.hire_ratings
   set hidden_at = now(), hidden_by = '00000000-0000-0000-0000-0000000bd021', hidden_reason = 'Abusive words'
 where engagement_id = 'bd000000-0000-0000-0000-00000000e007';

-- The rows' ids and reply times, for the checks below run as signed-in people.
create temporary table rating_rows on commit drop as
  select id, engagement_id, rater_id, replied_at from public.hire_ratings;
grant select on rating_rows to authenticated;

select ok(not public.hire_rating_revealed('bd000000-0000-0000-0000-00000000e005'), 'hire 5 is not revealed');
select ok(not public.hire_rating_revealed('bd000000-0000-0000-0000-00000000e012'), 'hire 12 is not revealed');
select ok(public.hire_rating_revealed('bd000000-0000-0000-0000-00000000e003'), 'hire 3 is revealed by time');

-- When rating closes ------------------------------------------------------------
select is(public.hire_rating_closes_at('bd000000-0000-0000-0000-00000000e005'),
  (select settled_at + interval '14 days' from public.engagements where id = 'bd000000-0000-0000-0000-00000000e005'),
  'rating closes 14 days after settlement');
select is(public.hire_rating_closes_at('bd000000-0000-0000-0000-00000000e013'), null,
  'a hire that hasn''t settled has no closing time');

set local role authenticated;
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd004"}'; -- Nkem
select is(public.hire_rating_state('bd000000-0000-0000-0000-00000000e005') ->> 'closes_at',
  (select to_jsonb(settled_at + interval '14 days') #>> '{}' from public.engagements where id = 'bd000000-0000-0000-0000-00000000e005'),
  'a party who can still rate is told when rating closes');
select throws_ok($$ select public.hire_rating_closes_at('bd000000-0000-0000-0000-00000000e005') $$,
  '42501', null, 'the closing time is internal');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd011"}'; -- Bayo
select is(public.hire_rating_state('bd000000-0000-0000-0000-00000000e001') -> 'closes_at', 'null'::jsonb,
  'a revealed hire has no closing time');
select is(public.hire_rating_state('bd000000-0000-0000-0000-00000000e013') -> 'closes_at', 'null'::jsonb,
  'a hire that can''t be rated has no closing time');
select is(public.hire_rating_state('bd000000-0000-0000-0000-00000000e006') -> 'closes_at',
  (select to_jsonb(settled_at + interval '14 days') from public.engagements where id = 'bd000000-0000-0000-0000-00000000e006'),
  'Bayo, who hasn''t rated hire 6, is told when it closes');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd021"}'; -- Efe
select is(public.hire_rating_state('bd000000-0000-0000-0000-00000000e005') -> 'closes_at',
  (select to_jsonb(settled_at + interval '14 days') from public.engagements where id = 'bd000000-0000-0000-0000-00000000e005'),
  'an admin sees when an open hire closes');
select is(public.hire_rating_state('bd000000-0000-0000-0000-00000000e001') -> 'closes_at', 'null'::jsonb,
  'and no closing time once it is revealed');
reset role;

-- The internal summary ------------------------------------------------------------
select is(public.rating_summary('00000000-0000-0000-0000-0000000bd011'), '{"raters": 3, "average": 4.3}'::jsonb,
  'Bayo: three raters, each business''s latest revealed, visible rating, to one decimal');
select is(public.rating_summary('00000000-0000-0000-0000-0000000bd012'), '{"raters": 1, "average": null}'::jsonb,
  'Dayo: one business on three hires is one rater, and no average under 3');
select is(public.rating_summary('00000000-0000-0000-0000-0000000bd001'), '{"raters": 3, "average": 3.7}'::jsonb,
  'Ada: three creators, Dayo counted once by his latest');
select is(public.rating_summary('00000000-0000-0000-0000-0000000bd002'), '{"raters": 0, "average": null}'::jsonb,
  'Kemi has no ratings');
select is((select array_agg(v.stars order by v.rater_id) from public.rating_voices v
            where v.rated_id = '00000000-0000-0000-0000-0000000bd011'),
  array[5, 4, 4]::smallint[], 'Bayo''s voices: Ada 5 (not her unrevealed 2), Kemi 4 (not her hidden 3), Tola 4 (not her older 1)');

-- Creator summaries -----------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd002"}'; -- Kemi
select results_eq(
  $$ select user_id, raters, average from public.creator_rating_summaries(array[
       '00000000-0000-0000-0000-0000000bd011', '00000000-0000-0000-0000-0000000bd012',
       '00000000-0000-0000-0000-0000000bd013']::uuid[]) order by user_id $$,
  $$ values ('00000000-0000-0000-0000-0000000bd011'::uuid, 3, 4.3::numeric),
            ('00000000-0000-0000-0000-0000000bd012'::uuid, 1, null::numeric),
            ('00000000-0000-0000-0000-0000000bd013'::uuid, 0, null::numeric) $$,
  'a business sees each creator''s raters, and an average only from 3');
select is((select count(*)::integer from public.creator_rating_summaries(array['00000000-0000-0000-0000-0000000bd001']::uuid[])),
  0, 'a business''s ratings can''t be read as a creator''s');

-- Creator lists -------------------------------------------------------------------
select results_eq(
  $$ select stars::integer, comment, rater_name, reply from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd011') $$,
  $$ values (4, 'Tola fine', 'Tola Reads Bakery', null::text),
            (4, 'Kemi good', 'Kemi Reads Shop', 'Thanks Kemi'),
            (5, 'Ada on time', 'Ada Reads Kitchen', 'Thanks Ada') $$,
  'a business sees one rating per business, newest first, with the business name and the reply');
select is((select rated_month from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd011') limit 1),
  date_trunc('month', timezone('Africa/Lagos', now() - interval '17 days'))::date,
  'each rating carries its month');
select is((select rating_id from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd011') limit 1),
  (select id from rating_rows where engagement_id = 'bd000000-0000-0000-0000-00000000e003'),
  'each rating carries its id');
select is((select count(*)::integer from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd012')),
  0, 'Kemi sees no ratings for Dayo, who has one rater');
select is((select count(*)::integer from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd001')),
  0, 'a business''s ratings can''t be listed as a creator''s');
select is((select count(*)::integer from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd011')
            where comment in ('Secret unrevealed', 'Ada unrevealed', 'Hidden words', 'Tola old job')),
  0, 'no unrevealed, hidden or older rating is listed');

set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd021"}'; -- Efe
select is((select count(*)::integer from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd011')),
  3, 'an admin sees the same list');
select is((select raters from public.creator_rating_summaries(array['00000000-0000-0000-0000-0000000bd011']::uuid[])),
  3, 'and the same summary');

set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd012"}'; -- Dayo
select throws_ok($$ select * from public.creator_rating_summaries(array['00000000-0000-0000-0000-0000000bd011']::uuid[]) $$,
  '42501', null, 'a creator can''t read creator summaries');
select throws_ok($$ select * from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd011') $$,
  '42501', null, 'a creator can''t read another creator''s ratings');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd011"}'; -- Bayo
select throws_ok($$ select * from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd011') $$,
  '42501', null, 'a creator reads their own ratings through own_received_ratings, not the list');
reset role;

-- Business lists --------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd011"}'; -- Bayo
select results_eq(
  $$ select stars::integer, comment, rater_name from public.list_business_ratings('00000000-0000-0000-0000-0000000bd001') $$,
  $$ values (3, 'Dayo latest', 'Dayo Creates'), (4, 'Funmi fair', 'Funmi Makes'), (4, 'Bayo on Ada', 'Bayo Reads') $$,
  'a creator sees one rating per creator for a business, newest first, with the creator''s display name');
select is((select count(*)::integer from public.list_business_ratings('00000000-0000-0000-0000-0000000bd002')),
  0, 'a business with no ratings lists none');
select is((select count(*)::integer from public.list_business_ratings('00000000-0000-0000-0000-0000000bd012')),
  0, 'a creator''s ratings can''t be listed as a business''s');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd013"}'; -- Funmi
select is((select count(*)::integer from public.list_business_ratings('00000000-0000-0000-0000-0000000bd001')
            where comment in ('Funmi unrevealed', 'Dayo first')),
  0, 'not even the author sees an unrevealed or older rating in the list');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd001"}'; -- Ada
select is((select count(*)::integer from public.list_business_ratings('00000000-0000-0000-0000-0000000bd001')),
  3, 'the business sees its own list');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd021"}'; -- Efe
select is((select count(*)::integer from public.list_business_ratings('00000000-0000-0000-0000-0000000bd001')),
  3, 'an admin sees it');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd002"}'; -- Kemi
select throws_ok($$ select * from public.list_business_ratings('00000000-0000-0000-0000-0000000bd001') $$,
  '42501', null, 'another business can''t read a business''s ratings');
reset role;

-- What the rated person sees ------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd011"}'; -- Bayo
select results_eq(
  $$ select engagement_id, stars::integer, comment, rater_name, reply, reply_editable, hidden
       from public.own_received_ratings() $$,
  $$ values ('bd000000-0000-0000-0000-00000000e007'::uuid, null::integer, null::text, 'Kemi Reads Shop', null::text, false, true),
            ('bd000000-0000-0000-0000-00000000e003'::uuid, 4, 'Tola fine', 'Tola Reads Bakery', null, true, false),
            ('bd000000-0000-0000-0000-00000000e002'::uuid, 4, 'Kemi good', 'Kemi Reads Shop', 'Thanks Kemi', false, false),
            ('bd000000-0000-0000-0000-00000000e001'::uuid, 5, 'Ada on time', 'Ada Reads Kitchen', 'Thanks Ada', true, false),
            ('bd000000-0000-0000-0000-00000000e004'::uuid, 1, 'Tola old job', 'Tola Reads Bakery', null, true, false) $$,
  'Bayo sees every revealed rating he received, newest first; the hidden one without its stars or comment; replies editable for 7 days');
select is((select replied_at from public.own_received_ratings() where engagement_id = 'bd000000-0000-0000-0000-00000000e001'),
  (select replied_at from rating_rows where engagement_id = 'bd000000-0000-0000-0000-00000000e001'
      and rater_id = '00000000-0000-0000-0000-0000000bd001'),
  'with when he replied');
select is((select rated_month from public.own_received_ratings() where engagement_id = 'bd000000-0000-0000-0000-00000000e004'),
  date_trunc('month', timezone('Africa/Lagos', now() - interval '29 days'))::date, 'and the month');
select is((select count(*)::integer from public.own_received_ratings()
            where engagement_id in ('bd000000-0000-0000-0000-00000000e005', 'bd000000-0000-0000-0000-00000000e006')),
  0, 'Bayo never sees the ratings not yet revealed');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd012"}'; -- Dayo
select is((select count(*)::integer from public.own_received_ratings()), 3,
  'Dayo sees all three of Ada''s ratings, though they count as one voice');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd001"}'; -- Ada
select is((select array_agg(rater_name order by rater_name) from public.own_received_ratings()),
  array['Bayo Reads', 'Dayo Creates', 'Dayo Creates', 'Funmi Makes'],
  'Ada sees the creators'' revealed ratings by display name, not Funmi''s unrevealed one');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd002"}'; -- Kemi
select is((select count(*)::integer from public.own_received_ratings()), 0, 'Kemi received none');
reset role;

-- Unrevealed ratings appear nowhere ---------------------------------------------
-- Every list and summary, as each person, for the three unrevealed comments.
set local role authenticated;
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd012"}'; -- Dayo
select is((select count(*)::integer from public.list_business_ratings('00000000-0000-0000-0000-0000000bd001')
            where comment = 'Funmi unrevealed'), 0, 'another creator doesn''t see Funmi''s unrevealed rating');
select is((select count(*)::integer from public.own_received_ratings() where comment like '%unrevealed%'), 0,
  'nor in his own ratings');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd004"}'; -- Nkem
select is((select count(*)::integer from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd011')
            where rater_name = 'Nkem Reads Salon'), 0, 'not even its author sees it in the creator''s list');
reset role;

set local role anon;
select throws_ok($$ select * from public.creator_rating_summaries(array['00000000-0000-0000-0000-0000000bd011']::uuid[]) $$,
  '42501', null, 'signed out, no creator summaries');
select throws_ok($$ select * from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd011') $$,
  '42501', null, 'signed out, no creator ratings');
select throws_ok($$ select * from public.list_business_ratings('00000000-0000-0000-0000-0000000bd001') $$,
  '42501', null, 'signed out, no business ratings');
select throws_ok($$ select * from public.own_received_ratings() $$,
  '42501', null, 'signed out, no own ratings');
select throws_ok($$ select public.rating_summary('00000000-0000-0000-0000-0000000bd011') $$,
  '42501', null, 'signed out, no summary');
select throws_ok($$ select * from public.rating_voices $$,
  '42501', null, 'signed out, no voices');
reset role;

-- The internal reads stay internal ---------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd002"}'; -- Kemi
select throws_ok($$ select public.rating_summary('00000000-0000-0000-0000-0000000bd011') $$,
  '42501', null, 'the summary is internal');
select throws_ok($$ select * from public.rating_voices $$,
  '42501', null, 'the voices view is internal');
reset role;

-- Campaign cards -------------------------------------------------------------------
-- Called as the owner with each person's session, as the campaign functions do.
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd011"}'; -- Bayo
select is((select public.campaign_card(k, '00000000-0000-0000-0000-0000000bd011') -> 'business_rating'
             from public.campaigns k where k.id = 'bd000000-0000-0000-0000-00000000c001'),
  '{"raters": 3, "average": 3.7}'::jsonb, 'a creator sees the business''s summary on its campaign card');
select is((select public.campaign_card(k, '00000000-0000-0000-0000-0000000bd011') -> 'business_rating'
             from public.campaigns k where k.id = 'bd000000-0000-0000-0000-00000000c002'),
  '{"raters": 0, "average": null}'::jsonb, 'and a business with no ratings yet says so');
select is((select public.campaign_card(k, '00000000-0000-0000-0000-0000000bd011') ->> 'title'
             from public.campaigns k where k.id = 'bd000000-0000-0000-0000-00000000c001'),
  'Rating reads 1', 'the card still carries everything else');
select is((select public.campaign_card(k, '00000000-0000-0000-0000-0000000bd011') ->> 'views_fit_only'
             from public.campaigns k where k.id = 'bd000000-0000-0000-0000-00000000c001'),
  'false', 'including the audience-check requirement');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd001"}'; -- Ada
select is((select public.campaign_card(k, '00000000-0000-0000-0000-0000000bd001') -> 'business_rating'
             from public.campaigns k where k.id = 'bd000000-0000-0000-0000-00000000c001'),
  '{"raters": 3, "average": 3.7}'::jsonb, 'the owner sees it');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd021"}'; -- Efe
select is((select public.campaign_card(k, '00000000-0000-0000-0000-0000000bd021') -> 'business_rating'
             from public.campaigns k where k.id = 'bd000000-0000-0000-0000-00000000c001'),
  '{"raters": 3, "average": 3.7}'::jsonb, 'an admin sees it');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd002"}'; -- Kemi
select is((select public.campaign_card(k, '00000000-0000-0000-0000-0000000bd002') -> 'business_rating'
             from public.campaigns k where k.id = 'bd000000-0000-0000-0000-00000000c001'),
  'null'::jsonb, 'another business doesn''t');
set local request.jwt.claims = '{}'; -- signed out
select is((select public.campaign_card(k, null) -> 'business_rating'
             from public.campaigns k where k.id = 'bd000000-0000-0000-0000-00000000c001'),
  'null'::jsonb, 'signed out, the card has no rating');

-- And through the functions a creator calls.
set local role authenticated;
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd012"}'; -- Dayo
select is(public.get_campaign('bd000000-0000-0000-0000-00000000c001') -> 'business_rating',
  '{"raters": 3, "average": 3.7}'::jsonb, 'the campaign page carries the business''s summary');
select is((select l.campaign -> 'business_rating' from public.list_open_campaigns(page_size => 50) l
            where l.campaign ->> 'id' = 'bd000000-0000-0000-0000-00000000c001'),
  '{"raters": 3, "average": 3.7}'::jsonb, 'and so does the board');
reset role;

-- Hiding and revealing move the numbers --------------------------------------------
-- Hide Ada's 5 on Bayo: Bayo drops to 2 raters, so businesses see nothing.
update public.hire_ratings
   set hidden_at = now(), hidden_by = '00000000-0000-0000-0000-0000000bd021', hidden_reason = 'Untrue'
 where engagement_id = 'bd000000-0000-0000-0000-00000000e001' and rater_id = '00000000-0000-0000-0000-0000000bd001';

set local role authenticated;
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd002"}'; -- Kemi
select is((select array[raters::text, coalesce(average::text, 'none')]
             from public.creator_rating_summaries(array['00000000-0000-0000-0000-0000000bd011']::uuid[])),
  array['2', 'none'], 'a hidden rating stops counting, and 2 raters show no average');
select is((select count(*)::integer from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd011')),
  0, 'and no list');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd011"}'; -- Bayo
select is((select array[hidden::text, coalesce(comment, 'none'), reply_editable::text] from public.own_received_ratings()
            where engagement_id = 'bd000000-0000-0000-0000-00000000e001'),
  array['true', 'none', 'false'], 'Bayo sees it as hidden, with no comment and no reply to edit');
reset role;

-- Ada's newer hire 6 is revealed when Bayo rates it: her voice is now that 2.
insert into public.hire_ratings (engagement_id, rater_id, rated_id, rater_role, stars)
values ('bd000000-0000-0000-0000-00000000e006', '00000000-0000-0000-0000-0000000bd011',
        '00000000-0000-0000-0000-0000000bd001', 'influencer', 5);
update public.hire_ratings set hidden_at = null, hidden_by = null, hidden_reason = null
 where engagement_id = 'bd000000-0000-0000-0000-00000000e001' and rater_id = '00000000-0000-0000-0000-0000000bd001';

select is(public.rating_summary('00000000-0000-0000-0000-0000000bd011'), '{"raters": 3, "average": 3.3}'::jsonb,
  'once revealed, Ada''s newest rating is her voice: (2 + 4 + 4) / 3');
set local role authenticated;
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd003"}'; -- Tola
select is((select comment from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd011')
            where rater_name = 'Ada Reads Kitchen'), 'Ada unrevealed', 'and the list shows that one, not her older one');
select is((select count(*)::integer from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd011')
            where rater_name = 'Ada Reads Kitchen'), 1, 'once');
select is((select l.rating_id from public.list_creator_ratings('00000000-0000-0000-0000-0000000bd011') l limit 1),
  (select id from rating_rows where engagement_id = 'bd000000-0000-0000-0000-00000000e006'
      and rater_id = '00000000-0000-0000-0000-0000000bd001'),
  'newest first');
set local request.jwt.claims = '{"sub": "bdbdbdbd-0000-0000-0000-0000000bd011"}'; -- Bayo
select is((select count(*)::integer from public.own_received_ratings()), 6, 'Bayo now sees six received ratings');
select is((select count(*)::integer from public.own_received_ratings() where comment = 'Secret unrevealed'), 0,
  'but still not Nkem''s unrevealed one');
reset role;

-- The rateable rule is unchanged by the closing-time helper.
select is(public.hire_rateable('bd000000-0000-0000-0000-00000000e005', '00000000-0000-0000-0000-0000000bd011'), null,
  'Bayo may still rate hire 5');
select is(public.hire_rateable('bd000000-0000-0000-0000-00000000e006', '00000000-0000-0000-0000-0000000bd011'), 'rating_closed',
  'hire 6 closed when both rated');

select * from finish();
rollback;
