-- Proves the Hype notifications (migrations 20261207101200 and
-- 20261207101300): one hype_received per held Hype, never carrying the fan's
-- email; hype_reversed with what was taken and owed; hype_debt_cleared when
-- debt reaches zero; and the email_hypes switch.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(19);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000f1001', 'f1f1f1f1-0000-0000-0000-000000000001', 'nana-notify@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000f1002', 'f1f1f1f1-0000-0000-0000-000000000002', 'obi-notify@example.com', 'influencer');
insert into public.influencer_profiles (user_id, display_name, state, city, slug)
select u.id, initcap(split_part(u.email, '-', 1)), 'Lagos', 'Yaba', split_part(u.email, '@', 1)
  from public.users u where u.email like '%-notify@example.com';
update public.influencer_profiles set hub_published = true, hype_enabled = true
 where user_id::text like '00000000-0000-0000-0000-0000000f100%';

create function pg_temp.start(creator uuid, amount bigint, name text) returns jsonb language sql as $$
  select public.start_hype(creator, amount, name, name is null, 'Great work!', 'fan.notify@example.com')
$$;
create function pg_temp.pay(s jsonb, paid timestamptz) returns text language sql as $$
  select public.record_hype_payment(s ->> 'reference', 'evt-' || (s ->> 'reference'),
    (s ->> 'totalKobo')::bigint, 'NGN', 0, paid, '{}')
$$;
create function pg_temp.notes(creator uuid, what text) returns bigint language sql as $$
  select count(*) from public.notifications where user_id = creator and kind::text = what
$$;

-- Received ----------------------------------------------------------------------------------------
select set_config('test.named', pg_temp.start('00000000-0000-0000-0000-0000000f1001', 100000, 'Ada')::text, true);
select is(pg_temp.notes('00000000-0000-0000-0000-0000000f1001', 'hype_received'), 0::bigint,
  'starting a Hype tells nobody');
select is(pg_temp.pay(current_setting('test.named')::jsonb, timestamptz '2026-12-02 10:00+01'), 'held', 'the Hype is paid');
select is(pg_temp.notes('00000000-0000-0000-0000-0000000f1001', 'hype_received'), 1::bigint,
  'a held Hype tells the creator once');
select is(
  (select data from public.notifications where user_id = '00000000-0000-0000-0000-0000000f1001' and kind = 'hype_received'),
  jsonb_build_object('hypeId', current_setting('test.named')::jsonb ->> 'id', 'supporterName', 'Ada',
                     'amountKobo', 100000, 'netKobo', 95000, 'clearsAt', timestamptz '2026-12-09 10:00+01',
                     'message', 'Great work!'),
  'with the name, the amount, the creator''s share, when it clears and the message');
select ok((select data::text not like '%@%' from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000f1001' and kind = 'hype_received'),
  'and never the fan''s email');
select is(public.record_hype_payment(current_setting('test.named')::jsonb ->> 'reference', 'evt-again', 101700, 'NGN', 0,
                                     now(), '{}'), 'duplicate', 'a repeated payment is a duplicate');
select is(pg_temp.notes('00000000-0000-0000-0000-0000000f1001', 'hype_received'), 1::bigint,
  'and tells nobody again');

select pg_temp.pay(pg_temp.start('00000000-0000-0000-0000-0000000f1001', 50000, null), now());
select is((select data -> 'supporterName' from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000f1001' and kind = 'hype_received'
              and (data ->> 'amountKobo')::bigint = 50000), 'null'::jsonb,
  'an anonymous Hype has no name');

-- Reversed ----------------------------------------------------------------------------------------
select set_config('test.obi', pg_temp.start('00000000-0000-0000-0000-0000000f1002', 100000, 'Bola')::text, true);
select pg_temp.pay(current_setting('test.obi')::jsonb, now() - interval '8 days');
select public.clear_due_hypes('00000000-0000-0000-0000-0000000f1002');
-- Obi spends ₦650 of it, so the reversal takes ₦300 and leaves ₦650 owed.
select public.post_ledger_group('correction', null, 'test fixture: spent', null, null, null, null, null,
  jsonb_build_array(jsonb_build_object('account', 'creator_wallet', 'owner', '00000000-0000-0000-0000-0000000f1002', 'amount', 65000),
                    jsonb_build_object('account', 'paystack', 'amount', -65000)));
select public.reverse_hype(current_setting('test.obi')::jsonb ->> 'reference', 'dispute:41:resolve', 101700, 0);
select is(pg_temp.notes('00000000-0000-0000-0000-0000000f1002', 'hype_reversed'), 1::bigint,
  'a reversed Hype tells the creator');
select is(
  (select data from public.notifications where user_id = '00000000-0000-0000-0000-0000000f1002' and kind = 'hype_reversed'),
  jsonb_build_object('hypeId', current_setting('test.obi')::jsonb ->> 'id', 'amountKobo', 100000,
                     'takenKobo', 30000, 'debtKobo', 65000),
  'with the Hype''s amount, what came out of their balance and what they now owe');

-- Debt cleared ------------------------------------------------------------------------------------
select public.post_ledger_group('correction', null, 'test fixture: earned', null, null, null, null, null,
  jsonb_build_array(jsonb_build_object('account', 'creator_wallet', 'owner', '00000000-0000-0000-0000-0000000f1002', 'amount', -30000),
                    jsonb_build_object('account', 'paystack', 'amount', 30000)));
set local role authenticated;
set local request.jwt.claims = '{"sub": "f1f1f1f1-0000-0000-0000-000000000002"}'; -- Obi
select public.pay_creator_debt();
reset role;
select is(pg_temp.notes('00000000-0000-0000-0000-0000000f1002', 'hype_debt_cleared'), 0::bigint,
  'paying part of the debt says nothing');
select pg_temp.pay(pg_temp.start('00000000-0000-0000-0000-0000000f1002', 100000, 'Bola'), now() - interval '8 days');
select public.clear_due_hypes('00000000-0000-0000-0000-0000000f1002');
select is(public.wallet_balance('00000000-0000-0000-0000-0000000f1002', 'creator_debt'), 0::bigint,
  'a cleared Hype pays off the last ₦350');
select is(pg_temp.notes('00000000-0000-0000-0000-0000000f1002', 'hype_debt_cleared'), 1::bigint,
  'and the creator hears they''re all clear');
select is((select data from public.notifications where user_id = '00000000-0000-0000-0000-0000000f1002'
             and kind = 'hype_debt_cleared'), '{}'::jsonb, 'with no facts to carry');

-- The email switch --------------------------------------------------------------------------------
select col_default_is('public', 'notification_preferences', 'email_hypes', 'true', 'Hype email is on by default');
set local role authenticated;
set local request.jwt.claims = '{"sub": "f1f1f1f1-0000-0000-0000-000000000001"}'; -- Nana
select lives_ok($$ select public.save_email_preferences(true, true, false, false) $$, 'a creator can switch Hype email off');
select lives_ok($$ select public.save_email_preferences(true, true, false) $$,
  'saving the three older switches still works');
reset role;

update public.notifications set email_due_at = now() - interval '1 minute'
 where user_id in ('00000000-0000-0000-0000-0000000f1001', '00000000-0000-0000-0000-0000000f1002');
set local role authenticated;
set local request.jwt.claims = '{"sub": "f1f1f1f1-0000-0000-0000-000000000001"}'; -- Nana
select public.save_email_preferences(true, true, false, false);
reset role;
set local role service_role;
create temp table claimed as select * from public.claim_due_emails(100);
reset role;
select is((select bool_and(not email_hypes) from claimed where email = 'nana-notify@example.com'), true,
  'claim_due_emails hands the switch to the sender for Nana''s Hypes');
select is((select bool_and(email_hypes) from claimed where email = 'obi-notify@example.com'), true,
  'and someone with no saved choice has it on');

select * from finish();
rollback;
