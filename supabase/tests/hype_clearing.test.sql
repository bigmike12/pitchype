-- Proves Hypes clearing after the hold, paying debt first, releasing early for
-- 3%, and request_payout clearing due Hypes and refusing while debt is owed
-- (migration 20261207101000_hype_clearing).
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(37);

-- Gina: Hypes due, not yet due and disputed. Desmond and Dele owe debt.
-- Ebun releases early; Bisi is blocked from it; Pela requests a payout.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000e0001', 'eeeeeeee-0000-0000-0000-000000000001', 'gina-clear@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000e0002', 'eeeeeeee-0000-0000-0000-000000000002', 'desmond-clear@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000e0003', 'eeeeeeee-0000-0000-0000-000000000003', 'dele-clear@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000e0004', 'eeeeeeee-0000-0000-0000-000000000004', 'ebun-clear@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000e0005', 'eeeeeeee-0000-0000-0000-000000000005', 'bisi-clear@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000e0006', 'eeeeeeee-0000-0000-0000-000000000006', 'pela-clear@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000e0007', 'eeeeeeee-0000-0000-0000-000000000007', 'biz-clear@example.com', 'business');
insert into public.influencer_profiles (user_id, display_name, state, city, slug)
select u.id, initcap(split_part(u.email, '-', 1)), 'Lagos', 'Yaba', split_part(u.email, '@', 1)
  from public.users u where u.email like '%-clear@example.com' and u.role = 'influencer';
update public.influencer_profiles set hub_published = true, hype_enabled = true
 where user_id::text like '00000000-0000-0000-0000-0000000e000%';
update public.influencer_profiles
   set hype_early_release_blocked_at = now(), hype_early_release_blocked_reason = 'Chargebacks under review'
 where user_id = '00000000-0000-0000-0000-0000000e0005';

-- A paid Hype of `amount` kobo for `creator`, paid at `paid`.
create function pg_temp.held_hype(creator uuid, amount bigint, paid timestamptz)
returns uuid language plpgsql as $$
declare
  s jsonb := public.start_hype(creator, amount, 'Fan', false, null, 'fan@example.com');
begin
  perform public.record_hype_payment(s ->> 'reference', 'evt-' || (s ->> 'reference'),
    (s ->> 'totalKobo')::bigint, 'NGN', 0, paid, '{}');
  return (s ->> 'id')::uuid;
end $$;

-- Debt as a lost chargeback would leave it (Task 16 posts the real thing).
create function pg_temp.give_debt(creator uuid, amount bigint)
returns void language sql as $$
  select public.post_ledger_group('correction', null, 'test fixture: debt', null, null, null, null, null,
    jsonb_build_array(
      jsonb_build_object('account', 'creator_debt', 'owner', creator, 'amount', amount),
      jsonb_build_object('account', 'paystack', 'amount', -amount)));
$$;

create function pg_temp.bal(creator uuid, kind text) returns bigint language sql as $$
  select public.wallet_balance(creator, kind)
$$;

select set_config('test.not_due',
  pg_temp.held_hype('00000000-0000-0000-0000-0000000e0001', 100000, now() - interval '6 days 23 hours')::text, true);
select set_config('test.due',
  pg_temp.held_hype('00000000-0000-0000-0000-0000000e0001', 100000, now() - interval '7 days')::text, true);
select set_config('test.disputed',
  pg_temp.held_hype('00000000-0000-0000-0000-0000000e0001', 100000, now() - interval '8 days')::text, true);
update public.hypes set disputed_at = now() where id = current_setting('test.disputed')::uuid;

-- Clearing --------------------------------------------------------------------------------------
select is(pg_temp.bal('00000000-0000-0000-0000-0000000e0001', 'creator_wallet_held'), 285000::bigint,
  'Gina has three ₦950 Hypes held');

set local role service_role;
select is(public.clear_due_hypes('00000000-0000-0000-0000-0000000e0001'), 1, 'one of Gina''s Hypes is due');
reset role;

select is((select status::text from public.hypes where id = current_setting('test.due')::uuid), 'cleared',
  'a Hype paid 7 days ago clears');
select is((select status::text from public.hypes where id = current_setting('test.not_due')::uuid), 'held',
  'one paid 6 days 23 hours ago stays held');
select is((select status::text from public.hypes where id = current_setting('test.disputed')::uuid), 'held',
  'a disputed Hype stays held however old');
select is(pg_temp.bal('00000000-0000-0000-0000-0000000e0001', 'creator_wallet_held'), 190000::bigint,
  '₦950 leaves held money');
select is(pg_temp.bal('00000000-0000-0000-0000-0000000e0001', 'creator_wallet'), 95000::bigint,
  'and lands in the wallet');
select results_eq(
  $$ select account, amount_kobo from public.ledger_entries
      where event_type = 'hype_cleared' and hype_id = current_setting('test.due')::uuid order by account $$,
  $$ values ('creator_wallet'::text, -95000::bigint), ('creator_wallet_held', 95000) $$,
  'one hype_cleared group, naming the Hype, moves held to wallet');
select is((select sum(amount_kobo) from public.ledger_entries where event_type = 'hype_cleared'
             and hype_id = current_setting('test.due')::uuid), 0::numeric, 'and it balances');

set local role service_role;
select is(public.clear_due_hypes(), 0, 'running again clears nothing more');
reset role;
select is((select count(*) from public.ledger_entries where event_type = 'hype_cleared'
             and hype_id = current_setting('test.due')::uuid), 2::bigint, 'and writes nothing more');

-- Clearing pays debt first ---------------------------------------------------------------------
select pg_temp.give_debt('00000000-0000-0000-0000-0000000e0002', 30000);
select pg_temp.held_hype('00000000-0000-0000-0000-0000000e0002', 100000, now() - interval '7 days');
select pg_temp.give_debt('00000000-0000-0000-0000-0000000e0003', 200000);
select pg_temp.held_hype('00000000-0000-0000-0000-0000000e0003', 100000, now() - interval '7 days');

set local role service_role;
select is(public.clear_due_hypes(), 2, 'the daily run clears every creator''s due Hypes');
reset role;
select is(pg_temp.bal('00000000-0000-0000-0000-0000000e0002', 'creator_debt'), 0::bigint,
  'a ₦950 Hype pays off ₦300 of debt');
select is(pg_temp.bal('00000000-0000-0000-0000-0000000e0002', 'creator_wallet'), 65000::bigint,
  'and the other ₦650 reaches the wallet');
select is(pg_temp.bal('00000000-0000-0000-0000-0000000e0003', 'creator_debt'), 105000::bigint,
  'against ₦2,000 of debt it pays ₦950 off');
select is(pg_temp.bal('00000000-0000-0000-0000-0000000e0003', 'creator_wallet'), 0::bigint,
  'and nothing reaches the wallet');
select is((select count(*) from public.ledger_entries e join public.hypes h on h.id = e.hype_id
            where e.event_type = 'hype_cleared' and h.creator_id = '00000000-0000-0000-0000-0000000e0003'
              and e.amount_kobo = 0), 0::bigint, 'no zero-amount lines are written');

-- Releasing early -------------------------------------------------------------------------------
select set_config('test.e1', pg_temp.held_hype('00000000-0000-0000-0000-0000000e0004', 100000, now() - interval '1 day')::text, true);
select set_config('test.e2', pg_temp.held_hype('00000000-0000-0000-0000-0000000e0004', 50000, now() - interval '2 days')::text, true);
select set_config('test.e3', pg_temp.held_hype('00000000-0000-0000-0000-0000000e0004', 100000, now() - interval '3 days')::text, true);
update public.hypes set disputed_at = now() where id = current_setting('test.e3')::uuid;

set local role authenticated;
set local request.jwt.claims = '{"sub": "eeeeeeee-0000-0000-0000-000000000004"}'; -- Ebun
select is(public.early_release_preview(),
  '{"heldKobo": 142500, "feeKobo": 4275, "releasedKobo": 138225}'::jsonb,
  'the preview shows ₦1,425 held, a ₦42.75 fee and ₦1,382.25 to the wallet');
select throws_ok($$ select public.release_held_hypes_early(100000) $$, 'P0001', 'amount_changed',
  'a release for another amount than the creator was shown is refused');
select is(public.release_held_hypes_early(142500),
  '{"heldKobo": 142500, "feeKobo": 4275, "releasedKobo": 138225}'::jsonb,
  'releasing answers the same numbers');
select throws_ok($$ select public.release_held_hypes_early(0) $$, 'P0001', 'nothing_held',
  'a second release finds nothing held');
select is(public.early_release_preview(),
  '{"heldKobo": 0, "feeKobo": 0, "releasedKobo": 0}'::jsonb, 'and the preview shows nothing');
reset role;

select is(pg_temp.bal('00000000-0000-0000-0000-0000000e0004', 'creator_wallet'), 138225::bigint,
  'the wallet gets the held money less 3%');
select is(pg_temp.bal('00000000-0000-0000-0000-0000000e0004', 'creator_wallet_held'), 95000::bigint,
  'the disputed Hype stays held');
select results_eq(
  $$ select id::text, status::text from public.hypes where creator_id = '00000000-0000-0000-0000-0000000e0004' order by paid_at desc $$,
  $$ values (current_setting('test.e1'), 'released_early'), (current_setting('test.e2'), 'released_early'),
            (current_setting('test.e3'), 'held') $$,
  'both undisputed Hypes are released_early');
select results_eq(
  $$ select account, amount_kobo, fee_config_id = (public.current_fee_config()).id
       from public.ledger_entries where event_type = 'hype_released_early'
        and owner_user_id is not distinct from case when account = 'platform_revenue' then null
                                                    else '00000000-0000-0000-0000-0000000e0004'::uuid end
        and actor_user_id = '00000000-0000-0000-0000-0000000e0004'
      order by account $$,
  $$ values ('creator_wallet'::text, -138225::bigint, true), ('creator_wallet_held', 142500, true),
            ('platform_revenue', -4275, true) $$,
  'one hype_released_early group at the current fee_config, by the creator');

set local role authenticated;
set local request.jwt.claims = '{"sub": "eeeeeeee-0000-0000-0000-000000000005"}'; -- Bisi
select throws_ok($$ select public.release_held_hypes_early(0) $$, 'P0001', 'early_release_blocked',
  'a creator an admin blocked can''t release early');
set local request.jwt.claims = '{"sub": "eeeeeeee-0000-0000-0000-000000000003"}'; -- Dele, in debt
select throws_ok($$ select public.release_held_hypes_early(0) $$, 'P0001', 'debt_outstanding',
  'nor one who owes debt');
set local request.jwt.claims = '{"sub": "eeeeeeee-0000-0000-0000-000000000002"}'; -- Desmond
select throws_ok($$ select public.release_held_hypes_early(0) $$, 'P0001', 'nothing_held',
  'nor one with nothing held');
set local request.jwt.claims = '{"sub": "eeeeeeee-0000-0000-0000-000000000007"}'; -- a business
select throws_ok($$ select public.release_held_hypes_early(0) $$, '42501', null,
  'a business can''t release Hypes');
reset role;

select pg_temp.held_hype('00000000-0000-0000-0000-0000000e0005', 100000, now() - interval '8 days');
set local role authenticated;
set local request.jwt.claims = '{"sub": "eeeeeeee-0000-0000-0000-000000000005"}'; -- Bisi
select is(public.early_release_preview(),
  '{"heldKobo": 0, "feeKobo": 0, "releasedKobo": 0}'::jsonb,
  'a Hype already past its hold isn''t offered for early release');
reset role;

-- Payouts ---------------------------------------------------------------------------------------
select pg_temp.held_hype('00000000-0000-0000-0000-0000000e0006', 500000, now() - interval '7 days');
set local role service_role;
select public.save_bank_account_for('00000000-0000-0000-0000-0000000e0006', '058', 'GTBank', '1234',
                                    'PELA ADE', 'RCP_pela1');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub": "eeeeeeee-0000-0000-0000-000000000006"}'; -- Pela
select lives_ok($$ select public.request_payout(475000) $$,
  'a payout can use a Hype that cleared a moment ago, without waiting for the daily run');
set local request.jwt.claims = '{"sub": "eeeeeeee-0000-0000-0000-000000000003"}'; -- Dele, in debt
select throws_ok($$ select public.request_payout(100000) $$, 'P0001', 'debt_outstanding',
  'a creator who owes debt can''t withdraw');
reset role;
select is((select status::text from public.hypes where creator_id = '00000000-0000-0000-0000-0000000e0006'),
  'cleared', 'the payout request cleared Pela''s due Hype');
select is(pg_temp.bal('00000000-0000-0000-0000-0000000e0006', 'creator_wallet'), 0::bigint,
  'and the whole ₦4,750 went out');

-- Grants ---------------------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.clear_due_hypes(uuid)', 'execute'),
  'signed-in people can''t run the clearing job');
select ok(not has_function_privilege('anon', 'public.release_held_hypes_early(bigint)', 'execute')
          and not has_function_privilege('anon', 'public.early_release_preview()', 'execute'),
  'nor can visitors release or preview');

select * from finish();
rollback;
