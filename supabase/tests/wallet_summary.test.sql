-- creator_wallet_summary(): the wallet told as earned before our fee, the fee,
-- payouts, Hypes and what is left, plus what is held and owed. The rule that matters is that the parts always add
-- up to wallet_balance(), whatever has happened (a full release, a split, a
-- requested payout, a rejected one). Only the server may read it.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(21);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000d1001', 'd1d1d1d1-0000-0000-0000-0000000d1001', 'ada.summary@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d1002', 'd1d1d1d1-0000-0000-0000-0000000d1002', 'efe.summary@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000d1101', 'd1d1d1d1-0000-0000-0000-0000000d1101', 'chidi.summary@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d1102', 'd1d1d1d1-0000-0000-0000-0000000d1102', 'kemi.summary@example.com', 'influencer');

-- Identity fixtures: the people made above count as verified, so the identity
-- gates (identity_gates migration) are not what this file is about.
insert into public.identity_checks (user_id, kind, status, reference, legal_name_entered, legal_name_on_record,
                                    id_last3, id_fingerprint, counted, decided_at)
select u.id, case u.role when 'influencer' then 'creator_nin' else 'owner_nin' end, 'verified',
       'pit_id_fx_' || replace(u.id::text, '-', ''), 'Fixture Person', 'FIXTURE PERSON', '000',
       'v1:fx-' || u.id::text, true, now()
  from public.users u
 where u.created_at = now() and u.role in ('influencer', 'business')
   and not exists (select 1 from public.identity_checks c where c.user_id = u.id);

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000d1001', 'Ada Summary Kitchen', 'Ada Obi', 'Lagos', 'Ikeja');

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at) values
  ('d1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000d1001', 'open', 'Summary test',
   'A brief that is long enough for the checks.', 2500000, 10, public.lagos_today() + 10, public.lagos_today() + 20, now(), now());

-- Chidi has two hires (₦25,000 each); Kemi has one that is refunded.
insert into public.applications (id, campaign_id, creator_id, status) values
  ('d1000000-0000-0000-0000-0000000a0001', 'd1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000d1101', 'approved'),
  ('d1000000-0000-0000-0000-0000000a0002', 'd1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000d1102', 'approved');
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by) values
  ('d1000000-0000-0000-0000-0000000e0001', 'd1000000-0000-0000-0000-0000000a0001', 'd1000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-0000000d1001', '00000000-0000-0000-0000-0000000d1101', 2500000, now() + interval '48 hours'),
  ('d1000000-0000-0000-0000-0000000e0002', 'd1000000-0000-0000-0000-0000000a0002', 'd1000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-0000000d1001', '00000000-0000-0000-0000-0000000d1102', 2500000, now() + interval '48 hours');
-- A second hire for Chidi, on a second campaign (one application per creator per campaign).
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at) values
  ('d1000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000d1001', 'open', 'Summary test two',
   'A brief that is long enough for the checks.', 2500000, 10, public.lagos_today() + 10, public.lagos_today() + 20, now(), now());
insert into public.applications (id, campaign_id, creator_id, status) values
  ('d1000000-0000-0000-0000-0000000a0004', 'd1000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000d1101', 'approved');
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by) values
  ('d1000000-0000-0000-0000-0000000e0003', 'd1000000-0000-0000-0000-0000000a0004', 'd1000000-0000-0000-0000-000000000002',
   '00000000-0000-0000-0000-0000000d1001', '00000000-0000-0000-0000-0000000d1101', 2500000, now() + interval '48 hours');

-- Fund all three by card the way the app does.
do $$
declare
  hire uuid;
  started jsonb;
  n integer := 0;
begin
  for hire in select id from public.engagements where id::text like 'd1000000-%' order by id loop
    n := n + 1;
    perform set_config('request.jwt.claims', '{"sub": "d1d1d1d1-0000-0000-0000-0000000d1001"}', true);
    started := public.start_payment(hire, true);
    perform set_config('request.jwt.claims', '', true);
    perform public.record_card_payment(started ->> 'reference', (started ->> 'card_amount_kobo')::bigint,
      49375, 'evt-summary-fund-' || n, '{}');
  end loop;
end;
$$;

-- Nobody has earned anything yet.
select results_eq(
  $$ select earned_kobo, fee_kobo, payouts_kobo, other_kobo
       from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1101') $$,
  $$ values (0::bigint, 0::bigint, 0::bigint, 0::bigint) $$,
  'a creator with nothing settled has an all-zero summary');

-- The ₦25,000 job: ₦25,000 before our fee, ₦1,250 fee, ₦23,750 in the wallet.
select public.settle_engagement_internal('d1000000-0000-0000-0000-0000000e0001',
  'release', null, 'done', '00000000-0000-0000-0000-0000000d1002');
select results_eq(
  $$ select earned_kobo, fee_kobo, payouts_kobo, other_kobo
       from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1101') $$,
  $$ values (2500000::bigint, 125000::bigint, 0::bigint, 0::bigint) $$,
  'a full release: ₦25,000 earned, ₦1,250 fee');
select is(public.wallet_balance('00000000-0000-0000-0000-0000000d1101', 'creator_wallet'), 2375000::bigint,
  'and the wallet holds the ₦23,750');

-- A split: only the released part earns, and only that part pays the fee.
select public.settle_engagement_internal('d1000000-0000-0000-0000-0000000e0003',
  'split', 1000000, 'half done', '00000000-0000-0000-0000-0000000d1002');
select results_eq(
  $$ select earned_kobo, fee_kobo from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1101') $$,
  $$ values (3500000::bigint, 175000::bigint) $$,
  'a split adds only the released ₦10,000 and a fee on that part (the ₦500 minimum is below 5%)');

-- A refund releases nothing, so Kemi earned nothing.
select public.settle_engagement_internal('d1000000-0000-0000-0000-0000000e0002',
  'refund', null, 'cancelled', '00000000-0000-0000-0000-0000000d1002');
select results_eq(
  $$ select earned_kobo, fee_kobo, payouts_kobo, other_kobo
       from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1102') $$,
  $$ values (0::bigint, 0::bigint, 0::bigint, 0::bigint) $$,
  'a refunded hire earns the creator nothing');

-- A payout request moves money out; a rejection gives it back.
insert into public.bank_accounts (user_id, bank_code, bank_name, last4, account_name, recipient_code) values
  ('00000000-0000-0000-0000-0000000d1101', '058', 'GTBank', '1234', 'CHIDI', 'RCP_sum1');
set local role authenticated;
set local request.jwt.claims = '{"sub": "d1d1d1d1-0000-0000-0000-0000000d1101"}';
select public.request_payout(2000000);
reset role;
select results_eq(
  $$ select earned_kobo, fee_kobo, payouts_kobo from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1101') $$,
  $$ values (3500000::bigint, 175000::bigint, 2000000::bigint) $$,
  'a requested payout counts as paid out or on its way');

select is(
  (select earned_kobo - fee_kobo - payouts_kobo + other_kobo
     from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1101')),
  public.wallet_balance('00000000-0000-0000-0000-0000000d1101', 'creator_wallet'),
  'earned − fee − payouts + other is the wallet balance');

set local role authenticated;
set local request.jwt.claims = '{"sub": "d1d1d1d1-0000-0000-0000-0000000d1002"}';
select public.reject_payout((select id from public.payouts where user_id = '00000000-0000-0000-0000-0000000d1101'), 'test');
reset role;
select is(
  (select payouts_kobo from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1101')), 0::bigint,
  'a rejected payout is no longer counted');
select is(
  (select earned_kobo - fee_kobo - payouts_kobo + other_kobo
     from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1101')),
  public.wallet_balance('00000000-0000-0000-0000-0000000d1101', 'creator_wallet'),
  'and the parts still add up to the balance');


-- Hypes ---------------------------------------------------------------------------------------
-- Kemi: one Hype cleared (₦950), one released early (₦950 less 3% = ₦921.50),
-- two held (₦1,900 and ₦475). Then she spends ₦1,800 and the cleared one is
-- reversed: ₦71.50 comes from her wallet and ₦878.50 becomes debt.
insert into public.influencer_profiles (user_id, display_name, state, city, slug) values
  ('00000000-0000-0000-0000-0000000d1102', 'Kemi', 'Lagos', 'Yaba', 'kemi-summary');
update public.influencer_profiles set hub_published = true, hype_enabled = true
 where user_id = '00000000-0000-0000-0000-0000000d1102';
create function pg_temp.hype(amount bigint, paid timestamptz) returns text language plpgsql as $f$
declare
  s jsonb := public.start_hype('00000000-0000-0000-0000-0000000d1102', amount, 'Fan', false, null, 'fan@example.com');
begin
  perform public.record_hype_payment(s ->> 'reference', 'evt-' || (s ->> 'reference'), (s ->> 'totalKobo')::bigint,
                                     'NGN', 0, paid, '{}');
  return s ->> 'reference';
end;
$f$;
select set_config('test.cleared', pg_temp.hype(100000, now() - interval '8 days'), true);
select public.clear_due_hypes('00000000-0000-0000-0000-0000000d1102');
select pg_temp.hype(100000, now());
set local role authenticated;
set local request.jwt.claims = '{"sub": "d1d1d1d1-0000-0000-0000-0000000d1102"}';
select public.release_held_hypes_early(95000);
reset role;
select pg_temp.hype(200000, now() - interval '1 day');
select pg_temp.hype(50000, now() - interval '2 days');
select results_eq(
  $$ select hypes_kobo, held_kobo, debt_kobo, next_clear_at
       from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1102') $$,
  $$ values (187150::bigint, 237500::bigint, 0::bigint,
             (select min(clears_at) from public.hypes where creator_id = '00000000-0000-0000-0000-0000000d1102'
                and status = 'held')) $$,
  'Hypes in the wallet ₦1,871.50, ₦2,375 held, nothing owed, and when the next one clears');
select is((select next_clear_at from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1102')),
  (select now() + interval '5 days'), 'the next to clear is the one paid two days ago');

select public.post_ledger_group('correction', null, 'test fixture: spent', null, null, null, null, null,
  jsonb_build_array(jsonb_build_object('account', 'creator_wallet', 'owner', '00000000-0000-0000-0000-0000000d1102', 'amount', 180000),
                    jsonb_build_object('account', 'paystack', 'amount', -180000)));
select public.reverse_hype(current_setting('test.cleared'), 'dispute:summary:resolve', 101700, 0);
select results_eq(
  $$ select hypes_kobo, other_kobo, held_kobo, debt_kobo
       from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1102') $$,
  $$ values (180000::bigint, -180000::bigint, 237500::bigint, 87850::bigint) $$,
  'a reversal takes what the wallet had from the Hypes figure and leaves ₦878.50 owed');
select is(
  (select earned_kobo - fee_kobo - payouts_kobo + hypes_kobo + other_kobo
     from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1102')),
  public.wallet_balance('00000000-0000-0000-0000-0000000d1102', 'creator_wallet'),
  'earned − fee − payouts + Hypes + other is still the wallet balance');
select is((select held_kobo from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1102')),
  public.wallet_balance('00000000-0000-0000-0000-0000000d1102', 'creator_wallet_held'),
  'held is the held balance');
select is((select debt_kobo from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1102')),
  public.wallet_balance('00000000-0000-0000-0000-0000000d1102', 'creator_debt'),
  'owed is the debt balance');
select is(
  (select earned_kobo - fee_kobo - payouts_kobo + hypes_kobo + other_kobo
     from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1101')),
  public.wallet_balance('00000000-0000-0000-0000-0000000d1101', 'creator_wallet'),
  'and Chidi, who has no Hypes, still adds up');
select results_eq(
  $$ select hypes_kobo, held_kobo, debt_kobo, next_clear_at
       from public.creator_wallet_summary('00000000-0000-0000-0000-0000000d1101') $$,
  $$ values (0::bigint, 0::bigint, 0::bigint, null::timestamptz) $$,
  'with all-zero Hype figures');

-- Only the server reads it.
select ok(not has_function_privilege('authenticated', 'public.creator_wallet_summary(uuid)', 'execute'),
  'a signed-in person cannot call it');
select ok(not has_function_privilege('anon', 'public.creator_wallet_summary(uuid)', 'execute'),
  'nor can anon');
select ok(has_function_privilege('service_role', 'public.creator_wallet_summary(uuid)', 'execute'),
  'the server can');
select ok(pg_get_functiondef('public.creator_wallet_summary(uuid)'::regprocedure) ~ 'search_path',
  'it pins its search path');

select * from finish();
rollback;
