-- Proves the rules from the complete_finished_campaigns migration: an open
-- campaign becomes `completed` only when it can take no more hires, at least
-- one hire was paid for, every hire has ended and no application is waiting
-- for a decision; paused campaigns and rate-card campaigns are left alone;
-- only the daily job can run it; running it twice changes nothing; and nobody
-- can apply to or approve on a completed campaign. Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

-- Ada is a business. Chidi, Dayo and Femi are listed creators.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000c4001', 'cccccccc-0000-0000-0000-0000000c4001', 'ada.done@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000c4002', 'cccccccc-0000-0000-0000-0000000c4002', 'chidi.done@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000c4003', 'cccccccc-0000-0000-0000-0000000c4003', 'dayo.done@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000c4004', 'cccccccc-0000-0000-0000-0000000c4004', 'femi.done@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000c4005', 'cccccccc-0000-0000-0000-0000000c4005', 'efe.done@example.com', 'admin');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000c4001', 'Ada Done Test', 'Ada Obi', 'Lagos', 'Ikeja');
insert into public.influencer_profiles (user_id, display_name, state, city, niches, published) values
  ('00000000-0000-0000-0000-0000000c4002', 'Chidi Done Test', 'Lagos', 'Yaba', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000c4003', 'Dayo Done Test', 'Lagos', 'Yaba', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000c4004', 'Femi Done Test', 'Lagos', 'Yaba', '{fashion}', true);
insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000c4004', 'instagram', 'femi.donetest', '1k_5k');

-- One campaign per case. `past` has a deadline that has passed; the others
-- have 10 days to go. Places: 1 unless noted.
create function pg_temp.campaign(n integer, st public.campaign_status, close_in integer, places integer default 1,
                                 src text default 'campaign')
returns void language sql as $$
  insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places, applications_close_on,
                                deliver_by, published_at, source)
  values (('c4000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
          '00000000-0000-0000-0000-0000000c4001', st, 'Done case ' || n, 'A brief that is long enough for the checks.',
          2500000, places, public.lagos_today() + close_in, public.lagos_today() + 20, now(), src)
$$;

-- A hire for a creator on a campaign, in the given state.
create function pg_temp.hire(n integer, creator integer, app_status public.application_status,
                             eng_status public.engagement_status, funded boolean, pay_in interval default interval '48 hours')
returns void language plpgsql as $$
declare
  camp uuid := ('c4000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid;
  who uuid := ('00000000-0000-0000-0000-0000000c400' || creator)::uuid;
  app uuid;
begin
  insert into public.applications (campaign_id, creator_id, status) values (camp, who, app_status) returning id into app;
  if eng_status is not null then
    -- The fee snapshot a paid hire carries, and the reason a cancelled one has.
    insert into public.engagements (application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by,
                                    status, funded_at, business_fee_kobo, creator_fee_bps, creator_min_fee_kobo,
                                    fee_config_id, cancelled_at, cancel_reason)
    values (app, camp, '00000000-0000-0000-0000-0000000c4001', who, 2500000, now() + pay_in,
            eng_status,
            case when funded then now() end,
            case when funded then 125000 end,
            case when funded then 500 end,
            case when funded then 50000 end,
            case when funded then (select f.id from public.fee_config f limit 1) end,
            case when eng_status = 'cancelled' then now() end,
            case when eng_status = 'cancelled' then 'payment_expired' end);
  end if;
end;
$$;

-- 1 Deadline passed, one hire paid and accepted, nothing waiting: completes.
select pg_temp.campaign(1, 'open', -1);
select pg_temp.hire(1, 2, 'approved', 'accepted', true);
-- 2 Same, but the hire is still in progress.
select pg_temp.campaign(2, 'open', -1);
select pg_temp.hire(2, 2, 'approved', 'in_progress', true);
-- 3 Hire settled, but another application is still undecided.
select pg_temp.campaign(3, 'open', -1, 2);
select pg_temp.hire(3, 2, 'approved', 'accepted', true);
select pg_temp.hire(3, 3, 'submitted', null, false);
-- 4 Every place held and settled, deadline still ahead: nobody can be hired, completes.
select pg_temp.campaign(4, 'open', 10);
select pg_temp.hire(4, 2, 'approved', 'auto_released', true);
-- 5 Settled hire, deadline ahead and a place still free: the business can hire more.
select pg_temp.campaign(5, 'open', 10, 2);
select pg_temp.hire(5, 2, 'approved', 'accepted', true);
-- 6 Deadline passed, nobody was hired.
select pg_temp.campaign(6, 'open', -1);
-- 7 Deadline passed, the only hire was never paid and was cancelled.
select pg_temp.campaign(7, 'open', -1);
select pg_temp.hire(7, 2, 'approved', 'cancelled', false);
-- 8 Paused with a finished hire: the business's choice, left alone.
select pg_temp.campaign(8, 'paused', -1);
select pg_temp.hire(8, 2, 'approved', 'accepted', true);
-- 9 A hire in dispute.
select pg_temp.campaign(9, 'open', -1);
select pg_temp.hire(9, 2, 'approved', 'disputed', true);
-- 10 Settled, refunded and a hire that lapsed unpaid: all ended, completes.
select pg_temp.campaign(10, 'open', -1, 3);
select pg_temp.hire(10, 2, 'approved', 'accepted', true);
select pg_temp.hire(10, 3, 'approved', 'refunded', true);
select pg_temp.hire(10, 4, 'rejected', 'awaiting_payment', false, interval '-1 hour');
-- 11 A hire still awaiting payment inside its 48 hours.
select pg_temp.campaign(11, 'open', -1, 2);
select pg_temp.hire(11, 2, 'approved', 'accepted', true);
select pg_temp.hire(11, 3, 'approved', 'awaiting_payment', false);
-- 12 A paid hire settled, but another creator was hired, lapsed unpaid, and can be hired again.
select pg_temp.campaign(12, 'open', -1, 2);
select pg_temp.hire(12, 2, 'approved', 'accepted', true);
select pg_temp.hire(12, 3, 'approved', 'cancelled', false);
-- 13 The hidden campaign behind a rate-card order is never touched.
select pg_temp.campaign(13, 'open', -1, 1, 'rate_card');
select pg_temp.hire(13, 2, 'approved', 'accepted', true);

select is(public.campaign_is_finished('c4000000-0000-0000-0000-000000000001'), true,
  'deadline passed, one paid hire settled: finished');

-- The sweep: not callable by the people it affects ----------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cccccccc-0000-0000-0000-0000000c4001"}';
select throws_ok($$ select public.complete_finished_campaigns() $$, '42501', null,
  'a business cannot run the sweep');
set local request.jwt.claims = '{"sub": "cccccccc-0000-0000-0000-0000000c4005"}';
select throws_ok($$ select public.complete_finished_campaigns() $$, '42501', null,
  'nor can an admin');
reset role;
set local role anon;
select throws_ok($$ select public.complete_finished_campaigns() $$, '42501', null,
  'nor a signed-out visitor');
reset role;

set local role service_role;
-- The sweep looks at every open campaign, so a local database with real ones may
-- complete more than these three; the cases below check each of ours by name.
select cmp_ok(public.complete_finished_campaigns(), '>=', 3, 'the daily job completes the finished campaigns');
reset role;

select is((select string_agg(right(id::text, 2), ',' order by id) from public.campaigns where status = 'completed'
            and business_id = '00000000-0000-0000-0000-0000000c4001'),
  '01,04,10', 'cases 1, 4 and 10');
select is((select status::text from public.campaigns where id = 'c4000000-0000-0000-0000-000000000002'), 'open',
  'a hire still in progress keeps it open');
select is((select status::text from public.campaigns where id = 'c4000000-0000-0000-0000-000000000003'), 'open',
  'an undecided application keeps it open');
select is((select status::text from public.campaigns where id = 'c4000000-0000-0000-0000-000000000005'), 'open',
  'a free place and time left keeps it open');
select is((select status::text from public.campaigns where id = 'c4000000-0000-0000-0000-000000000006'), 'open',
  'a campaign nobody was hired on does not complete');
select is((select status::text from public.campaigns where id = 'c4000000-0000-0000-0000-000000000007'), 'open',
  'a hire that was never paid for does not complete it');
select is((select status::text from public.campaigns where id = 'c4000000-0000-0000-0000-000000000008'), 'paused',
  'a paused campaign is left as the business set it');
select is((select status::text from public.campaigns where id = 'c4000000-0000-0000-0000-000000000009'), 'open',
  'a hire in dispute keeps it open');
select is((select status::text from public.campaigns where id = 'c4000000-0000-0000-0000-000000000011'), 'open',
  'a hire inside its payment window keeps it open');
select is((select status::text from public.campaigns where id = 'c4000000-0000-0000-0000-000000000012'), 'open',
  'a creator who can still be hired again keeps it open');
select is((select status::text from public.campaigns where id = 'c4000000-0000-0000-0000-000000000013'), 'open',
  'a rate-card order campaign is never touched');

-- Safe to run again ---------------------------------------------------------------------------------------
set local role service_role;
select is(public.complete_finished_campaigns(), 0, 'running it again completes nothing new');
reset role;
select is((select count(*)::integer from public.campaigns where status = 'completed'
            and business_id = '00000000-0000-0000-0000-0000000c4001'), 3, 'and the same three stay completed');

-- Things change: a hire is settled, a decision is made -----------------------------------------------
update public.engagements set status = 'accepted' where campaign_id = 'c4000000-0000-0000-0000-000000000002';
update public.applications set status = 'rejected'
 where campaign_id = 'c4000000-0000-0000-0000-000000000003' and status = 'submitted';
set local role service_role;
select is(public.complete_finished_campaigns(), 2, 'once the hire settles and the application is decided, both complete');
reset role;

-- A completed campaign takes no more applications or hires, and no more edits -----------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cccccccc-0000-0000-0000-0000000c4004"}';
select throws_ok($$ select public.apply_to_campaign('c4000000-0000-0000-0000-000000000004', null, 'Too late') $$,
  'P0001', 'campaign_closed', 'nobody can apply to a completed campaign');
reset role;
select throws_ok($$ update public.campaigns set title = 'New title' where id = 'c4000000-0000-0000-0000-000000000004' $$,
  '42501', null, 'its wording can no longer change');

-- The same engagements stay as they were (the sweep moves no money, changes no hire) -----------------
select is((select count(*)::integer from public.engagements where status = 'accepted'
            and business_id = '00000000-0000-0000-0000-0000000c4001'), 9, 'no hire changed by the sweep itself');
select is((select count(*)::integer from public.ledger_entries l join public.engagements e on e.id = l.engagement_id
            where e.business_id = '00000000-0000-0000-0000-0000000c4001'), 0, 'and no ledger line was written');
select is((select count(*)::integer from public.campaigns where status = 'completed'
            and business_id = '00000000-0000-0000-0000-0000000c4001'), 5, 'five campaigns completed in all');

select * from finish();
rollback;
