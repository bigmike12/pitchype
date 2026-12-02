-- Proves the admin fan-payments reads (migration 20261207101500_admin_hypes):
-- only admins may call them; the period totals and the balances right now
-- match hand-computed kobo for a known set of Hypes; every Hype's trail adds
-- up, an early release included; lists never carry the fan's email; and the
-- early-release switch stops a creator releasing early.
-- Other tests' data may share the database, so totals are checked as the
-- change from a baseline taken before the fixtures.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(43);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000f2001', 'f2f2f2f2-0000-0000-0000-000000000001', 'femi-adminhype@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000f2002', 'f2f2f2f2-0000-0000-0000-000000000002', 'gbenga-adminhype@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000f2009', 'f2f2f2f2-0000-0000-0000-000000000009', 'ife-adminhype@example.com', 'admin');
insert into public.influencer_profiles (user_id, display_name, state, city, slug) values
  ('00000000-0000-0000-0000-0000000f2001', 'Femi', 'Lagos', 'Yaba', 'femi-adminhype'),
  ('00000000-0000-0000-0000-0000000f2002', 'Gbenga', 'Lagos', 'Yaba', 'gbenga-adminhype');
update public.influencer_profiles set hub_published = true, hype_enabled = true
 where user_id in ('00000000-0000-0000-0000-0000000f2001', '00000000-0000-0000-0000-0000000f2002');

create function pg_temp.as_admin() returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', '{"sub": "f2f2f2f2-0000-0000-0000-000000000009"}', true)
$$;
create function pg_temp.as_femi() returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', '{"sub": "f2f2f2f2-0000-0000-0000-000000000001"}', true)
$$;
-- Starts and pays a Hype for Femi; answers its reference.
create function pg_temp.hype(amount bigint, paid timestamptz, paid_kobo bigint, fee bigint) returns text
language plpgsql as $f$
declare
  s jsonb := public.start_hype('00000000-0000-0000-0000-0000000f2001', amount, 'Fan', false, 'Well done',
                               'fan.adminhype@example.com');
begin
  perform public.record_hype_payment(s ->> 'reference', 'evt-' || (s ->> 'reference'),
                                     coalesce(paid_kobo, (s ->> 'totalKobo')::bigint), 'NGN', fee, paid, '{}');
  return s ->> 'reference';
end;
$f$;
-- Ids are looked up once as the test owner (creators and admins can't read
-- the table) and kept in settings.
create function pg_temp.id_of(ref text) returns uuid language sql as $$
  select current_setting('test.id.' || ref)::uuid
$$;

-- The period: the last 30 days to tomorrow.
create temp table period as select now() - interval '30 days' as from_at, now() + interval '1 day' as to_at;
grant select on period to authenticated;
select pg_temp.as_admin();
create temp table baseline as select public.admin_hype_totals((select from_at from period), (select to_at from period)) as t;
reset role;

-- The fixtures -----------------------------------------------------------------------------------
-- ₦1,000: G ₦1,017, S ₦17, F ₦50, N ₦950. ₦5,000: G ₦5,192, S ₦192, F ₦250, N ₦4,750.
select set_config('test.h3', pg_temp.hype(100000, now() - interval '8 days', null, 1524), true); -- clears
select set_config('test.h5', pg_temp.hype(100000, now() - interval '9 days', null, 1524), true); -- clears, reversed
select set_config('test.h4', pg_temp.hype(100000, now(), null, 1524), true);                      -- released early
select pg_temp.as_femi();
select public.release_held_hypes_early(95000); -- clears h3 and h5 first, then ₦950 − ₦28.50
reset role;
-- Femi spends all but ₦300 of the ₦2,821.50, then h5 is reversed: ₦300 back, ₦650 owed.
select public.post_ledger_group('correction', null, 'test fixture: spent', null, null, null, null, null,
  jsonb_build_array(jsonb_build_object('account', 'creator_wallet', 'owner', '00000000-0000-0000-0000-0000000f2001', 'amount', 252150),
                    jsonb_build_object('account', 'paystack', 'amount', -252150)));
select public.reverse_hype(current_setting('test.h5'), 'dispute:adminhype:resolve', 101700, 0);
select set_config('test.h1', pg_temp.hype(100000, now(), null, 1524), true);   -- held, disputed
select set_config('test.h2', pg_temp.hype(500000, now(), null, 7738), true);   -- held
select set_config('test.h6', pg_temp.hype(100000, now(), 100000, 0), true);    -- paid short: needs review
select public.mark_hype_disputed(current_setting('test.h1'), 'dispute:adminhype-h1:create');
select set_config('test.id.' || reference, id::text, true) from public.hypes
 where creator_id = '00000000-0000-0000-0000-0000000f2001';

select bag_eq(
  $$ select status::text from public.hypes where creator_id = '00000000-0000-0000-0000-0000000f2001' $$,
  $$ values ('cleared'), ('reversed'), ('released_early'), ('held'), ('held'), ('needs_review') $$,
  'the fixtures are in the states the totals expect');

-- Who may call ----------------------------------------------------------------------------------
select pg_temp.as_femi();
select throws_ok($$ select public.admin_hype_totals(now() - interval '1 day', now()) $$, 'P0001', 'not_allowed',
  'a creator can''t read the totals');
select throws_ok($$ select public.admin_list_hypes(null, null, null, null, null, 1) $$, 'P0001', 'not_allowed',
  'nor the list');
select throws_ok(format($$ select public.admin_hype_trail(%L) $$, pg_temp.id_of(current_setting('test.h1'))),
  'P0001', 'not_allowed', 'nor a trail');
select throws_ok($$ select * from public.admin_creator_debts() $$, 'P0001', 'not_allowed', 'nor the debts');
select throws_ok($$ select public.admin_set_early_release_block('00000000-0000-0000-0000-0000000f2001', true, 'Too many chargebacks') $$,
  'P0001', 'not_allowed', 'nor block early release');
set local role anon;
select throws_ok($$ select public.admin_hype_totals(now() - interval '1 day', now()) $$, '42501', null,
  'visitors can''t call them at all');
reset role;

-- Totals --------------------------------------------------------------------------------------------
select pg_temp.as_admin();
create temp table after as select public.admin_hype_totals((select from_at from period), (select to_at from period)) as t;
reset role;
create function pg_temp.delta(k text) returns bigint language sql as $$
  select ((select t from after) ->> k)::bigint - ((select t from baseline) ->> k)::bigint
$$;
select is(pg_temp.delta('collectedKobo'), 926000::bigint,
  'collected from fans: four ₦1,017 and one ₦5,192 (the short payment isn''t booked)');
select is(pg_temp.delta('paystackChargesKobo'), 13834::bigint, 'Paystack''s charges: 4 × ₦15.24 + ₦77.38');
select is(pg_temp.delta('revenueKobo'), 67150::bigint,
  'our revenue: F + S of ₦710, plus ₦28.50 early-release fee, less ₦67 kept back on the reversal');
select is(pg_temp.delta('creatorCreditsKobo'), 855000::bigint, 'creator credits: 4 × ₦950 + ₦4,750');
select is(pg_temp.delta('heldKobo'), 570000::bigint, 'on hold now: ₦950 + ₦4,750');
select is(pg_temp.delta('releasedEarlyCount'), 1::bigint, 'one released early');
select is(pg_temp.delta('reversedCount'), 1::bigint, 'one reversed');
select is(pg_temp.delta('debtOutstandingKobo'), 65000::bigint, '₦650 of creator debt outstanding');
select is(pg_temp.delta('needsReviewCount'), 1::bigint, 'one needs review');
select is(pg_temp.delta('disputedCount'), 1::bigint, 'one disputed');
select pg_temp.as_admin();
select is(public.admin_hype_totals(now() + interval '2 days', now() + interval '3 days') ->> 'collectedKobo', '0',
  'a period with no Hypes collected nothing');
reset role;

-- The list ------------------------------------------------------------------------------------------
select pg_temp.as_admin();
select is((public.admin_list_hypes(null, '00000000-0000-0000-0000-0000000f2001', null, null, null, 1) ->> 'total')::int, 6,
  'the list filters by creator');
select is((public.admin_list_hypes('held', '00000000-0000-0000-0000-0000000f2001', null, null, null, 1) ->> 'total')::int, 2,
  'and by status');
select is((public.admin_list_hypes(null, null, null, null, current_setting('test.h2'), 1) -> 'rows' -> 0 ->> 'total_kobo')::bigint,
  519200::bigint, 'and by reference, with the amounts');
select is((public.admin_list_hypes(null, null, null, null, current_setting('test.h1'), 1) -> 'rows' -> 0 ->> 'disputed')::boolean,
  true, 'a disputed Hype is flagged');
select is((public.admin_list_hypes(null, '00000000-0000-0000-0000-0000000f2001', now() - interval '8 days 12 hours',
                                   now() - interval '7 days', null, 1) ->> 'total')::int, 1,
  'and by when it was paid');
select is((public.admin_list_hypes(null, null, null, null, current_setting('test.h2'), 1) -> 'rows' -> 0 ->> 'creator_handle'),
  'femi-adminhype', 'rows carry the creator''s handle');
select ok(public.admin_list_hypes(null, '00000000-0000-0000-0000-0000000f2001', null, null, null, 1)::text !~ '@',
  'and never the fan''s email');
select is(jsonb_array_length(public.admin_list_hypes(null, null, null, null, null, 1) -> 'rows')
            <= 50, true, 'at most 50 rows a page');

-- Trails ---------------------------------------------------------------------------------------------
select ok((public.admin_hype_trail(pg_temp.id_of(current_setting('test.h1'))) ->> 'adds_up')::boolean, 'a held Hype adds up');
select ok((public.admin_hype_trail(pg_temp.id_of(current_setting('test.h2'))) ->> 'adds_up')::boolean, 'so does the other');
select ok((public.admin_hype_trail(pg_temp.id_of(current_setting('test.h3'))) ->> 'adds_up')::boolean, 'a cleared one');
select ok((public.admin_hype_trail(pg_temp.id_of(current_setting('test.h4'))) ->> 'adds_up')::boolean, 'a released one');
select ok((public.admin_hype_trail(pg_temp.id_of(current_setting('test.h5'))) ->> 'adds_up')::boolean, 'a reversed one');
select ok((public.admin_hype_trail(pg_temp.id_of(current_setting('test.h6'))) ->> 'adds_up')::boolean,
  'and one needing review, with nothing booked');
select is((select array_agg(g ->> 'event_type' order by ord)
             from jsonb_array_elements(public.admin_hype_trail(pg_temp.id_of(current_setting('test.h4'))) -> 'groups')
                  with ordinality x (g, ord)),
  array['hype_received', 'paystack_fee', 'hype_released_early'],
  'the early release group is on the released Hype''s trail');
select ok((public.admin_ledger('00000000-0000-0000-0000-0000000f2001', null, 'hype_cleared', null, null, 50, 0)
             -> 'rows' -> 0 ->> 'hype_id')::uuid
            in (pg_temp.id_of(current_setting('test.h3')), pg_temp.id_of(current_setting('test.h5'))),
  'the admin ledger carries each line''s hype_id');
select is(public.admin_hype_trail(pg_temp.id_of(current_setting('test.h1'))) -> 'hype' ->> 'email',
  'fan.adminhype@example.com', 'the trail shows admins the fan''s email, for chargeback evidence');
reset role;

-- Debts and the early-release switch -----------------------------------------------------------------
select pg_temp.as_admin();
select results_eq(
  $$ select debt_kobo, early_release_blocked from public.admin_creator_debts()
      where creator_id = '00000000-0000-0000-0000-0000000f2001' $$,
  $$ values (65000::bigint, false) $$,
  'Femi is listed with ₦650 owed and early release on');
select throws_ok($$ select public.admin_set_early_release_block('00000000-0000-0000-0000-0000000f2001', true, ' ') $$,
  'P0001', 'block_reason_required', 'blocking needs a reason');
select lives_ok($$ select public.admin_set_early_release_block('00000000-0000-0000-0000-0000000f2001', true,
                                                                'Two chargebacks this month') $$,
  'an admin blocks early release with a reason');
select results_eq(
  $$ select early_release_blocked, blocked_reason from public.admin_creator_debts()
      where creator_id = '00000000-0000-0000-0000-0000000f2001' $$,
  $$ values (true, 'Two chargebacks this month'::text) $$,
  'and the list shows it, with the reason');
reset role;
-- Femi owes nothing once a Hype clears; then the block is what refuses.
update public.hypes set clears_at = now() - interval '1 minute' where reference = current_setting('test.h2');
select pg_temp.as_femi();
select throws_ok($$ select public.release_held_hypes_early(0) $$, 'P0001', 'early_release_blocked',
  'a blocked creator can''t release early');
select pg_temp.as_admin();
select lives_ok($$ select public.admin_set_early_release_block('00000000-0000-0000-0000-0000000f2001', false, null) $$,
  'unblocking needs no reason');
reset role;

-- The reconciliation note names the Hype accounts when it has something to say.
select is(public.reconciliation_figures(
    '{"paystack": 130, "creator_wallet_held": -50, "creator_debt": 20, "platform_revenue": -100}', 100) ->> 'note',
  'Paystack balance differs from expected cash by -30 kobo. Held for Hypes: 50 kobo. Creator debt: 20 kobo.',
  'a run that differs lists held Hype money and creator debt as their own lines');
select is(public.reconciliation_figures(
    '{"paystack": 130, "creator_wallet_held": -50, "creator_debt": 20, "platform_revenue": -100}', 130) ->> 'note',
  null, 'a run that agrees still writes no note');

select * from finish();
rollback;
