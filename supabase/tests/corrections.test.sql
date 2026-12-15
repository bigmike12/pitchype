-- Proves the money correction tool (20261215100100_ledger_corrections.sql):
-- only an admin posts a correction, with a reason of 10 to 500 characters and
-- an outside reference; a paid payout is reversed once, the creator gets the
-- whole gross debit back and any part of it Paystack did not return becomes
-- Pitchype's cost; a business wallet is paid out by hand only up to its
-- balance and an outside reference backs one payout only; every correction is
-- one balanced ledger group plus one append-only record; the people told are
-- the creator and the business; nobody but an admin reads or writes them.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(55);

-- Ada is a business, Efe an admin, Chidi, Dayo and Funmi creators.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000cf001', 'cfcfcfcf-0000-0000-0000-0000000cf001', 'ada.corr@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000cf002', 'cfcfcfcf-0000-0000-0000-0000000cf002', 'efe.corr@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000cf101', 'cfcfcfcf-0000-0000-0000-0000000cf101', 'chidi.corr@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cf102', 'cfcfcfcf-0000-0000-0000-0000000cf102', 'dayo.corr@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cf103', 'cfcfcfcf-0000-0000-0000-0000000cf103', 'funmi.corr@example.com', 'influencer');

-- The people made above count as verified and screened (identity gates are not
-- what this file is about).
insert into public.identity_checks (user_id, kind, status, reference, legal_name_entered, legal_name_on_record,
                                    id_last3, id_fingerprint, counted, decided_at)
select u.id, case u.role when 'influencer' then 'creator_nin' else 'owner_nin' end, 'verified',
       'pit_id_fx_' || replace(u.id::text, '-', ''), 'Fixture Person', 'FIXTURE PERSON', '000',
       'v1:fx-' || u.id::text, true, now()
  from public.users u
 where u.created_at = now() and u.role in ('influencer', 'business')
   and not exists (select 1 from public.identity_checks c where c.user_id = u.id);
insert into public.screenings (user_id, subject, trigger, status)
select u.id, 'person', 'admin', 'clear'
  from public.users u
 where u.created_at = now() and u.role = 'influencer'
   and not exists (select 1 from public.screenings s where s.user_id = u.id);

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000cf001', 'Ada Corrections Kitchen', 'Ada Obi', 'Lagos', 'Ikeja');

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at) values
  ('cf000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000cf001', 'open', 'Corrections test',
   'A brief that is long enough for the checks.', 5000000, 10, public.lagos_today() + 10, public.lagos_today() + 20, now(), now());

insert into public.applications (id, campaign_id, creator_id, status)
select ('cf000000-0000-0000-0000-0000000a000' || n)::uuid, 'cf000000-0000-0000-0000-000000000001',
       ('00000000-0000-0000-0000-0000000cf10' || n)::uuid, 'approved'
  from generate_series(1, 3) n;

insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by)
select ('cf000000-0000-0000-0000-0000000e000' || n)::uuid, ('cf000000-0000-0000-0000-0000000a000' || n)::uuid,
       'cf000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000cf001',
       ('00000000-0000-0000-0000-0000000cf10' || n)::uuid, 5000000, now() + interval '48 hours'
  from generate_series(1, 3) n;

-- Fund each hire by card; release hires 1 and 2 in full (creators get ₦47,500
-- each) and refund hire 3 in full (the business wallet gets ₦50,000).
do $$
declare
  n integer;
  started jsonb;
begin
  for n in 1..3 loop
    perform set_config('request.jwt.claims', '{"sub": "cfcfcfcf-0000-0000-0000-0000000cf001"}', true);
    started := public.start_payment(('cf000000-0000-0000-0000-0000000e000' || n)::uuid, true);
    perform set_config('request.jwt.claims', '', true);
    perform public.record_card_payment(started ->> 'reference', (started ->> 'card_amount_kobo')::bigint,
      95406, 'evt-corr-fund-' || n, '{}');
    perform public.settle_engagement_internal(('cf000000-0000-0000-0000-0000000e000' || n)::uuid,
      case when n = 3 then 'refund' else 'release' end, null, 'setup', '00000000-0000-0000-0000-0000000cf002');
  end loop;
end;
$$;

select public.save_bank_account_for('00000000-0000-0000-0000-0000000cf101', '058', 'GTBank', '1234', 'CHIDI OKAFOR', 'RCP_c1');
select public.save_bank_account_for('00000000-0000-0000-0000-0000000cf102', '044', 'Access Bank', '5678', 'DAYO ADE', 'RCP_d1');

-- Chidi and Dayo each ask for their whole ₦47,500; the admin approves; Paystack
-- confirms both transfers. Funmi's wallet stays untouched.
do $$
declare
  who text;
  pid uuid;
  ref text;
begin
  foreach who in array array['cfcfcfcf-0000-0000-0000-0000000cf101', 'cfcfcfcf-0000-0000-0000-0000000cf102'] loop
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', format('{"sub": "%s"}', who), true);
    pid := public.request_payout(4750000);
    perform set_config('request.jwt.claims', '{"sub": "cfcfcfcf-0000-0000-0000-0000000cf002"}', true);
    perform public.approve_payout(pid);
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claims', '', true);
    select reference into ref from public.payouts where id = pid;
    perform public.finish_payout(ref, 'paid', 'evt-corr-paid-' || ref, '{}');
  end loop;
end;
$$;
reset role;

select is((select count(*)::int from public.payouts where status = 'paid'
            and user_id in ('00000000-0000-0000-0000-0000000cf101', '00000000-0000-0000-0000-0000000cf102')),
  2, 'both payouts are paid');
select is(public.wallet_balance('00000000-0000-0000-0000-0000000cf101', 'creator_wallet'), 0::bigint,
  'Chidi''s wallet is empty after his payout');
select is(public.wallet_balance('00000000-0000-0000-0000-0000000cf001', 'business_wallet'), 5000000::bigint,
  'Ada''s wallet holds the ₦50,000 refund');

create temp table fx as
select (select id from public.payouts where user_id = '00000000-0000-0000-0000-0000000cf101') as chidi_payout,
       (select id from public.payouts where user_id = '00000000-0000-0000-0000-0000000cf102') as dayo_payout;
grant select on fx to authenticated, service_role;

-- Who may call them ----------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cfcfcfcf-0000-0000-0000-0000000cf101"}'; -- Chidi, a creator
select throws_ok($$ select public.reverse_paid_payout((select chidi_payout from fx), 4750000, 'PSK-REV-1', 'Paystack reversed it') $$,
  'P0001', 'not_allowed', 'a creator cannot reverse a payout, not even his own');
select throws_ok($$ select public.pay_out_business_wallet('00000000-0000-0000-0000-0000000cf001', 100000, 'BANK-1', 'Paid by hand today') $$,
  'P0001', 'not_allowed', 'a creator cannot pay out a business wallet');
select throws_ok($$ select public.admin_ledger_corrections(10, 0) $$, 'P0001', 'not_allowed', 'nor read the list');
select throws_ok($$ select public.admin_business_wallets() $$, 'P0001', 'not_allowed', 'nor the wallets list');
set local request.jwt.claims = '{"sub": "cfcfcfcf-0000-0000-0000-0000000cf001"}'; -- Ada, a business
select throws_ok($$ select public.pay_out_business_wallet('00000000-0000-0000-0000-0000000cf001', 100000, 'BANK-1', 'Paid by hand today') $$,
  'P0001', 'not_allowed', 'a business cannot pay out its own wallet');
reset role;
set local role anon;
select throws_ok($$ select public.reverse_paid_payout(gen_random_uuid(), 1, 'REF-1', 'a long enough reason') $$,
  '42501', null, 'a visitor cannot call it at all');
reset role;
set local role service_role;
select throws_ok($$ select public.pay_out_business_wallet('00000000-0000-0000-0000-0000000cf001', 100000, 'BANK-1', 'Paid by hand today') $$,
  'P0001', 'not_allowed', 'the server key can reach it but is no signed-in admin, so it is refused');
reset role;

-- Reversing a paid payout: what is refused ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cfcfcfcf-0000-0000-0000-0000000cf002"}'; -- Efe, the admin
select throws_ok($$ select public.reverse_paid_payout((select chidi_payout from fx), 4750000, 'PSK-REV-1', 'too short') $$,
  'P0001', 'correction_reason_invalid', 'a reason under 10 characters is refused');
select throws_ok($$ select public.reverse_paid_payout((select chidi_payout from fx), 4750000, 'PSK-REV-1', repeat('x', 501)) $$,
  'P0001', 'correction_reason_invalid', 'a reason over 500 characters is refused');
select throws_ok($$ select public.reverse_paid_payout((select chidi_payout from fx), 4750000, 'ab', 'Paystack reversed it') $$,
  'P0001', 'correction_reference_invalid', 'a reference under 3 characters is refused');
select throws_ok($$ select public.reverse_paid_payout((select chidi_payout from fx), 4750000, null, 'Paystack reversed it') $$,
  'P0001', 'correction_reference_invalid', 'a missing reference is refused');
select throws_ok($$ select public.reverse_paid_payout(gen_random_uuid(), 4750000, 'PSK-REV-1', 'Paystack reversed it') $$,
  'P0001', 'no_such_payout', 'an unknown payout is refused');
select throws_ok($$ select public.reverse_paid_payout((select chidi_payout from fx), 4742499, 'PSK-REV-1', 'Paystack reversed it') $$,
  'P0001', 'correction_amount_invalid', 'less than the net sent (₦47,500 − ₦75 fee) is refused');
select throws_ok($$ select public.reverse_paid_payout((select chidi_payout from fx), 4750001, 'PSK-REV-1', 'Paystack reversed it') $$,
  'P0001', 'correction_amount_invalid', 'more than the gross is refused');
select throws_ok($$ select public.reverse_paid_payout((select chidi_payout from fx), null, 'PSK-REV-1', 'Paystack reversed it') $$,
  'P0001', 'correction_amount_invalid', 'no amount is refused');
reset role;
select is((select count(*)::int from public.ledger_corrections where user_id in ('00000000-0000-0000-0000-0000000cf001', '00000000-0000-0000-0000-0000000cf101', '00000000-0000-0000-0000-0000000cf102')), 0, 'nothing was recorded by any refusal');

-- Reversing a paid payout: the whole amount comes back --------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cfcfcfcf-0000-0000-0000-0000000cf002"}';
select lives_ok($$ select public.reverse_paid_payout((select chidi_payout from fx), 4750000, 'PSK-REV-1', 'Paystack reversed the transfer') $$,
  'Efe reverses Chidi''s payout, Paystack returning the full amount');
reset role;
select is(public.wallet_balance('00000000-0000-0000-0000-0000000cf101', 'creator_wallet'), 4750000::bigint,
  'Chidi has his ₦47,500 back');
select is((select status from public.payouts where id = (select chidi_payout from fx)), 'paid',
  'the payout row itself is untouched');
select is((select array_agg(account || ':' || amount_kobo order by account) from public.ledger_entries
            where event_type = 'correction' and payout_id = (select chidi_payout from fx)),
  array['creator_wallet:-4750000', 'paystack:4750000'], 'the group moves cash back and the wallet up, nothing else');
select is((select sum(amount_kobo)::int from public.ledger_entries where event_type = 'correction'
            and payout_id = (select chidi_payout from fx)), 0, 'and it balances');
select is((select array[kind, amount_kobo::text, cash_kobo::text, reference, created_by::text]
             from public.ledger_corrections where payout_id = (select chidi_payout from fx)),
  array['payout_reversed', '4750000', '4750000', 'PSK-REV-1', '00000000-0000-0000-0000-0000000cf002'],
  'the record names the amounts, the outside reference and the admin');
select is((select reason from public.ledger_entries where event_type = 'correction'
            and payout_id = (select chidi_payout from fx) and account = 'paystack'),
  'Paystack reversed the transfer', 'the ledger rows carry the reason too');
select is((select count(*)::int from public.notifications where user_id = '00000000-0000-0000-0000-0000000cf101'
            and kind = 'payout_reversed'), 1, 'Chidi is told');

set local role authenticated;
set local request.jwt.claims = '{"sub": "cfcfcfcf-0000-0000-0000-0000000cf002"}';
select throws_ok($$ select public.reverse_paid_payout((select chidi_payout from fx), 4750000, 'PSK-REV-2', 'Paystack reversed it again') $$,
  'P0001', 'payout_already_reversed', 'the same payout cannot be reversed twice');
select throws_ok($$ select public.reverse_paid_payout((select dayo_payout from fx), 4750000, 'psk-rev-1', 'Paystack reversed it') $$,
  'P0001', 'correction_reference_used', 'nor can a reference back two reversals, whatever its case');
reset role;
select is(public.wallet_balance('00000000-0000-0000-0000-0000000cf101', 'creator_wallet'), 4750000::bigint,
  'Chidi was credited once');

-- Paystack kept its transfer fee ------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cfcfcfcf-0000-0000-0000-0000000cf002"}';
select lives_ok($$ select public.reverse_paid_payout((select dayo_payout from fx), 4742500, 'PSK-REV-3', 'Reversed, Paystack kept the fee') $$,
  'Efe reverses Dayo''s payout, Paystack returning only the net');
reset role;
select is(public.wallet_balance('00000000-0000-0000-0000-0000000cf102', 'creator_wallet'), 4750000::bigint,
  'Dayo still gets the whole ₦47,500: he never received it');
select is((select array_agg(account || ':' || amount_kobo order by account) from public.ledger_entries
            where event_type = 'correction' and payout_id = (select dayo_payout from fx)),
  array['creator_wallet:-4750000', 'paystack:4742500', 'paystack_fees:7500'],
  'the fee Paystack kept is Pitchype''s cost');
select is((select sum(amount_kobo)::int from public.ledger_entries where event_type = 'correction'
            and payout_id = (select dayo_payout from fx)), 0, 'that group balances too');

-- Paying a business wallet out by hand ----------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cfcfcfcf-0000-0000-0000-0000000cf002"}';
select throws_ok($$ select public.pay_out_business_wallet('00000000-0000-0000-0000-0000000cf001', 2000000, 'BANK-1', 'short') $$,
  'P0001', 'correction_reason_invalid', 'a short reason is refused');
select throws_ok($$ select public.pay_out_business_wallet('00000000-0000-0000-0000-0000000cf001', 2000000, ' ', 'Sent to the business by hand') $$,
  'P0001', 'correction_reference_invalid', 'a blank reference is refused');
select throws_ok($$ select public.pay_out_business_wallet('00000000-0000-0000-0000-0000000cf001', 0, 'BANK-1', 'Sent to the business by hand') $$,
  'P0001', 'correction_amount_invalid', 'zero is refused');
select throws_ok($$ select public.pay_out_business_wallet('00000000-0000-0000-0000-0000000cf001', -5, 'BANK-1', 'Sent to the business by hand') $$,
  'P0001', 'correction_amount_invalid', 'a negative amount is refused');
select throws_ok($$ select public.pay_out_business_wallet('00000000-0000-0000-0000-0000000cf101', 100, 'BANK-1', 'Sent to the business by hand') $$,
  'P0001', 'no_such_business', 'a creator is not a business');
select throws_ok($$ select public.pay_out_business_wallet('00000000-0000-0000-0000-0000000cf001', 5000001, 'BANK-1', 'Sent to the business by hand') $$,
  'P0001', 'correction_not_enough_balance', 'more than the wallet holds is refused');
select lives_ok($$ select public.pay_out_business_wallet('00000000-0000-0000-0000-0000000cf001', 2000000, 'BANK-1', 'Sent to the business by hand') $$,
  'Efe pays ₦20,000 of Ada''s wallet out');
select throws_ok($$ select public.pay_out_business_wallet('00000000-0000-0000-0000-0000000cf001', 1000000, 'bank-1', 'Sent to the business by hand') $$,
  'P0001', 'correction_reference_used', 'the same reference cannot back a second payout');
select throws_ok($$ select public.pay_out_business_wallet('00000000-0000-0000-0000-0000000cf001', 3000001, 'BANK-2', 'Sent to the business by hand') $$,
  'P0001', 'correction_not_enough_balance', 'and the wallet now holds ₦30,000, no more');
select lives_ok($$ select public.pay_out_business_wallet('00000000-0000-0000-0000-0000000cf001', 3000000, 'BANK-2', 'Sent the rest by hand') $$,
  'the rest can go');
reset role;
select is(public.wallet_balance('00000000-0000-0000-0000-0000000cf001', 'business_wallet'), 0::bigint,
  'Ada''s wallet is empty, never negative');
select is((select array_agg(account || ':' || amount_kobo order by account) from public.ledger_entries
            where event_type = 'correction' and paystack_reference = 'BANK-1'),
  array['business_wallet:2000000', 'paystack:-2000000'], 'the wallet goes down and cash goes out');
select is((select count(*)::int from public.notifications where user_id = '00000000-0000-0000-0000-0000000cf001'
            and kind = 'wallet_paid_out'), 2, 'Ada is told about each payout');

-- The record is append-only and private -------------------------------------------------------------
select throws_ok($$ update public.ledger_corrections set reason = 'edited after the fact' $$,
  'P0001', 'corrections_append_only', 'a correction cannot be edited');
select throws_ok($$ delete from public.ledger_corrections $$,
  'P0001', 'corrections_append_only', 'or deleted');
set local role authenticated;
set local request.jwt.claims = '{"sub": "cfcfcfcf-0000-0000-0000-0000000cf101"}';
select is((select count(*)::int from public.ledger_corrections), 0, 'a creator reads no corrections');
select throws_ok($$ insert into public.ledger_corrections (kind, user_id, amount_kobo, cash_kobo, reference, reason, group_id, created_by)
                    values ('business_wallet_paid_out', '00000000-0000-0000-0000-0000000cf001', 1, 1, 'REF-X', 'a long enough reason', gen_random_uuid(),
                            '00000000-0000-0000-0000-0000000cf101') $$,
  '42501', null, 'and cannot write one');
set local request.jwt.claims = '{"sub": "cfcfcfcf-0000-0000-0000-0000000cf002"}';
select is((select count(*)::int from public.ledger_corrections where user_id in ('00000000-0000-0000-0000-0000000cf001', '00000000-0000-0000-0000-0000000cf101', '00000000-0000-0000-0000-0000000cf102')), 4, 'the admin reads all four');
select is((select count(*)::int from jsonb_array_elements(public.admin_ledger_corrections(500, 0)) e where e ->> 'userId' in ('00000000-0000-0000-0000-0000000cf001', '00000000-0000-0000-0000-0000000cf101', '00000000-0000-0000-0000-0000000cf102')), 4, 'and the list function gives the same four');
select is((select count(*)::int from jsonb_array_elements(public.admin_business_wallets()) w
            where w ->> 'id' = '00000000-0000-0000-0000-0000000cf001'), 0, 'Ada has no balance left to pay out');
reset role;

-- The books -------------------------------------------------------------------------------------------
select is((select coalesce(sum(amount_kobo), 0)::int from public.ledger_entries), 0, 'the whole ledger still sums to zero');

select * from finish();
rollback;
