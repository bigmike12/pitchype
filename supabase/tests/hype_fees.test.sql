-- Proves the database's Hype maths equals src/lib/fees.ts (migration
-- 20261207100600_hype_fee_config). The expected kobo come from hypeCharge().
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

select is(public.hype_charge(50000, public.current_fee_config()), 900::bigint, '₦500 → ₦9');
select is(public.hype_charge(100000, public.current_fee_config()), 1700::bigint, '₦1,000 → ₦17');
select is(public.hype_charge(240000, public.current_fee_config()), 4000::bigint, '₦2,400 → ₦40 (no flat part)');
select is(public.hype_charge(250000, public.current_fee_config()), 15100::bigint, '₦2,500 → ₦151 (the ₦100 starts)');
select is(public.hype_charge(1000000, public.current_fee_config()), 27400::bigint, '₦10,000 → ₦274');
select is(public.hype_charge(20000000, public.current_fee_config()), 215000::bigint, '₦200,000 → ₦2,150 (the cap)');
select is(public.hype_charge(50000000, public.current_fee_config()), 215000::bigint, '₦500,000 → ₦2,150');

select results_eq(
  $$ select charge_kobo, fee_kobo, net_kobo, total_kobo
       from public.hype_amounts(50000, public.current_fee_config()) $$,
  $$ values (900::bigint, 2500::bigint, 47500::bigint, 50900::bigint) $$,
  '₦500: fee ₦25, creator ₦475, fan pays ₦509');
select results_eq(
  $$ select fee_kobo, net_kobo from public.hype_amounts(100000, public.current_fee_config()) $$,
  $$ values (5000::bigint, 95000::bigint) $$,
  '₦1,000: fee ₦50, creator ₦950');

select throws_ok($$ select public.hype_amounts(49900, public.current_fee_config()) $$,
  '22023', 'hype_amount_invalid', 'under ₦500 is refused');
select throws_ok($$ select public.hype_amounts(50000100, public.current_fee_config()) $$,
  '22023', 'hype_amount_invalid', 'over ₦500,000 is refused');
select throws_ok($$ select public.hype_amounts(50050, public.current_fee_config()) $$,
  '22023', 'hype_amount_invalid', 'part of a naira is refused');

select is((public.current_fee_config()).hype_hold_days, 7, 'Hypes are held 7 days');
select throws_ok($$ insert into public.fee_config (business_fee_bps, creator_fee_bps, min_fee_kobo, min_payout_kobo,
                     transfer_fee_tiers, transfer_stamp_duty_kobo, transfer_stamp_duty_from_kobo, paystack_rate,
                     hype_min_kobo, hype_max_kobo)
                   select business_fee_bps, creator_fee_bps, min_fee_kobo, min_payout_kobo, transfer_fee_tiers,
                          transfer_stamp_duty_kobo, transfer_stamp_duty_from_kobo, paystack_rate, 100000, 50000
                     from public.current_fee_config() $$,
  '23514', null, 'a largest Hype under the smallest is refused');

select * from finish();
rollback;
