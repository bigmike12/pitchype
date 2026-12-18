-- Proves the rules from the pay_all_hires migration: one card payment funds
-- several hires through the existing record_card_payment(); every kobo Paystack
-- collected is in the ledger hire by hire; Paystack's fee is shared across the
-- hires and adds up; extra collected goes to the wallet; a short payment funds
-- nothing and stores nothing; a hire that can no longer be funded is stranded
-- while the rest are funded; the same confirmation twice changes nothing; and
-- only the paying business can start or read a batch. Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(37);

-- Ada and Bola are businesses; five creators are hired.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000b5001', 'b5b5b5b5-0000-0000-0000-0000000b5001', 'ada.batch@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000b5002', 'b5b5b5b5-0000-0000-0000-0000000b5002', 'bola.batch@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000b5011', 'b5b5b5b5-0000-0000-0000-0000000b5011', 'c1.batch@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b5012', 'b5b5b5b5-0000-0000-0000-0000000b5012', 'c2.batch@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b5013', 'b5b5b5b5-0000-0000-0000-0000000b5013', 'c3.batch@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b5014', 'b5b5b5b5-0000-0000-0000-0000000b5014', 'c4.batch@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b5015', 'b5b5b5b5-0000-0000-0000-0000000b5015', 'c5.batch@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b5099', 'b5b5b5b5-0000-0000-0000-0000000b5099', 'efe.batch@example.com', 'admin');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000b5001', 'Ada Batch Kitchen', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000b5002', 'Bola Batch Shop', 'Bola A', 'Oyo', 'Ibadan');

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at) values
  ('b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5001', 'open', 'Batch test A',
   'A brief that is long enough for the checks.', 5000000, 6, public.lagos_today() + 10, public.lagos_today() + 20, now(), now()),
  ('b5000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000b5002', 'open', 'Batch test B',
   'A brief that is long enough for the checks.', 5000000, 6, public.lagos_today() + 10, public.lagos_today() + 20, now(), now());

-- ₦50,000 each (₦52,500 with the 5% fee), 48 hours to pay.
-- Ada: e1 e2 e3 (batch one), e4 e5 (batch two). Bola: f1 f2 (underpaid, then stranded), f3.
insert into public.applications (id, campaign_id, creator_id, status)
select ('b5000000-0000-0000-0000-0000000000' || x.app)::uuid, x.campaign::uuid, x.creator::uuid, 'approved'
  from (values
    ('a1', 'b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5011'),
    ('a2', 'b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5012'),
    ('a3', 'b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5013'),
    ('a4', 'b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5014'),
    ('a5', 'b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5015'),
    ('b1', 'b5000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000b5011'),
    ('b2', 'b5000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000b5012'),
    ('b3', 'b5000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000b5013')
  ) as x(app, campaign, creator);

insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by)
select ('b5000000-0000-0000-0000-0000000000' || x.tag)::uuid,
       ('b5000000-0000-0000-0000-0000000000' || x.app)::uuid,
       x.campaign::uuid, x.business::uuid, x.creator::uuid, 5000000, now() + interval '48 hours'
  from (values
    ('e1', 'a1', 'b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5001', '00000000-0000-0000-0000-0000000b5011'),
    ('e2', 'a2', 'b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5001', '00000000-0000-0000-0000-0000000b5012'),
    ('e3', 'a3', 'b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5001', '00000000-0000-0000-0000-0000000b5013'),
    ('e4', 'a4', 'b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5001', '00000000-0000-0000-0000-0000000b5014'),
    ('e5', 'a5', 'b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5001', '00000000-0000-0000-0000-0000000b5015'),
    ('f1', 'b1', 'b5000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000b5002', '00000000-0000-0000-0000-0000000b5011'),
    ('f2', 'b2', 'b5000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000b5002', '00000000-0000-0000-0000-0000000b5012'),
    ('f3', 'b3', 'b5000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000b5002', '00000000-0000-0000-0000-0000000b5013')
  ) as x(tag, app, campaign, business, creator);

-- Starting a batch, as Ada --------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "b5b5b5b5-0000-0000-0000-0000000b5001"}';

select throws_ok($$ select public.start_batch_payment(array['b5000000-0000-0000-0000-0000000000e1']::uuid[], true) $$,
  'P0001', 'batch_size', 'a batch needs at least two hires');
select throws_ok($$ select public.start_batch_payment(array['b5000000-0000-0000-0000-0000000000e1', 'b5000000-0000-0000-0000-0000000000e1']::uuid[], true) $$,
  'P0001', 'batch_size', 'the same hire twice is still one');
select throws_ok($$ select public.start_batch_payment(array['b5000000-0000-0000-0000-0000000000e1', 'b5000000-0000-0000-0000-0000000000e2']::uuid[], false) $$,
  '22023', 'fee_notice_required', 'the fee notice must be ticked');
select throws_ok($$ select public.start_batch_payment(array['b5000000-0000-0000-0000-0000000000e1', 'b5000000-0000-0000-0000-0000000000f1']::uuid[], true) $$,
  'P0001', 'no_such_engagement', 'a hire that is not Ada''s is refused');
select throws_ok($$ select public.start_batch_payment(array['b5000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000dead']::uuid[], true) $$,
  'P0001', 'no_such_engagement', 'a hire that does not exist is refused');

select lives_ok($$ select public.start_batch_payment(array['b5000000-0000-0000-0000-0000000000e1', 'b5000000-0000-0000-0000-0000000000e2', 'b5000000-0000-0000-0000-0000000000e3']::uuid[], true) $$,
  'Ada starts a batch of three');
select is((select count(*)::integer from public.payment_batches where business_id = '00000000-0000-0000-0000-0000000b5001'), 1, 'one batch exists');
select is((select card_total_kobo from public.payment_batches where business_id = '00000000-0000-0000-0000-0000000b5001'), 15750000::bigint, 'it asks for 3 x ₦52,500');
select is((select count(*)::integer from public.payments p join public.payment_batches b on b.id = p.batch_id where b.business_id = '00000000-0000-0000-0000-0000000b5001'), 3, 'with one ordinary payment per hire');
select is((select count(*)::integer from public.payments p join public.payment_batches b on b.id = p.batch_id where b.business_id = '00000000-0000-0000-0000-0000000b5001' and p.card_amount_kobo = 5250000 and p.wallet_part_kobo = 0 and p.business_fee_kobo = 250000), 3,
  'each with its own total and its own 5% fee');

-- Bola cannot see Ada's batch.
set local request.jwt.claims = '{"sub": "b5b5b5b5-0000-0000-0000-0000000b5002"}';
select is((select count(*)::integer from public.payment_batches where business_id = '00000000-0000-0000-0000-0000000b5001'), 0, 'Bola sees no batches of Ada''s');
select throws_ok($$ select public.batch_payment_summary((select 'x')) $$, 'P0001', 'no_such_payment', 'and cannot read one by guessing');

-- The server records the confirmed charge -------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "b5b5b5b5-0000-0000-0000-0000000b5001"}';
select throws_ok($$ select public.record_batch_payment('pit_bt_x', 1, 0, 'k', '{}') $$, '42501', null,
  'a signed-in business cannot record a payment itself');
reset role;

create temp table batch_one as
  select reference, card_total_kobo from public.payment_batches where business_id = '00000000-0000-0000-0000-0000000b5001';
grant select on batch_one to service_role;

set local role service_role;
-- ₦1,000.01 fee: shares of 33,333 / 33,333 and the last one takes the rounding (33,335).
select is((select public.record_batch_payment((select reference from batch_one), 15750000, 100001, 'charge.success:one', '{"x":1}')::jsonb ->> 'result'),
  'funded', 'Paystack''s confirmation funds the batch');
reset role;

select is((select count(*)::integer from public.engagements where id in
  ('b5000000-0000-0000-0000-0000000000e1', 'b5000000-0000-0000-0000-0000000000e2', 'b5000000-0000-0000-0000-0000000000e3')
  and status = 'funded' and funded_at is not null), 3, 'all three hires are funded');
select is((select status from public.payment_batches where reference = (select reference from batch_one)), 'succeeded', 'the batch is succeeded');
select is((select paystack_fee_kobo from public.payment_batches where reference = (select reference from batch_one)), 100001::bigint, 'with Paystack''s fee on it');
select is((select string_agg(paystack_fee_kobo::text, ',' order by engagement_id) from public.payments where batch_id = (select id from public.payment_batches where reference = (select reference from batch_one))),
  '33333,33333,33335', 'Paystack''s fee is shared across the hires, the last taking the rounding');
select is((select sum(paystack_fee_kobo) from public.payments where batch_id = (select id from public.payment_batches where reference = (select reference from batch_one))), 100001::numeric, 'and the shares add up to the fee');
select is((select sum(l.amount_kobo) from public.ledger_entries l where l.account = 'paystack'
            and l.engagement_id in ('b5000000-0000-0000-0000-0000000000e1', 'b5000000-0000-0000-0000-0000000000e2', 'b5000000-0000-0000-0000-0000000000e3')),
  15649999::numeric, 'Paystack cash in the ledger is what was collected less the fee');
select is((select -sum(l.amount_kobo) from public.ledger_entries l where l.account = 'escrow'
            and l.engagement_id in ('b5000000-0000-0000-0000-0000000000e1', 'b5000000-0000-0000-0000-0000000000e2', 'b5000000-0000-0000-0000-0000000000e3')),
  15000000::numeric, 'and ₦150,000 is held in escrow, ₦50,000 per hire');

-- The same confirmation again changes nothing -------------------------------------------------------
create temp table ledger_before as select count(*) as n from public.ledger_entries where engagement_id in ('b5000000-0000-0000-0000-0000000000e1', 'b5000000-0000-0000-0000-0000000000e2', 'b5000000-0000-0000-0000-0000000000e3');
set local role service_role;
select is((select public.record_batch_payment((select reference from batch_one), 15750000, 100001, 'charge.success:one', '{}')::jsonb ->> 'result'),
  'duplicate', 'the same event again is a duplicate');
select is((select public.record_batch_payment((select reference from batch_one), 15750000, 100001, 'another-event-key', '{}')::jsonb ->> 'result'),
  'duplicate', 'and so is another event for a batch already recorded');
reset role;
select is((select count(*) from public.ledger_entries where engagement_id in ('b5000000-0000-0000-0000-0000000000e1', 'b5000000-0000-0000-0000-0000000000e2', 'b5000000-0000-0000-0000-0000000000e3')), (select n from ledger_before), 'no ledger line was written by either');

-- Extra collected goes to the wallet; then the wallet blocks a new batch --------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "b5b5b5b5-0000-0000-0000-0000000b5001"}';
select lives_ok($$ select public.start_batch_payment(array['b5000000-0000-0000-0000-0000000000e4', 'b5000000-0000-0000-0000-0000000000e5']::uuid[], true) $$,
  'Ada starts a second batch of two');
reset role;
create temp table batch_two as
  select reference from public.payment_batches where business_id = '00000000-0000-0000-0000-0000000b5001' and reference <> (select reference from batch_one);
grant select on batch_two to service_role;
set local role service_role;
select is((select public.record_batch_payment((select reference from batch_two), 10505000, 200000, 'charge.success:two', '{}')::jsonb ->> 'funded'),
  '2', 'it funds both hires when ₦50 more than asked was collected');
reset role;
select is((select public.wallet_balance('00000000-0000-0000-0000-0000000b5001', 'business_wallet')), 5000::bigint,
  'the extra ₦50 is in Ada''s wallet');

set local role authenticated;
set local request.jwt.claims = '{"sub": "b5b5b5b5-0000-0000-0000-0000000b5001"}';
-- (Ada has no unpaid hires left; use a fresh one to prove the wallet rule.)
reset role;
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000b5016', 'b5b5b5b5-0000-0000-0000-0000000b5016', 'c6.batch@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b5017', 'b5b5b5b5-0000-0000-0000-0000000b5017', 'c7.batch@example.com', 'influencer');
insert into public.applications (id, campaign_id, creator_id, status) values
  ('b5000000-0000-0000-0000-0000000000a6', 'b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5016', 'approved'),
  ('b5000000-0000-0000-0000-0000000000a7', 'b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5017', 'approved');
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by) values
  ('b5000000-0000-0000-0000-0000000000e6', 'b5000000-0000-0000-0000-0000000000a6', 'b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5001', '00000000-0000-0000-0000-0000000b5016', 5000000, now() + interval '48 hours'),
  ('b5000000-0000-0000-0000-0000000000e7', 'b5000000-0000-0000-0000-0000000000a7', 'b5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b5001', '00000000-0000-0000-0000-0000000b5017', 5000000, now() + interval '48 hours');
set local role authenticated;
set local request.jwt.claims = '{"sub": "b5b5b5b5-0000-0000-0000-0000000b5001"}';
select throws_ok($$ select public.start_batch_payment(array['b5000000-0000-0000-0000-0000000000e6', 'b5000000-0000-0000-0000-0000000000e7']::uuid[], true) $$,
  'P0001', 'wallet_has_balance', 'with money in the wallet a batch is refused: pay one by one so the wallet is used first');
reset role;

-- Paying less funds nothing and stores nothing --------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "b5b5b5b5-0000-0000-0000-0000000b5002"}';
select lives_ok($$ select public.start_batch_payment(array['b5000000-0000-0000-0000-0000000000f1', 'b5000000-0000-0000-0000-0000000000f2']::uuid[], true) $$,
  'Bola starts a batch of two');
reset role;
create temp table batch_three as
  select reference from public.payment_batches where business_id = '00000000-0000-0000-0000-0000000b5002';
grant select on batch_three to service_role, authenticated;
set local role service_role;
select throws_ok($$ select public.record_batch_payment((select reference from batch_three), 10499999, 100000, 'charge.success:three', '{}') $$,
  'P0001', 'batch_underpaid', 'one kobo short is refused');
reset role;
select is((select count(*)::integer from public.engagements where id in ('b5000000-0000-0000-0000-0000000000f1', 'b5000000-0000-0000-0000-0000000000f2') and status = 'awaiting_payment'), 2,
  'neither hire was funded');
select is((select count(*)::integer from public.payment_events where event_key like 'charge.success:three%'), 0,
  'and no event was stored, so the right payment can still be recorded');

-- A hire that can't be funded any more is stranded; the other is funded ------------------------------------
update public.engagements set status = 'cancelled', cancelled_at = now(), cancel_reason = 'cancelled_by_business'
 where id = 'b5000000-0000-0000-0000-0000000000f2';
set local role service_role;
select is((select public.record_batch_payment((select reference from batch_three), 10500000, 100000, 'charge.success:three', '{}')::jsonb ->> 'stranded'),
  '1', 'one hire was stranded');
reset role;
select is((select status::text from public.engagements where id = 'b5000000-0000-0000-0000-0000000000f1'), 'funded', 'while the other was funded');
select is((select public.wallet_balance('00000000-0000-0000-0000-0000000b5002', 'business_wallet')), 5250000::bigint,
  'and the cancelled hire''s ₦52,500 went to Bola''s wallet');

-- The summary tells the paying business what happened ----------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "b5b5b5b5-0000-0000-0000-0000000b5002"}';
select is((select jsonb_array_length(public.batch_payment_summary((select reference from batch_three)) -> 'hires')), 2,
  'Bola reads the summary of her own batch');
set local request.jwt.claims = '{"sub": "b5b5b5b5-0000-0000-0000-0000000b5001"}';
select throws_ok($$ select public.batch_payment_summary((select reference from batch_three)) $$, 'P0001', 'no_such_payment',
  'Ada cannot read Bola''s');

select * from finish();
rollback;
