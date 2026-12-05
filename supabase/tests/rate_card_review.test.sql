-- Proves the fixes from the final review of the rate card (migration
-- 20261207102400): a brand cannot flood a creator by sending and withdrawing,
-- and the notices about a rate-card hire say it is a rate-card hire.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

-- Setup, as the database owner ------------------------------------------------
-- Brands Ada and Bola. Creators Bayo and Chidi, and Z01 to Z11 for the brand cap.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000a8001', 'f8000000-0000-0000-0000-000000000001', 'ada.review@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000a8002', 'f8000000-0000-0000-0000-000000000002', 'bola.review@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000b8001', 'f8000000-0000-0000-0000-000000000011', 'bayo.review@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b8002', 'f8000000-0000-0000-0000-000000000012', 'chidi.review@example.com', 'influencer');
insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000c80' || lpad(n::text, 2, '0'))::uuid,
       ('f8000000-0000-0000-0000-0000000000' || lpad((20 + n)::text, 2, '0'))::uuid,
       'z' || n || '.review@example.com', 'influencer'
  from generate_series(1, 11) n;

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000a8001', 'Ada Review', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000a8002', 'Bola Review', 'Bola A', 'Oyo', 'Ibadan');

insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published) values
  ('00000000-0000-0000-0000-0000000b8001', 'Bayo Review', 'Oyo', 'Ibadan', 'bayo-review', '{food-and-drinks}', true),
  ('00000000-0000-0000-0000-0000000b8002', 'Chidi Review', 'Lagos', 'Yaba', 'chidi-review', '{fashion}', true);
insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published)
select u.id, 'Zed ' || split_part(u.email, '.', 1), 'Kano', 'Kano', 'zed-review-' || split_part(u.email, '.', 1), '{fashion}', true
  from public.users u where u.email like 'z%.review@example.com';

insert into public.influencer_platforms (user_id, platform, handle, follower_range)
select user_id, 'instagram', 'review' || right(user_id::text, 4), '1k_5k'
  from public.influencer_profiles where slug like '%-review%';

insert into public.rate_card_lines (user_id, platform, kind, price_kobo, turnaround_days, position)
select user_id, 'instagram', 'reel', 4000000, 7, 1
  from public.influencer_profiles where slug like '%-review%';

create temp table bayo_line as
  select id from public.rate_card_lines where user_id = '00000000-0000-0000-0000-0000000b8001';
create temp table chidi_line as
  select id from public.rate_card_lines where user_id = '00000000-0000-0000-0000-0000000b8002';
grant select on bayo_line, chidi_line to authenticated;

create temp table z_lines as
  select l.id, row_number() over (order by l.user_id) as n
    from public.rate_card_lines l
    join public.influencer_profiles p on p.user_id = l.user_id
   where p.slug like 'zed-review-%';
grant select on z_lines to authenticated;

-- Ada sends Bayo a request and takes it back, three times ----------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f8000000-0000-0000-0000-000000000001"}';

do $$
declare
  line uuid := (select id from bayo_line);
  req uuid;
begin
  for i in 1..3 loop
    req := public.send_rate_request(line, 1, 'One reel about our new range, please.');
    perform public.withdraw_rate_request(req);
  end loop;
end $$;
select is(jsonb_array_length(public.my_rate_requests()), 3,
  'Ada sent Bayo three requests and withdrew each');

select throws_ok($$ select public.send_rate_request((select id from bayo_line), 1,
  'One reel about our new range, please.') $$,
  'P0001', 'request_limit_reached',
  'a fourth within a day is refused, though none is open');
reset role;
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000b8001' and kind = 'rate_request_received'), 3,
  'so Bayo had three emails from Ada, not an endless stream');
set local role authenticated;
set local request.jwt.claims = '{"sub": "f8000000-0000-0000-0000-000000000001"}';

select lives_ok($$ select public.send_rate_request(
  (select id from chidi_line), 1,
  'One reel about our new range, please.') $$,
  'Ada can still ask a different creator');

-- Requests older than a day stop counting ---------------------------------------
reset role;
update public.rate_card_requests set created_at = now() - interval '25 hours'
 where business_id = '00000000-0000-0000-0000-0000000a8001'
   and creator_id = '00000000-0000-0000-0000-0000000b8001';
set local role authenticated;
set local request.jwt.claims = '{"sub": "f8000000-0000-0000-0000-000000000001"}';
select lives_ok($$ select public.send_rate_request((select id from bayo_line), 1,
  'One reel about our new range, please.') $$,
  'a day later Ada can ask Bayo again');

-- One brand, many creators ---------------------------------------------------------
set local request.jwt.claims = '{"sub": "f8000000-0000-0000-0000-000000000002"}';
do $$
declare
  req uuid;
  line uuid;
begin
  for line in select id from z_lines where n <= 10 order by n loop
    req := public.send_rate_request(line, 1, 'One reel about our new range, please.');
    perform public.withdraw_rate_request(req);
  end loop;
end $$;
select is(jsonb_array_length(public.my_rate_requests()), 10,
  'Bola asked ten creators in a day, taking each back');
select throws_ok($$ select public.send_rate_request((select id from z_lines where n = 11), 1,
  'One reel about our new range, please.') $$,
  'P0001', 'request_limit_reached',
  'an eleventh creator in a day is refused');

-- A lapsed rate-card hire says so ------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "f8000000-0000-0000-0000-000000000012"}';
select public.accept_rate_request(
  (select id from public.rate_card_requests
    where creator_id = '00000000-0000-0000-0000-0000000b8002' and status = 'pending'));

reset role;
update public.engagements set pay_by = now() - interval '1 hour'
 where creator_id = '00000000-0000-0000-0000-0000000b8002';
select is(public.expire_unpaid_engagements((select campaign_id from public.engagements
  where creator_id = '00000000-0000-0000-0000-0000000b8002')), 1, 'the unpaid order lapses');

select is((select count(*)::int from public.notifications
            where kind = 'hire_lapsed' and data ->> 'rate_card' = 'true'
              and user_id in ('00000000-0000-0000-0000-0000000a8001', '00000000-0000-0000-0000-0000000b8002')), 2,
  'both people''s lapse notices carry that it was a rate-card order');

-- Bayo's order, paid for and then withdrawn from
set local role authenticated;
set local request.jwt.claims = '{"sub": "f8000000-0000-0000-0000-000000000011"}';
select public.accept_rate_request(
  (select id from public.rate_card_requests
    where creator_id = '00000000-0000-0000-0000-0000000b8001' and status = 'pending'));
reset role;
update public.engagements set status = 'funded', funded_at = now(), cancelled_at = null, cancel_reason = null,
       business_fee_kobo = 200000, creator_fee_bps = 500, creator_min_fee_kobo = 50000,
       fee_config_id = (select id from public.fee_config order by created_at desc limit 1)
 where creator_id = '00000000-0000-0000-0000-0000000b8001';
select is((select count(*)::int from public.notifications
            where kind = 'hire_funded' and data ->> 'rate_card' = 'true'
              and user_id = '00000000-0000-0000-0000-0000000b8001'), 1,
  'and so does the payment notice');

update public.engagements set status = 'cancelled', cancelled_at = now(), cancel_reason = 'cancelled_by_creator'
 where creator_id = '00000000-0000-0000-0000-0000000b8001';
select is((select count(*)::int from public.notifications
            where kind = 'funded_hire_cancelled' and data ->> 'rate_card' = 'true'
              and user_id = '00000000-0000-0000-0000-0000000a8001'), 1,
  'and a creator''s withdrawal from a paid order');

select is((select count(*)::int from public.notifications
            where data ? 'campaign_id' and not (data ? 'rate_card')
              and kind in ('hire_lapsed', 'hire_funded', 'funded_hire_cancelled')), 0,
  'every hire notice states whether it is a rate-card order');

select * from finish();
rollback;
