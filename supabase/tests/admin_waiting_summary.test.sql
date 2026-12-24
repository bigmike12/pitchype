-- Proves the rules from the admin_waiting_summary migration: the counts hold
-- only what is waiting on an admin (campaigns and verification requests after
-- 24 hours, everything else at once), a failed job step can raise an alert and
-- only one stays open for it, and only the server can read the counts. The
-- local database may hold other people's data, so each count is checked as the
-- change the fixture made. Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

-- Before the fixture ------------------------------------------------------------
create temp table waiting_before on commit drop as select * from public.admin_waiting_summary();
grant select on waiting_before to service_role;

select results_eq(
  $$ select queue from public.admin_waiting_summary() $$,
  $$ values ('campaigns'), ('verification'), ('reports'), ('disputes'), ('appeals'), ('payouts'), ('alerts') $$,
  'every queue has a row, in a fixed order, even with nothing in it');
select is((select count(*)::integer from waiting_before where (waiting = 0) <> (oldest is null)), 0,
  'a queue has an oldest time exactly when something is waiting in it');

-- Setup, as the database owner ----------------------------------------------------
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000ac001', 'acacacac-0000-0000-0000-0000000ac001', 'ada.sum@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ac011', 'acacacac-0000-0000-0000-0000000ac011', 'bayo.sum@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ac012', 'acacacac-0000-0000-0000-0000000ac012', 'bola.sum@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ac021', 'acacacac-0000-0000-0000-0000000ac021', 'efe.sum@example.com', 'admin');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000ac001', 'Ada Summary Kitchen', 'Ada Obi', 'Lagos', 'Ikeja');
insert into public.influencer_profiles (user_id, display_name, state, city, slug) values
  ('00000000-0000-0000-0000-0000000ac011', 'Bayo Summary', 'Oyo', 'Ibadan', 'bayo-summary'),
  ('00000000-0000-0000-0000-0000000ac012', 'Bola Summary', 'Oyo', 'Ibadan', 'bola-summary');

-- Campaigns: waiting 30 hours and 2 hours, one with no submitted_at made 48
-- hours ago, and an open one (not waiting) that the hires hang off.
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at, created_at)
select ('ac000000-0000-0000-0000-00000000c00' || n)::uuid, '00000000-0000-0000-0000-0000000ac001',
       s::public.campaign_status, 'Summary ' || n, 'A brief that is long enough for the checks.', 5000000, 5,
       public.lagos_today() + 10, public.lagos_today() + 20, p, sub, c
  from (values
    (1, 'pending_review', null::timestamptz, now() - interval '30 hours', now() - interval '31 hours'),
    (2, 'pending_review', null, now() - interval '2 hours', now() - interval '3 hours'),
    (3, 'pending_review', null, null, now() - interval '48 hours'),
    (4, 'open', now() - interval '40 hours', now() - interval '40 hours', now() - interval '41 hours')
  ) as t (n, s, p, sub, c);

-- Verification: submitted 25 hours ago, submitted 1 hour ago, never submitted.
insert into public.verification_requests (user_id, platform, handle, code, submitted_at, created_at, expires_at) values
  ('00000000-0000-0000-0000-0000000ac011', 'instagram', 'bayo.sum', 'pitchype-SUM001', now() - interval '25 hours', now() - interval '26 hours', now() + interval '1 day'),
  ('00000000-0000-0000-0000-0000000ac011', 'tiktok', 'bayo.sum', 'pitchype-SUM002', now() - interval '1 hour', now() - interval '2 hours', now() + interval '1 day'),
  ('00000000-0000-0000-0000-0000000ac012', 'instagram', 'bola.sum', 'pitchype-SUM003', null, now() - interval '30 hours', now() + interval '1 day');

insert into public.applications (id, campaign_id, creator_id, status) values
  ('ac000000-0000-0000-0000-00000000a001', 'ac000000-0000-0000-0000-00000000c004', '00000000-0000-0000-0000-0000000ac011', 'approved'),
  ('ac000000-0000-0000-0000-00000000a002', 'ac000000-0000-0000-0000-00000000c004', '00000000-0000-0000-0000-0000000ac012', 'approved');
-- Hire 1 is settled (rated, and its old dispute decided); hire 2 is disputed now.
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by,
                                status, started_at, settled_at, settle_outcome, released_kobo, refunded_kobo) values
  ('ac000000-0000-0000-0000-00000000e001', 'ac000000-0000-0000-0000-00000000a001', 'ac000000-0000-0000-0000-00000000c004',
   '00000000-0000-0000-0000-0000000ac001', '00000000-0000-0000-0000-0000000ac011', 5000000, now() + interval '48 hours',
   'accepted', now() - interval '10 days', now() - interval '5 days', 'release', 5000000, 0);
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by,
                                status, started_at) values
  ('ac000000-0000-0000-0000-00000000e002', 'ac000000-0000-0000-0000-00000000a002', 'ac000000-0000-0000-0000-00000000c004',
   '00000000-0000-0000-0000-0000000ac001', '00000000-0000-0000-0000-0000000ac012', 5000000, now() + interval '48 hours',
   'disputed', now() - interval '10 days');

insert into public.disputes (engagement_id, opened_by, opened_from, reason, opened_at) values
  ('ac000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-0000000ac001', 'in_progress',
   'Nothing has been posted at all.', now() - interval '3 days');
insert into public.disputes (engagement_id, opened_by, opened_from, reason, opened_at, status, closed_at, closed_by, outcome, decision_reason) values
  ('ac000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000ac001', 'denied',
   'The work does not match the brief.', now() - interval '8 days', 'decided', now() - interval '5 days',
   '00000000-0000-0000-0000-0000000ac021', 'release', 'The work matches.');

-- Reports: one open of each kind, and a resolved campaign report.
insert into public.profile_reports (user_id, reason) values
  ('00000000-0000-0000-0000-0000000ac011', (enum_range(null::public.report_reason))[1]);
insert into public.campaign_reports (campaign_id, reason, resolved_at, resolved_by) values
  ('ac000000-0000-0000-0000-00000000c004', (enum_range(null::public.campaign_report_reason))[1], null, null),
  ('ac000000-0000-0000-0000-00000000c004', (enum_range(null::public.campaign_report_reason))[1], now(), '00000000-0000-0000-0000-0000000ac021');
insert into public.hire_ratings (id, engagement_id, rater_id, rated_id, rater_role, stars, comment) values
  ('ac000000-0000-0000-0000-00000000f001', 'ac000000-0000-0000-0000-00000000e001',
   '00000000-0000-0000-0000-0000000ac001', '00000000-0000-0000-0000-0000000ac011', 'business', 3, 'Fine');
insert into public.rating_reports (rating_id, reporter_id, reason) values
  ('ac000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-0000000ac011',
   (enum_range(null::public.rating_report_reason))[1]);

insert into public.moderation_appeals (user_id, message) values
  ('00000000-0000-0000-0000-0000000ac011', 'Please look again.');
insert into public.moderation_appeals (user_id, message, status, answer, resolved_at, resolved_by) values
  ('00000000-0000-0000-0000-0000000ac012', 'Please look again.', 'answered', 'Looked at.', now(),
   '00000000-0000-0000-0000-0000000ac021');

insert into public.payouts (user_id, amount_kobo, transfer_fee_kobo, fee_config_id, bank_name, last4, account_name, recipient_code) values
  ('00000000-0000-0000-0000-0000000ac011', 200000, 1075, (select id from public.fee_config limit 1),
   'GTBank', '1234', 'BAYO SUMMARY', 'RCP_bayo_sum');
insert into public.payouts (user_id, amount_kobo, transfer_fee_kobo, fee_config_id, bank_name, last4, account_name,
                            recipient_code, status, reference, approved_by, approved_at, paid_at) values
  ('00000000-0000-0000-0000-0000000ac012', 200000, 1075, (select id from public.fee_config limit 1),
   'GTBank', '5678', 'BOLA SUMMARY', 'RCP_bola_sum', 'paid', 'pit_po_' || repeat('ac', 16),
   '00000000-0000-0000-0000-0000000ac021', now(), now());

insert into public.admin_alerts (kind, reference, detail) values
  ('payment_needs_review', 'pit_sum_open', 'Open.');
insert into public.admin_alerts (kind, reference, detail, resolved_at, resolved_by, resolution_note) values
  ('payment_needs_review', 'pit_sum_done', 'Done.', now(), '00000000-0000-0000-0000-0000000ac021', 'Looked at.');

-- The counts, as the server ----------------------------------------------------------
set local role service_role;

select results_eq(
  $$ select a.queue, (a.waiting - b.waiting)
       from public.admin_waiting_summary() with ordinality as a (queue, waiting, oldest, n)
       join waiting_before b on b.queue = a.queue
      order by a.n $$,
  $$ values ('campaigns', 2), ('verification', 1), ('reports', 3), ('disputes', 1),
            ('appeals', 1), ('payouts', 1), ('alerts', 1) $$,
  'each queue counts only what is waiting');
select ok((select oldest <= now() - interval '48 hours' from public.admin_waiting_summary() where queue = 'campaigns'),
  'a campaign with no submitted_at is counted from when it was made');

select is(public.raise_admin_alert('job_failed', 'money-checks/hypes', 'A step failed.'),
  true, 'a failed job step raises an alert');
select is(public.raise_admin_alert('job_failed', 'money-checks/hypes', 'Failed again.'),
  false, 'and only one stays open for it');

-- Nobody else reads them --------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "acacacac-0000-0000-0000-0000000ac021"}';
select throws_ok($$ select * from public.admin_waiting_summary() $$, '42501', null,
  'not even a signed-in admin can call it');
set local role anon;
select throws_ok($$ select * from public.admin_waiting_summary() $$, '42501', null,
  'nor can a visitor');

select * from finish();
rollback;
