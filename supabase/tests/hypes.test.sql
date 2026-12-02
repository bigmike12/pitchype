-- Proves starting and recording a Hype (migrations 20261207100700_hype_ledger
-- and 20261207100800_create_hypes): the refusals, the frozen amounts, the
-- held-money ledger group, idempotency and who can read what.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(58);

-- Bayo has a live Hub with Hype on; Chidi's Hub is unpublished; Dami has
-- Hype off; Efe is suspended. Funmi is another creator with Hype on.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000d0001', 'dddddddd-0000-0000-0000-000000000001', 'bayo-hype@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d0002', 'dddddddd-0000-0000-0000-000000000002', 'chidi-hype@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d0003', 'dddddddd-0000-0000-0000-000000000003', 'dami-hype@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d0004', 'dddddddd-0000-0000-0000-000000000004', 'efe-hype@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d0005', 'dddddddd-0000-0000-0000-000000000005', 'funmi-hype@example.com', 'influencer');
insert into public.influencer_profiles (user_id, display_name, state, city, slug) values
  ('00000000-0000-0000-0000-0000000d0001', 'Bayo', 'Oyo', 'Ibadan', 'bayo-hype'),
  ('00000000-0000-0000-0000-0000000d0002', 'Chidi', 'Lagos', 'Yaba', 'chidi-hype'),
  ('00000000-0000-0000-0000-0000000d0003', 'Dami', 'Lagos', 'Ikeja', 'dami-hype'),
  ('00000000-0000-0000-0000-0000000d0004', 'Efe', 'Edo', 'Benin', 'efe-hype'),
  ('00000000-0000-0000-0000-0000000d0005', 'Funmi', 'Lagos', 'Lekki', 'funmi-hype');
update public.influencer_profiles set hub_published = true, hype_enabled = true
 where user_id in ('00000000-0000-0000-0000-0000000d0001', '00000000-0000-0000-0000-0000000d0004',
                   '00000000-0000-0000-0000-0000000d0005');
update public.influencer_profiles set hype_enabled = true
 where user_id = '00000000-0000-0000-0000-0000000d0002';
update public.influencer_profiles set hub_published = true
 where user_id = '00000000-0000-0000-0000-0000000d0003';
update public.users set suspended_at = now() where id = '00000000-0000-0000-0000-0000000d0004';

create temp table baseline as select (select count(*) from public.ledger_entries) as n;
grant select on baseline to service_role, authenticated;

-- Starting a Hype ------------------------------------------------------------------------------
set local role service_role;

select throws_ok($$ select public.start_hype('00000000-0000-0000-0000-0000000d0002', 100000, 'Ada', false, null, 'ada@example.com') $$,
  'P0001', 'hype_unavailable', 'a creator whose Hub is unpublished can''t be Hyped');
select throws_ok($$ select public.start_hype('00000000-0000-0000-0000-0000000d0003', 100000, 'Ada', false, null, 'ada@example.com') $$,
  'P0001', 'hype_unavailable', 'nor one who turned Hype off');
select throws_ok($$ select public.start_hype('00000000-0000-0000-0000-0000000d0004', 100000, 'Ada', false, null, 'ada@example.com') $$,
  'P0001', 'hype_unavailable', 'nor a suspended creator');
select throws_ok($$ select public.start_hype('00000000-0000-0000-0000-0000000d0009', 100000, 'Ada', false, null, 'ada@example.com') $$,
  'P0001', 'hype_unavailable', 'nor someone who isn''t a creator');
select throws_ok($$ select public.start_hype('00000000-0000-0000-0000-0000000d0001', 49900, 'Ada', false, null, 'ada@example.com') $$,
  '22023', 'hype_amount', 'under ₦500 is refused');
select throws_ok($$ select public.start_hype('00000000-0000-0000-0000-0000000d0001', 50050, 'Ada', false, null, 'ada@example.com') $$,
  '22023', 'hype_amount', 'part of a naira is refused');
select throws_ok($$ select public.start_hype('00000000-0000-0000-0000-0000000d0001', 100000, 'Ada', false, repeat('a', 281), 'ada@example.com') $$,
  '22023', 'hype_message', 'a message over 280 characters is refused');
select throws_ok($$ select public.start_hype('00000000-0000-0000-0000-0000000d0001', 100000, repeat('a', 61), false, null, 'ada@example.com') $$,
  '22023', 'hype_name', 'a name over 60 characters is refused');
select throws_ok($$ select public.start_hype('00000000-0000-0000-0000-0000000d0001', 100000, '  ', false, null, 'ada@example.com') $$,
  '22023', 'hype_name', 'a name is needed unless anonymous');
select throws_ok($$ select public.start_hype('00000000-0000-0000-0000-0000000d0001', 100000, 'Ada', false, null, 'ab') $$,
  '22023', 'hype_email', 'an email under 3 characters is refused');

select lives_ok($$ select set_config('test.anon_ref',
  public.start_hype('00000000-0000-0000-0000-0000000d0001', 50000, 'Secret Sam', true, null, 'sam@example.com') ->> 'reference', true) $$,
  'an anonymous Hype needs no name');

select set_config('test.start',
  public.start_hype('00000000-0000-0000-0000-0000000d0001', 100000, ' Ada Obi ', false, 'Love the recipes!', '  Ada@Example.COM ')::text, true);
select is((current_setting('test.start')::jsonb - 'id' - 'reference'),
  '{"amountKobo": 100000, "chargeKobo": 1700, "totalKobo": 101700}'::jsonb,
  'starting ₦1,000 answers the amount, the ₦17 charge and the ₦1,017 total');
select matches(current_setting('test.start')::jsonb ->> 'reference', '^pit_hy_[0-9a-f]{32}$',
  'the reference is pit_hy_ and 32 hex digits');
select set_config('test.ref', current_setting('test.start')::jsonb ->> 'reference', true);
reset role;

select results_eq(
  $$ select amount_kobo, charge_kobo, fee_kobo, net_kobo, total_kobo, status::text, supporter_name, email
       from public.hypes where reference = current_setting('test.ref') $$,
  $$ values (100000::bigint, 1700::bigint, 5000::bigint, 95000::bigint, 101700::bigint, 'started', 'Ada Obi', 'ada@example.com') $$,
  'the amounts are frozen; the name is trimmed and the email lowercased');
select is((select supporter_name from public.hypes where reference = current_setting('test.anon_ref')), null,
  'an anonymous Hype keeps no name');
select is((select fee_config_id from public.hypes where reference = current_setting('test.ref')),
  (public.current_fee_config()).id, 'and it records the fee_config it used');

-- Recording the payment ------------------------------------------------------------------------
set local role service_role;
select is(public.record_hype_payment(current_setting('test.ref'), 'evt-hype-1', 101700, 'NGN', 1524,
                                     timestamptz '2026-12-02 10:00+01', '{"event": "charge.success"}'),
  'held', 'a payment of exactly ₦1,017 in naira holds the Hype');
reset role;

select results_eq(
  $$ select status::text, paid_at, clears_at from public.hypes where reference = current_setting('test.ref') $$,
  $$ values ('held', timestamptz '2026-12-02 10:00+01', timestamptz '2026-12-09 10:00+01') $$,
  'it clears 7 days after it was paid');
select is((select count(distinct group_id)::int from public.ledger_entries
            where event_type = 'hype_received' and paystack_reference = current_setting('test.ref')), 1,
  'one hype_received group');
select results_eq(
  $$ select account, owner_user_id, amount_kobo from public.ledger_entries
      where event_type = 'hype_received' and paystack_reference = current_setting('test.ref')
      order by account $$,
  $$ values ('creator_wallet_held', '00000000-0000-0000-0000-0000000d0001'::uuid, -95000::bigint),
            ('paystack', null::uuid, 101700::bigint),
            ('platform_revenue', null::uuid, -6700::bigint) $$,
  'cash in ₦1,017; ₦950 held for Bayo; ₦67 is ours (the ₦50 fee and the ₦17 charge)');
select ok((select bool_and(hype_id = (select id from public.hypes where reference = current_setting('test.ref')))
             from public.ledger_entries where paystack_reference = current_setting('test.ref')),
  'every row carries the Hype''s id');
select results_eq(
  $$ select account, amount_kobo from public.ledger_entries
      where event_type = 'paystack_fee' and paystack_reference = current_setting('test.ref') order by account $$,
  $$ values ('paystack', -1524::bigint), ('paystack_fees', 1524::bigint) $$,
  'Paystack''s actual charge is booked as our expense');
select is(public.wallet_balance('00000000-0000-0000-0000-0000000d0001', 'creator_wallet_held'), 95000::bigint,
  'Bayo has ₦950 on hold');
select is(public.wallet_balance('00000000-0000-0000-0000-0000000d0001', 'creator_wallet'), 0::bigint,
  'and nothing to withdraw yet');
select is(public.wallet_balance('00000000-0000-0000-0000-0000000d0001', 'creator_debt'), 0::bigint,
  'and owes nothing');

create temp table after_first as select (select count(*) from public.ledger_entries) as n;
grant select on after_first to service_role;
set local role service_role;
select is(public.record_hype_payment(current_setting('test.ref'), 'evt-hype-1', 101700, 'NGN', 1524, now(), '{}'),
  'duplicate', 'the same event again is a duplicate');
select is(public.record_hype_payment(current_setting('test.ref'), 'evt-hype-1b', 101700, 'NGN', 1524, now(), '{}'),
  'duplicate', 'a different event for a paid Hype is a duplicate too');
select is((select count(*) from public.ledger_entries), (select n from after_first),
  'neither wrote to the ledger');
select is(public.record_hype_payment('pit_hy_00000000000000000000000000000000', 'evt-hype-x', 101700, 'NGN', 0, now(), '{}'),
  'unknown_reference', 'an unknown reference is answered, not raised');

-- Wrong amounts and currencies are held for an admin, with nothing posted.
select set_config('test.short',
  public.start_hype('00000000-0000-0000-0000-0000000d0001', 100000, 'Bola', false, null, 'bola@example.com') ->> 'reference', true);
select set_config('test.usd',
  public.start_hype('00000000-0000-0000-0000-0000000d0001', 100000, 'Bola', false, null, 'bola@example.com') ->> 'reference', true);
select is(public.record_hype_payment(current_setting('test.short'), 'evt-hype-2', 100000, 'NGN', 1500, now(), '{}'),
  'needs_review', 'a payment short of the total needs review');
select is(public.record_hype_payment(current_setting('test.usd'), 'evt-hype-3', 101700, 'USD', 1500, now(), '{}'),
  'needs_review', 'a payment in another currency needs review');
select is((select count(*) from public.ledger_entries), (select n from after_first),
  'and neither wrote to the ledger');
reset role;
select is((select count(*)::int from public.hypes
            where reference in (current_setting('test.short'), current_setting('test.usd')) and status = 'needs_review'), 2,
  'both are marked needs_review');

-- A Hype paid after the creator turned Hype off still records: the fan paid.
set local role service_role;
select set_config('test.late',
  public.start_hype('00000000-0000-0000-0000-0000000d0005', 50000, 'Kemi', false, null, 'kemi@example.com') ->> 'reference', true);
reset role;
update public.influencer_profiles set hype_enabled = false where user_id = '00000000-0000-0000-0000-0000000d0005';
set local role service_role;
select is(public.record_hype_payment(current_setting('test.late'), 'evt-hype-4', 50900, 'NGN', 819, now(), '{}'),
  'held', 'a Hype paid after Hype was turned off still holds');
reset role;

-- Stale starts are abandoned after 24 hours.
update public.hypes set created_at = now() - interval '25 hours' where reference = current_setting('test.anon_ref');
set local role service_role;
select is(public.abandon_stale_hypes(), 1, 'one Hype started over 24 hours ago is abandoned');
reset role;
select is((select status::text from public.hypes where reference = current_setting('test.anon_ref')), 'abandoned',
  'and marked so');

-- Reading -------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-000000000001"}';
select is((select count(*)::int from public.my_hypes()), 4, 'Bayo reads his own four Hypes');
select ok(not exists (select 1 from information_schema.routines r
                        join information_schema.parameters p on p.specific_name = r.specific_name
                       where r.routine_schema = 'public' and r.routine_name = 'my_hypes'
                         and p.parameter_mode = 'OUT' and p.parameter_name = 'email'),
  'my_hypes() has no email column');
select throws_ok($$ select * from public.hypes $$, '42501', null, 'creators can''t read the table directly');
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-000000000005"}';
select is((select count(*)::int from public.my_hypes()), 1, 'Funmi reads only her own');

select throws_ok($$ select public.start_hype('00000000-0000-0000-0000-0000000d0001', 100000, 'Ada', false, null, 'a@b.co') $$,
  '42501', null, 'signed-in people can''t start a Hype directly');
select throws_ok($$ select public.record_hype_payment('x', 'y', 1, 'NGN', 0, now(), '{}') $$,
  '42501', null, 'nor record a payment');
set local role anon;
select throws_ok($$ select public.start_hype('00000000-0000-0000-0000-0000000d0001', 100000, 'Ada', false, null, 'a@b.co') $$,
  '42501', null, 'visitors can''t either');

-- Supporters on the Hub -----------------------------------------------------------------------
reset role;
-- Bayo gets a paid anonymous Hype, one later reversed, one he hides and one that clears.
set local role service_role;
create function pg_temp.paid(name text, paid timestamptz) returns text language plpgsql as $f$
declare
  s jsonb := public.start_hype('00000000-0000-0000-0000-0000000d0001', 100000, name, name is null,
                               'Thanks ' || coalesce(name, 'anon'), 'fan@example.com');
begin
  perform public.record_hype_payment(s ->> 'reference', 'evt-sup-' || (s ->> 'reference'), 101700, 'NGN', 0, paid, '{}');
  return s ->> 'reference';
end;
$f$;
select pg_temp.paid(null, now() - interval '1 hour');
select set_config('test.tolu', pg_temp.paid('Tolu', now() - interval '2 hours'), true);
select set_config('test.hana', pg_temp.paid('Hana', now() - interval '3 hours'), true);
select set_config('test.grace', pg_temp.paid('Grace', now() - interval '9 days'), true);
select public.clear_due_hypes('00000000-0000-0000-0000-0000000d0001');
select public.reverse_hype(current_setting('test.tolu'), 'dispute:sup:resolve', 101700, 0);
reset role;

set local role anon;
select is((select count(*)::int from public.hub_supporters('bayo-hype')), 0,
  'no supporters show until the creator adds the section');
reset role;
update public.influencer_profiles set hub_sections = '{socials,links,hype,supporters}'
 where user_id in ('00000000-0000-0000-0000-0000000d0001', '00000000-0000-0000-0000-0000000d0002');

-- (Funmi can't read the table, so look the id up as the owner of the test.)
select set_config('test.hana_id', (select id::text from public.hypes where reference = current_setting('test.hana')), true);
set local role authenticated;
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-000000000005"}'; -- Funmi
select throws_ok(format($$ select public.set_hype_hidden(%L::uuid, true) $$, current_setting('test.hana_id')),
  '42501', null, 'another creator can''t hide Bayo''s Hype');
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-000000000001"}'; -- Bayo
select lives_ok(format($$ select public.set_hype_hidden(%L::uuid, true) $$, current_setting('test.hana_id')),
  'Bayo hides a Hype from his supporters');
reset role;
select is((select hidden_from_supporters from public.hypes where id = current_setting('test.hana_id')::uuid), true,
  'and it is marked hidden');

set local role anon;
select set_eq($$ select supporter_name, message from public.hub_supporters('bayo-hype') $$,
  $$ values ('Ada Obi'::text, 'Love the recipes!'::text), ('Grace', 'Thanks Grace') $$,
  'supporters show named, paid Hypes: not anonymous, hidden, reversed or needing review');
select is((select count(*)::int from public.hub_supporters('chidi-hype')), 0,
  'an unpublished Hub shows no supporters');
select is((select count(*)::int from public.hub_supporters('nobody-here')), 0,
  'nor does a handle that doesn''t exist');
select throws_ok(format($$ select public.set_hype_hidden(%L::uuid, false) $$, current_setting('test.hana_id')),
  '42501', null, 'visitors can''t hide or show Hypes');
reset role;
select ok(not exists (select 1 from information_schema.routines r
                        join information_schema.parameters p on p.specific_name = r.specific_name
                       where r.routine_schema = 'public' and r.routine_name = 'hub_supporters'
                         and p.parameter_mode = 'OUT' and p.parameter_name !~ '^(supporter_name|message|paid_at)$'),
  'hub_supporters returns only the name, the message and when');

set local role authenticated;
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-000000000001"}'; -- Bayo
select lives_ok(format($$ select public.set_hype_hidden(%L::uuid, false) $$, current_setting('test.hana_id')),
  'Bayo shows it again');
set local role anon;
select is((select count(*)::int from public.hub_supporters('bayo-hype')), 3, 'and it is back on the Hub');
reset role;
-- At most 20, the newest.
set local role service_role;
select pg_temp.paid('Fan ' || n, now() - make_interval(mins => n)) from generate_series(1, 25) n;
set local role anon;
select is((select count(*)::int from public.hub_supporters('bayo-hype')), 20, 'the Hub shows the latest 20');
select is((select min(paid_at) from public.hub_supporters('bayo-hype')), now() - interval '20 minutes',
  'newest first, so the oldest shown is the 20th newest');
reset role;

-- Totals for the creator's Hypes page: paid Hypes they keep (not reversed,
-- not needing review, not unpaid).
set local role authenticated;
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-000000000001"}'; -- Bayo
select results_eq($$ select hypes, amount_kobo, net_kobo from public.my_hype_totals() $$,
  $$ values (29, 2900000::bigint, 2755000::bigint) $$,
  'Bayo''s totals count his 29 kept Hypes: ₦29,000, ₦27,550 his');
set local role anon;
select throws_ok($$ select * from public.my_hype_totals() $$, '42501', null, 'visitors can''t read totals');
reset role;

select * from finish();
rollback;
