-- Proves Hype chargebacks: marking and clearing a dispute, reversing a Hype
-- (held money first, then the wallet down to zero, the rest as debt), paying
-- debt from the wallet, and that settling a hire never touches debt
-- (migration 20261207101100_hype_disputes).
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(38);

-- Hana's Hype is reversed while held; Kola's after it cleared; Lara's is
-- disputed and then won; Musa's refund differs from what he paid.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000f0001', 'ffffffff-0000-0000-0000-000000000001', 'hana-dispute@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000f0002', 'ffffffff-0000-0000-0000-000000000002', 'kola-dispute@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000f0003', 'ffffffff-0000-0000-0000-000000000003', 'lara-dispute@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000f0004', 'ffffffff-0000-0000-0000-000000000004', 'musa-dispute@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000f0005', 'ffffffff-0000-0000-0000-000000000005', 'biz-dispute@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000f0006', 'ffffffff-0000-0000-0000-000000000006', 'admin-dispute@example.com', 'admin');
insert into public.influencer_profiles (user_id, display_name, state, city, slug)
select u.id, initcap(split_part(u.email, '-', 1)), 'Lagos', 'Yaba', split_part(u.email, '@', 1)
  from public.users u where u.email like '%-dispute@example.com' and u.role = 'influencer';
update public.influencer_profiles set hub_published = true, hype_enabled = true
 where user_id::text like '00000000-0000-0000-0000-0000000f000%';

create function pg_temp.held_hype(creator uuid, amount bigint, paid timestamptz)
returns text language plpgsql as $$
declare
  s jsonb := public.start_hype(creator, amount, 'Fan', false, null, 'fan@example.com');
begin
  perform public.record_hype_payment(s ->> 'reference', 'evt-' || (s ->> 'reference'),
    (s ->> 'totalKobo')::bigint, 'NGN', 0, paid, '{}');
  return s ->> 'reference';
end $$;

-- Moves money into (amount > 0) or out of a creator's wallet, as a fixture.
create function pg_temp.wallet_fixture(creator uuid, amount bigint)
returns void language sql as $$
  select public.post_ledger_group('correction', null, 'test fixture: wallet', null, null, null, null, null,
    jsonb_build_array(
      jsonb_build_object('account', 'creator_wallet', 'owner', creator, 'amount', -amount),
      jsonb_build_object('account', 'paystack', 'amount', amount)));
$$;

create function pg_temp.bal(creator uuid, kind text) returns bigint language sql as $$
  select public.wallet_balance(creator, kind)
$$;

create function pg_temp.group_of(ref text) returns uuid language sql as $$
  select e.group_id from public.ledger_entries e join public.hypes h on h.id = e.hype_id
   where h.reference = ref and e.event_type = 'hype_reversed' limit 1
$$;

select set_config('test.hana', pg_temp.held_hype('00000000-0000-0000-0000-0000000f0001', 100000, now() - interval '1 day'), true);
select set_config('test.kola', pg_temp.held_hype('00000000-0000-0000-0000-0000000f0002', 100000, now() - interval '8 days'), true);
select set_config('test.lara', pg_temp.held_hype('00000000-0000-0000-0000-0000000f0003', 100000, now() - interval '8 days'), true);
select set_config('test.musa', pg_temp.held_hype('00000000-0000-0000-0000-0000000f0004', 100000, now() - interval '1 day'), true);

-- Marking and clearing a dispute ---------------------------------------------------------------
set local role service_role;
select is(public.mark_hype_disputed(current_setting('test.lara'), 'dispute:31:open'), 'disputed',
  'a dispute marks the Hype');
select is(public.mark_hype_disputed(current_setting('test.lara'), 'dispute:31:open'), 'duplicate',
  'the same event (a reminder) changes nothing');
select is(public.mark_hype_disputed('pit_hy_00000000000000000000000000000000', 'dispute:99:open'), 'unknown_reference',
  'an unknown reference is reported');
select is(public.clear_due_hypes('00000000-0000-0000-0000-0000000f0003'), 0, 'a disputed Hype doesn''t clear');
select is(public.clear_hype_dispute(current_setting('test.lara'), 'dispute:31:resolve'), 'resolved',
  'a dispute we won clears the mark');
select is(public.clear_hype_dispute(current_setting('test.lara'), 'dispute:31:resolve'), 'duplicate',
  'and twice is a no-op');
select is(public.clear_due_hypes('00000000-0000-0000-0000-0000000f0003'), 1, 'then it clears as usual');
reset role;
select is((select disputed_at from public.hypes where reference = current_setting('test.lara')), null,
  'disputed_at is empty again');

-- Reversing a held Hype ------------------------------------------------------------------------
set local role service_role;
select is(public.reverse_hype(current_setting('test.hana'), 'dispute:32:resolve', 101700, 0),
  '{"result": "reversed", "takenFromHeld": 95000, "takenFromWallet": 0, "addedToDebt": 0}'::jsonb,
  'a held Hype is taken back from held money');
select is(public.reverse_hype(current_setting('test.hana'), 'dispute:32:resolve', 101700, 0),
  '{"result": "duplicate"}'::jsonb, 'the same event twice reverses once');
select is(public.reverse_hype(current_setting('test.hana'), 'dispute:32:again', 101700, 0),
  '{"result": "duplicate"}'::jsonb, 'a reversed Hype is never reversed again');
select is(public.reverse_hype('pit_hy_00000000000000000000000000000000', 'dispute:98:resolve', 1000, 0),
  '{"result": "unknown_reference"}'::jsonb, 'an unknown reference is reported');
reset role;

select is(pg_temp.bal('00000000-0000-0000-0000-0000000f0001', 'creator_wallet_held'), 0::bigint, 'Hana''s held money is 0');
select is(pg_temp.bal('00000000-0000-0000-0000-0000000f0001', 'creator_debt'), 0::bigint, 'and she owes nothing');
select results_eq(
  $$ select status::text, reversed_at is not null from public.hypes where reference = current_setting('test.hana') $$,
  $$ values ('reversed', true) $$, 'the Hype is reversed, with the time');
select results_eq(
  $$ select account, amount_kobo from public.ledger_entries where group_id = pg_temp.group_of(current_setting('test.hana'))
      order by account $$,
  $$ values ('creator_wallet_held'::text, 95000::bigint), ('paystack', -101700), ('platform_revenue', 6700) $$,
  'one group: held back, our ₦67 reversed, ₦1,017 cash out');
select is((select count(distinct group_id) from public.ledger_entries e join public.hypes h on h.id = e.hype_id
            where h.reference = current_setting('test.hana') and e.event_type = 'hype_reversed'), 1::bigint,
  'only one reversal group');

-- Reversing a cleared Hype: wallet to zero, the rest as debt ------------------------------------
set local role service_role;
select public.clear_due_hypes('00000000-0000-0000-0000-0000000f0002');
reset role;
select pg_temp.wallet_fixture('00000000-0000-0000-0000-0000000f0002', -45000);
select is(pg_temp.bal('00000000-0000-0000-0000-0000000f0002', 'creator_wallet'), 50000::bigint, 'Kola has ₦500 in his wallet');

set local role service_role;
select is(public.reverse_hype(current_setting('test.kola'), 'dispute:33:resolve', 101700, 250000),
  '{"result": "reversed", "takenFromHeld": 0, "takenFromWallet": 50000, "addedToDebt": 45000}'::jsonb,
  'a cleared Hype is taken from the wallet down to zero, the rest as debt');
reset role;
select is(pg_temp.bal('00000000-0000-0000-0000-0000000f0002', 'creator_wallet'), 0::bigint, 'Kola''s wallet is 0, not below');
select is(pg_temp.bal('00000000-0000-0000-0000-0000000f0002', 'creator_debt'), 45000::bigint, 'he owes ₦450');
select results_eq(
  $$ select account, amount_kobo from public.ledger_entries where group_id = pg_temp.group_of(current_setting('test.kola'))
      order by account, amount_kobo $$,
  $$ values ('creator_debt'::text, 45000::bigint), ('creator_wallet', 50000), ('paystack', -250000),
            ('paystack', -101700), ('paystack_fees', 250000), ('platform_revenue', 6700) $$,
  'the chargeback fee is booked to paystack_fees');
select is((select sum(amount_kobo) from public.ledger_entries where group_id = pg_temp.group_of(current_setting('test.kola'))),
  0::numeric, 'and the group balances');

-- A refund that differs from what the fan paid ---------------------------------------------------
set local role service_role;
select is(public.reverse_hype(current_setting('test.musa'), 'dispute:34:resolve', 50000, 0),
  '{"result": "reversed", "takenFromHeld": 50000, "takenFromWallet": 0, "addedToDebt": 0}'::jsonb,
  'a partial refund takes back only what Paystack refunded from the creator''s share');
reset role;
select results_eq(
  $$ select account, amount_kobo, reason from public.ledger_entries
      where group_id = pg_temp.group_of(current_setting('test.musa')) order by account $$,
  $$ values ('creator_wallet'::text, -45000::bigint, 'Paystack refunded a different amount'::text),
            ('creator_wallet_held', 95000, 'Paystack refunded a different amount'),
            ('paystack', -50000, 'Paystack refunded a different amount') $$,
  'the rest of the creator''s share leaves the hold for their wallet, and Pitchype keeps its own share');
select is(pg_temp.bal('00000000-0000-0000-0000-0000000f0004', 'creator_wallet'), 45000::bigint,
  'Musa keeps ₦450 of his ₦950');

-- Paying debt from the wallet --------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "ffffffff-0000-0000-0000-000000000002"}'; -- Kola
select throws_ok($$ select public.pay_creator_debt() $$, 'P0001', 'nothing_to_pay', 'an empty wallet pays nothing');
reset role;
select pg_temp.wallet_fixture('00000000-0000-0000-0000-0000000f0002', 20000);
set local role authenticated;
set local request.jwt.claims = '{"sub": "ffffffff-0000-0000-0000-000000000002"}'; -- Kola
select is(public.pay_creator_debt(), '{"paidKobo": 20000, "debtKobo": 25000}'::jsonb,
  'a ₦200 wallet pays ₦200 of ₦450');
set local request.jwt.claims = '{"sub": "ffffffff-0000-0000-0000-000000000001"}'; -- Hana
select throws_ok($$ select public.pay_creator_debt() $$, 'P0001', 'no_debt', 'nobody pays debt they don''t owe');
set local request.jwt.claims = '{"sub": "ffffffff-0000-0000-0000-000000000005"}'; -- a business
select throws_ok($$ select public.pay_creator_debt() $$, '42501', null, 'a business has no creator debt');
reset role;
select is(pg_temp.bal('00000000-0000-0000-0000-0000000f0002', 'creator_debt'), 25000::bigint, 'Kola owes ₦250');
select is(pg_temp.bal('00000000-0000-0000-0000-0000000f0002', 'creator_wallet'), 0::bigint, 'with nothing left in his wallet');
select results_eq(
  $$ select account, amount_kobo from public.ledger_entries
      where event_type = 'hype_debt_paid' and owner_user_id = '00000000-0000-0000-0000-0000000f0002' order by account $$,
  $$ values ('creator_debt'::text, -20000::bigint), ('creator_wallet', 20000) $$,
  'one hype_debt_paid group moves wallet to debt');

-- Settling a hire never touches debt ------------------------------------------------------------
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000f0005', 'Dispute Test Kitchen', 'Ada Obi', 'Lagos', 'Ikeja');
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at) values
  ('f1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000f0005', 'open', 'Dispute test',
   'A brief that is long enough for the checks.', 2500000, 10, public.lagos_today() + 10, public.lagos_today() + 20, now(), now());
insert into public.applications (id, campaign_id, creator_id, status) values
  ('f1000000-0000-0000-0000-0000000a0001', 'f1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000f0002', 'approved');
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by) values
  ('f1000000-0000-0000-0000-0000000e0001', 'f1000000-0000-0000-0000-0000000a0001', 'f1000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-0000000f0005', '00000000-0000-0000-0000-0000000f0002', 2500000, now() + interval '48 hours');
do $$
declare
  started jsonb;
begin
  perform set_config('request.jwt.claims', '{"sub": "ffffffff-0000-0000-0000-000000000005"}', true);
  started := public.start_payment('f1000000-0000-0000-0000-0000000e0001', true);
  perform set_config('request.jwt.claims', '', true);
  perform public.record_card_payment(started ->> 'reference', (started ->> 'card_amount_kobo')::bigint,
    49375, 'evt-dispute-fund-1', '{}');
end;
$$;
select public.settle_engagement_internal('f1000000-0000-0000-0000-0000000e0001',
  'release', null, 'done', '00000000-0000-0000-0000-0000000f0006');
select is(pg_temp.bal('00000000-0000-0000-0000-0000000f0002', 'creator_wallet'), 2375000::bigint,
  'a released hire credits Kola''s full net to his wallet');
select is(pg_temp.bal('00000000-0000-0000-0000-0000000f0002', 'creator_debt'), 25000::bigint,
  'and his debt is unchanged');

-- Grants ---------------------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.reverse_hype(text, text, bigint, bigint)', 'execute')
          and not has_function_privilege('authenticated', 'public.mark_hype_disputed(text, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.clear_hype_dispute(text, text)', 'execute'),
  'only the server records disputes');
select ok(has_function_privilege('service_role', 'public.reverse_hype(text, text, bigint, bigint)', 'execute'),
  'the server can reverse a Hype');
select ok(not has_function_privilege('anon', 'public.pay_creator_debt()', 'execute'),
  'visitors can''t pay debt');

select * from finish();
rollback;
