-- Proves a Hype's receipt is claimed once, only after payment (migration
-- 20261207100900_hype_receipt). Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000e0001', 'eeeeeeee-0000-0000-0000-000000000001', 'gbemi-receipt@example.com', 'influencer');
insert into public.influencer_profiles (user_id, display_name, state, city, slug) values
  ('00000000-0000-0000-0000-0000000e0001', 'Gbemi Bakes', 'Lagos', 'Surulere', 'gbemi-bakes');
update public.influencer_profiles set hub_published = true, hype_enabled = true
 where user_id = '00000000-0000-0000-0000-0000000e0001';

set local role service_role;
select set_config('test.paid', public.start_hype('00000000-0000-0000-0000-0000000e0001', 100000, 'Bola', false, null,
  'bola@example.com') ->> 'reference', true);
select set_config('test.unpaid', public.start_hype('00000000-0000-0000-0000-0000000e0001', 100000, 'Bola', false, null,
  'bola@example.com') ->> 'reference', true);
select public.record_hype_payment(current_setting('test.paid'), 'evt-receipt-1', 101700, 'NGN', 1524, now(), '{}');

select is(public.claim_hype_receipt(current_setting('test.paid')) - 'paidAt',
  jsonb_build_object('email', 'bola@example.com', 'creatorName', 'Gbemi Bakes', 'handle', 'gbemi-bakes',
                     'supporterName', 'Bola', 'amountKobo', 100000, 'chargeKobo', 1700, 'totalKobo', 101700,
                     'reference', current_setting('test.paid')),
  'a paid Hype''s receipt is claimed with what it needs');
select is(public.claim_hype_receipt(current_setting('test.paid')), null, 'and only once');
select is(public.claim_hype_receipt(current_setting('test.unpaid')), null, 'an unpaid Hype has no receipt');
select is(public.claim_hype_receipt('pit_hy_00000000000000000000000000000000'), null, 'nor an unknown one');
select is(public.hype_creator(current_setting('test.unpaid')),
  '{"displayName": "Gbemi Bakes", "handle": "gbemi-bakes"}'::jsonb, 'the return page can name the creator');
select is(public.hype_creator('pit_hy_00000000000000000000000000000000'), null, 'and nothing for an unknown reference');
reset role;

set local role authenticated;
select throws_ok($$ select public.claim_hype_receipt('x') $$, '42501', null, 'signed-in people can''t claim receipts');
set local role anon;
select throws_ok($$ select public.claim_hype_receipt('x') $$, '42501', null, 'nor visitors');

select * from finish();
rollback;
