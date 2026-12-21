-- Proves the rehire offer functions that come before accepting (migration
-- 20261221100100): the prefill from a settled hire, sending with every check
-- (eligibility, standing, blocks, limits, contact details, dates, deliverables
-- and UGC terms), declining, withdrawing, lapsing, the list and the grants.
-- Accepting is rehire_offers_accept.test.sql. Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(135);

-- People ------------------------------------------------------------------------------
-- Businesses: A main, B a stranger, C suspended, E one creator many times,
-- F five open offers, G ten offers in a day, Admin Efua.
-- Creators: c1 content (UGC) hire, c2 influencer hire, c3 split, c4 refund,
-- c5 creator-fault refund, c6 per-click, c7 unsettled, c8 hired only by B,
-- c9 blocked A, c10 suspended, c11 hidden, c12 hired only by C.
insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000a9' || lpad(n::text, 3, '0'))::uuid,
       ('f9000000-0000-0000-0000-0000000a9' || lpad(n::text, 3, '0'))::uuid,
       'biz' || n || '.rehiresend@example.com', case when n = 9 then 'admin' else 'business' end::public.user_role
  from generate_series(1, 9) n where n in (1, 2, 3, 4, 5, 6, 9);
insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000b9' || lpad(n::text, 3, '0'))::uuid,
       ('f9000000-0000-0000-0000-0000000b9' || lpad(n::text, 3, '0'))::uuid,
       'cre' || n || '.rehiresend@example.com', 'influencer'
  from (select n from generate_series(101, 112) n
        union all select n from generate_series(201, 201) n
        union all select n from generate_series(301, 306) n
        union all select n from generate_series(401, 401) n) x(n);

insert into public.business_profiles (user_id, business_name, contact_name, state, city)
select u.id, 'Biz ' || right(u.id::text, 4), 'Contact ' || right(u.id::text, 4), 'Lagos', 'Ikeja'
  from public.users u where u.email like 'biz%.rehiresend@example.com' and u.role = 'business';
insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published)
select u.id, 'Creator ' || right(u.id::text, 3), 'Oyo', 'Ibadan', 'cre-' || right(u.id::text, 3), '{fashion}', true
  from public.users u where u.email like 'cre%.rehiresend@example.com';
update public.business_profiles set business_name = 'Ada Offers' where user_id = '00000000-0000-0000-0000-0000000a9001';
update public.influencer_profiles set hidden_at = now(), hidden_reason = 'Test'
 where user_id = '00000000-0000-0000-0000-0000000b9111';
update public.users set suspended_at = now()
 where id in ('00000000-0000-0000-0000-0000000a9003', '00000000-0000-0000-0000-0000000b9110');
insert into public.user_blocks (blocker_id, blocked_id) values
  ('00000000-0000-0000-0000-0000000b9109', '00000000-0000-0000-0000-0000000a9001');

-- A settled hire to rehire from. n makes every id; the engagement is
-- ee000000-0000-0000-0000-<n, 12 digits>.
create function public.rt_hire(
  n integer, biz uuid, cre uuid,
  ctype text default 'influencer', model text default 'fixed',
  st text default 'accepted', outcome text default 'release', released bigint default 6000000
)
returns uuid
language plpgsql
as $$
declare
  suffix text := lpad(n::text, 12, '0');
  camp uuid := ('ca000000-0000-0000-0000-' || suffix)::uuid;
  app uuid := ('ad000000-0000-0000-0000-' || suffix)::uuid;
  eng uuid := ('ee000000-0000-0000-0000-' || suffix)::uuid;
begin
  if model = 'per_click' then
    insert into public.campaigns (id, business_id, status, campaign_type, title, brief, payment_model, cpc_kobo,
                                  price_kobo, destination_url, places, applications_close_on, deliver_by,
                                  published_at, submitted_at)
    values (camp, biz, 'in_progress', ctype, 'Earlier job ' || n,
            'The brief of the earlier job, long enough.', 'per_click', 5000, 6000000,
            'https://shop.example.com/p', 1, public.lagos_today() - 5, public.lagos_today() - 1, now(), now());
  else
    insert into public.campaigns (id, business_id, status, campaign_type, title, brief, price_kobo, places,
                                  applications_close_on, deliver_by, published_at, submitted_at)
    values (camp, biz, 'in_progress', ctype, 'Earlier job ' || n,
            'The brief of the earlier job, long enough.', 6000000, 1,
            public.lagos_today() - 5, public.lagos_today() - 1, now(), now());
  end if;
  if ctype = 'ugc' then
    insert into public.ugc_campaign_terms (campaign_id, product, objective, content_format, deliverables_per_creator,
                                           script_mode, rights_organic_social, rights_territory, rights_months)
    values (camp, 'Shea body butter', 'Show how it feels', 'video', 2, 'creator_writes', true, 'nigeria', 6);
  else
    insert into public.campaign_platforms (campaign_id, platform, min_followers) values (camp, 'instagram', '1k_5k');
    insert into public.campaign_deliverables (campaign_id, position, platform, kind, quantity)
    values (camp, 1, 'instagram', 'reel', 2);
  end if;
  insert into public.applications (id, campaign_id, creator_id, status) values (app, camp, cre, 'approved');
  if ctype = 'ugc' then
    insert into public.usage_agreements (application_id, campaign_id, creator_id, terms)
    select app, camp, cre, to_jsonb(t) from public.ugc_campaign_terms t where t.campaign_id = camp;
  end if;
  insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, status,
                                  agreed_price_kobo, pay_by, settled_at, settle_outcome, released_kobo, refunded_kobo)
  values (eng, app, camp, biz, cre, st::public.engagement_status, 6000000, now() + interval '48 hours',
          case when outcome is null then null else now() - interval '2 days' end,
          outcome, released, case when outcome is null then null else 6000000 - released end);
  return eng;
end;
$$;

-- A valid set of UGC rights terms, with the changes a test wants.
create function public.rt_terms(changes jsonb default '{}')
returns jsonb
language sql
immutable
as $$
  select '{"product":"Shea body butter","objective":"Show how it feels","content_format":"video",
           "usage_platforms":["instagram"],"max_video_seconds":60,"deliverables_per_creator":2,
           "talking_points":["Soft skin"],"dos":[],"donts":[],"script_mode":"creator_writes","script":null,
           "languages":["english"],"equipment_note":null,"samples_required":true,
           "rights_organic_social":true,"rights_paid_ads":false,"rights_website":false,
           "rights_product_pages":false,"rights_email":false,"rights_repost_by_others":false,
           "rights_portfolio":true,"rights_months":6,"rights_territory":"nigeria"}'::jsonb || changes
$$;

-- Sends an offer from a hire with sensible defaults; each test changes one thing.
create function public.rt_send(
  src uuid,
  days_out integer default 10,
  offer_brief text default 'Make us another video about the new range, please.',
  offer_note text default null,
  offer_price bigint default 6000000,
  offer_deliverables jsonb default '[{"platform":"instagram","kind":"reel","quantity":2}]',
  offer_terms jsonb default null,
  offer_title text default 'Second job'
)
returns uuid
language sql
as $$
  select public.send_rehire_offer(src, offer_title, offer_brief, offer_price,
                                  public.lagos_today() + days_out, offer_note, offer_deliverables, offer_terms)
$$;
grant execute on function public.rt_send(uuid, integer, text, text, bigint, jsonb, jsonb, text) to authenticated;
grant execute on function public.rt_terms(jsonb) to authenticated;

-- Hires. A: 1 content, 2 influencer, 3 split, 4 refund, 5 fault, 6 per-click, 7 unsettled,
-- 9 blocked, 10 suspended, 11 hidden. B: 8. C: 12. E: 20. F: 31..36. G: 40.
select public.rt_hire(1, '00000000-0000-0000-0000-0000000a9001', '00000000-0000-0000-0000-0000000b9101', 'ugc');
select public.rt_hire(2, '00000000-0000-0000-0000-0000000a9001', '00000000-0000-0000-0000-0000000b9102');
select public.rt_hire(3, '00000000-0000-0000-0000-0000000a9001', '00000000-0000-0000-0000-0000000b9103',
                      st => 'accepted', outcome => 'split', released => 3000000);
select public.rt_hire(4, '00000000-0000-0000-0000-0000000a9001', '00000000-0000-0000-0000-0000000b9104',
                      st => 'refunded', outcome => 'refund', released => 0);
select public.rt_hire(5, '00000000-0000-0000-0000-0000000a9001', '00000000-0000-0000-0000-0000000b9105',
                      st => 'refunded', outcome => 'refund_creator_fault', released => 0);
select public.rt_hire(6, '00000000-0000-0000-0000-0000000a9001', '00000000-0000-0000-0000-0000000b9106', model => 'per_click');
select public.rt_hire(7, '00000000-0000-0000-0000-0000000a9001', '00000000-0000-0000-0000-0000000b9107',
                      st => 'in_progress', outcome => null, released => null);
select public.rt_hire(8, '00000000-0000-0000-0000-0000000a9002', '00000000-0000-0000-0000-0000000b9108');
select public.rt_hire(9, '00000000-0000-0000-0000-0000000a9001', '00000000-0000-0000-0000-0000000b9109');
select public.rt_hire(10, '00000000-0000-0000-0000-0000000a9001', '00000000-0000-0000-0000-0000000b9110');
select public.rt_hire(11, '00000000-0000-0000-0000-0000000a9001', '00000000-0000-0000-0000-0000000b9111');
select public.rt_hire(12, '00000000-0000-0000-0000-0000000a9003', '00000000-0000-0000-0000-0000000b9112');
select public.rt_hire(20, '00000000-0000-0000-0000-0000000a9004', '00000000-0000-0000-0000-0000000b9201');
select public.rt_hire(30 + n, '00000000-0000-0000-0000-0000000a9005', ('00000000-0000-0000-0000-0000000b9' || (300 + n))::uuid)
  from generate_series(1, 6) n;
select public.rt_hire(40, '00000000-0000-0000-0000-0000000a9006', '00000000-0000-0000-0000-0000000b9401');
-- Setting up hires made application notices; the tests count only offer notices.
delete from public.notifications;

-- Offer ids by label, so a test can name an offer its caller could not read.
create temp table offer_ids (label text primary key, id uuid not null);
grant select on offer_ids to authenticated;

-- Grants ----------------------------------------------------------------------------------
select ok(
  has_function_privilege('authenticated', 'public.rehire_prefill(uuid)', 'execute')
  and has_function_privilege('authenticated',
    'public.send_rehire_offer(uuid, text, text, bigint, date, text, jsonb, jsonb, boolean)', 'execute')
  and has_function_privilege('authenticated', 'public.decline_rehire_offer(uuid, text)', 'execute')
  and has_function_privilege('authenticated', 'public.withdraw_rehire_offer(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.my_rehire_offers()', 'execute')
  and not has_function_privilege('anon', 'public.rehire_prefill(uuid)', 'execute')
  and not has_function_privilege('anon',
    'public.send_rehire_offer(uuid, text, text, bigint, date, text, jsonb, jsonb, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.decline_rehire_offer(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.withdraw_rehire_offer(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.my_rehire_offers()', 'execute'),
  'people use the offer functions signed in and visitors cannot');
select ok(
  has_function_privilege('service_role', 'public.lapse_rehire_offers()', 'execute')
  and not has_function_privilege('authenticated', 'public.lapse_rehire_offers()', 'execute')
  and not has_function_privilege('anon', 'public.lapse_rehire_offers()', 'execute')
  and not has_function_privilege('authenticated', 'public.lapse_due_rehire_offers(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.lapse_due_rehire_offers(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.rehire_eligible_hire(uuid, uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.rehire_eligible_hire(uuid, uuid)', 'execute'),
  'only the daily job lapses offers in bulk; the helpers have no grant at all');
select ok(
  (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
     from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('rehire_prefill', 'send_rehire_offer', 'decline_rehire_offer', 'withdraw_rehire_offer',
                        'lapse_due_rehire_offers', 'lapse_rehire_offers', 'my_rehire_offers', 'rehire_eligible_hire')),
  'every offer function is security definer with an empty search path');

-- Prefill -----------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9001"}';

select is(
  (select public.rehire_prefill('ee000000-0000-0000-0000-000000000002') ->> 'campaign_type'),
  'influencer', 'prefill reads an influencer hire''s type');
select is(
  public.rehire_prefill('ee000000-0000-0000-0000-000000000002') - 'deliverables' - 'terms',
  jsonb_build_object('campaign_type', 'influencer', 'title', 'Earlier job 2',
                     'brief', 'The brief of the earlier job, long enough.', 'price_kobo', 6000000,
                     'creator_name', 'Creator 102', 'engagement_id', 'ee000000-0000-0000-0000-000000000002'),
  'with the title, brief, price, creator''s name and the hire');
select is(public.rehire_prefill('ee000000-0000-0000-0000-000000000002') -> 'deliverables',
  '[{"platform":"instagram","kind":"reel","quantity":2}]'::jsonb, 'and the deliverables of the earlier job');
select is(public.rehire_prefill('ee000000-0000-0000-0000-000000000002') -> 'terms', 'null'::jsonb,
  'an influencer hire has no rights terms');
select is(public.rehire_prefill('ee000000-0000-0000-0000-000000000001') ->> 'campaign_type', 'ugc',
  'prefill reads a content hire''s type');
select is(public.rehire_prefill('ee000000-0000-0000-0000-000000000001') -> 'terms' ->> 'product', 'Shea body butter',
  'with its rights terms');
select ok(not (public.rehire_prefill('ee000000-0000-0000-0000-000000000001') -> 'terms' ? 'campaign_id'),
  'but not the old campaign''s id');
select is(public.rehire_prefill('ee000000-0000-0000-0000-000000000001') -> 'deliverables', '[]'::jsonb,
  'and no deliverable rows');

select throws_ok($$ select public.rehire_prefill('ee000000-0000-0000-0000-000000000003') $$,
  'P0001', 'hire_not_rehireable', 'a split hire cannot be offered again');
select throws_ok($$ select public.rehire_prefill('ee000000-0000-0000-0000-000000000004') $$,
  'P0001', 'hire_not_rehireable', 'nor a refunded one');
select throws_ok($$ select public.rehire_prefill('ee000000-0000-0000-0000-000000000005') $$,
  'P0001', 'hire_not_rehireable', 'nor one refunded because the creator was at fault');
select throws_ok($$ select public.rehire_prefill('ee000000-0000-0000-0000-000000000006') $$,
  'P0001', 'hire_not_rehireable', 'nor a pay-per-click hire');
select throws_ok($$ select public.rehire_prefill('ee000000-0000-0000-0000-000000000007') $$,
  'P0001', 'hire_not_rehireable', 'nor a hire that has not settled');
select throws_ok($$ select public.rehire_prefill('ee000000-0000-0000-0000-000000000008') $$,
  'P0001', 'no_such_engagement', 'another business''s hire reads as not found');
select throws_ok($$ select public.rehire_prefill('ee000000-0000-0000-0000-0000000000ff') $$,
  'P0001', 'no_such_engagement', 'and so does a hire that does not exist');

-- Sending: the happy path -----------------------------------------------------------------
select lives_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000002',
  offer_note => '  Same style as last time.  ') $$, 'Ada offers Creator 102 more work');

reset role;
insert into offer_ids select 'o1', id from public.rehire_offers;
select is((select count(*)::int from public.rehire_offers), 1, 'one offer exists');
select is(
  (select row(o.business_id, o.creator_id, o.source_engagement_id, o.campaign_type, o.title, o.price_kobo,
              o.deliver_by, o.note, o.status, o.deliverables, o.terms is null)::text
     from public.rehire_offers o),
  row('00000000-0000-0000-0000-0000000a9001'::uuid, '00000000-0000-0000-0000-0000000b9102'::uuid,
      'ee000000-0000-0000-0000-000000000002'::uuid, 'influencer'::text, 'Second job'::text, 6000000::bigint,
      public.lagos_today() + 10, 'Same style as last time.'::text, 'pending'::public.rehire_offer_status,
      '[{"platform":"instagram","kind":"reel","quantity":2}]'::jsonb, true)::text,
  'it freezes the creator and business from the hire, the type, the terms the business typed and a tidy note');
select ok((select expires_at between now() + interval '5 days' - interval '1 minute'
                                 and now() + interval '5 days' + interval '1 minute'
             from public.rehire_offers), 'and runs for five days');
select is(
  (select count(*)::int from public.notifications n
    where n.user_id = '00000000-0000-0000-0000-0000000b9102' and n.kind = 'rehire_offer_received'
      and n.data ->> 'name' = 'Ada Offers' and n.data ->> 'title' = 'Second job'
      and (n.data ->> 'price_kobo')::bigint = 6000000
      and n.data ->> 'deliver_by' = (public.lagos_today() + 10)::text
      and n.data ->> 'offer_id' = (select id::text from public.rehire_offers)),
  1, 'the creator is told once, with the business, the title, the price and the date');
select ok(not exists (select 1 from public.notifications where kind = 'rehire_offer_received' and data::text like '%@%'),
  'the notice carries no email address');

-- A blank note is stored as null
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9001"}';
select lives_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001',
  offer_terms => public.rt_terms(), offer_deliverables => '[]', offer_note => '   ') $$,
  'Ada offers Creator 101 a content job with a blank note');
reset role;
select is((select note from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000b9101'),
  null::text, 'a blank note is kept as null');
select is((select terms ->> 'rights_months' from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000b9101'),
  '6', 'a content offer carries its terms');
select ok(not exists (select 1 from public.rehire_offers where terms ? 'campaign_id'),
  'stored terms never carry a campaign id');

set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9001"}';
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000002') $$,
  'P0001', 'open_offer_exists', 'a second offer to the same creator while one waits is refused');

-- Sending: refusals ------------------------------------------------------------------------
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000003') $$,
  'P0001', 'hire_not_rehireable', 'a split hire cannot start an offer');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000004') $$,
  'P0001', 'hire_not_rehireable', 'nor a refund');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000005') $$,
  'P0001', 'hire_not_rehireable', 'nor a creator-fault refund');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000006') $$,
  'P0001', 'hire_not_rehireable', 'nor a pay-per-click hire');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000007') $$,
  'P0001', 'hire_not_rehireable', 'nor an unsettled hire');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000008') $$,
  'P0001', 'no_such_engagement', 'another business''s hire reads as not found');

select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000009') $$,
  'P0001', 'offer_not_allowed', 'a creator who blocked the business cannot be offered work');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000010') $$,
  'P0001', 'offer_not_allowed', 'nor a suspended creator');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000011') $$,
  'P0001', 'offer_not_allowed', 'nor a hidden creator');

set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9003"}';
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000012') $$,
  'P0001', 'account_suspended', 'a suspended business cannot send');
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000b9101"}';
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'a creator cannot send an offer');
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9009"}';
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'nor an admin');
select throws_ok($$ select public.rehire_prefill('ee000000-0000-0000-0000-000000000001') $$,
  'P0001', 'no_such_engagement', 'and an admin has no prefill');

-- Contact details, price, dates, deliverables and terms (as Ada, from the influencer hire's creator 102
-- again after her first offer is withdrawn below, so use a fresh business with a free pair)
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9006"}';
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040',
  offer_brief => 'Message me on ada@example.com about the video') $$,
  'P0001', 'brief_invalid', 'a brief with an email address is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040',
  offer_brief => 'Call me on 0803 123 4567 about the video') $$,
  'P0001', 'brief_invalid', 'a brief with a phone number is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040',
  offer_brief => 'Chat with us at wa.me/2348031234567 about it') $$,
  'P0001', 'brief_invalid', 'a brief with a WhatsApp link is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040',
  offer_note => 'Email ada@example.com for more') $$,
  'P0001', 'brief_invalid', 'a note with contact details is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040',
  offer_title => 'Text 0803 123 4567 now') $$,
  'P0001', 'brief_invalid', 'a title with contact details is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040', offer_brief => 'Nineteen chars here') $$,
  'P0001', 'brief_invalid', 'a brief of 19 characters is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040', offer_brief => repeat('a', 2001)) $$,
  'P0001', 'brief_invalid', 'a brief over 2,000 characters is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040', offer_note => repeat('n', 501)) $$,
  'P0001', 'brief_invalid', 'a note over 500 characters is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040', offer_price => 499900) $$,
  'P0001', 'price_invalid', 'a price under 5,000 naira is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040', offer_price => 600050) $$,
  'P0001', 'price_invalid', 'and a price in part of a naira');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040', days_out => 7) $$,
  'P0001', 'offer_dates_passed', 'a delivery date 7 days out is refused');
select lives_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040', days_out => 8) $$,
  'and 8 days out is accepted');
reset role;
-- A refusal raises, so anything it wrote rolls back with it: this holds that no
-- strike row survives the contact-detail refusals above, not that none was tried.
select is((select count(*)::int from public.moderation_events where kind = 'strike'), 0,
  'no strike row is left by the contact-detail refusals');
select is((select count(*)::int from public.rehire_offers where business_id = '00000000-0000-0000-0000-0000000a9006'), 1,
  'and only the valid offer was stored');
update public.rehire_offers set status = 'withdrawn', decided_at = now()
 where business_id = '00000000-0000-0000-0000-0000000a9006';

set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9006"}';
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040', offer_deliverables => '[]') $$,
  'P0001', 'offer_terms_invalid', 'an influencer offer with no deliverables is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040', offer_deliverables => null) $$,
  'P0001', 'offer_terms_invalid', 'and with null deliverables');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040',
  offer_deliverables => '[{"platform":"x","kind":"reel","quantity":1}]') $$,
  'P0001', 'offer_terms_invalid', 'a kind the platform does not have is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040',
  offer_deliverables => '[{"platform":"myspace","kind":"post","quantity":1}]') $$,
  'P0001', 'offer_terms_invalid', 'an unknown platform is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040',
  offer_deliverables => '[{"platform":"instagram","kind":"reel","quantity":21}]') $$,
  'P0001', 'offer_terms_invalid', 'a quantity over 20 is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040',
  offer_deliverables => '[{"platform":"instagram","kind":"reel"}]') $$,
  'P0001', 'offer_terms_invalid', 'a line with no quantity is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040',
  offer_deliverables => (select jsonb_agg('{"platform":"instagram","kind":"reel","quantity":1}'::jsonb)
                           from generate_series(1, 7))) $$,
  'P0001', 'offer_terms_invalid', 'more than six lines is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040', offer_deliverables => '{"a":1}') $$,
  'P0001', 'offer_terms_invalid', 'deliverables that are not a list are refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040', offer_terms => public.rt_terms()) $$,
  'P0001', 'offer_terms_invalid', 'an influencer offer cannot carry rights terms');

-- A content offer's terms run the real table rules
reset role;
-- (Creator 101 already has an offer waiting, so withdraw it to test the rest on the same hire.)
update public.rehire_offers set status = 'withdrawn', decided_at = now() where creator_id = '00000000-0000-0000-0000-0000000b9101';
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9001"}';
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001', offer_deliverables => '[]',
  offer_terms => null) $$, 'P0001', 'offer_terms_invalid', 'a content offer must carry terms');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001',
  offer_terms => public.rt_terms(), offer_deliverables => '[{"platform":"instagram","kind":"reel","quantity":1}]') $$,
  'P0001', 'offer_terms_invalid', 'a content offer cannot list deliverables');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001', offer_deliverables => '[]',
  offer_terms => public.rt_terms('{"rights_organic_social":false}')) $$,
  'P0001', 'offer_terms_invalid', 'content terms with no usage right ticked are refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001', offer_deliverables => '[]',
  offer_terms => public.rt_terms('{"languages":["a","b","c","d","e","f"]}')) $$,
  'P0001', 'offer_terms_invalid', 'six languages are refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001', offer_deliverables => '[]',
  offer_terms => public.rt_terms('{"rights_territory":"mars"}')) $$,
  'P0001', 'offer_terms_invalid', 'an unknown territory is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001', offer_deliverables => '[]',
  offer_terms => public.rt_terms('{"rights_months":9}')) $$,
  'P0001', 'offer_terms_invalid', 'an unknown licence length is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001', offer_deliverables => '[]',
  offer_terms => public.rt_terms('{"script_mode":"provided","script":null}')) $$,
  'P0001', 'offer_terms_invalid', 'a provided script with no script is refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001', offer_deliverables => '[]',
  offer_terms => public.rt_terms() - 'product') $$,
  'P0001', 'offer_terms_invalid', 'terms with a key missing are refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001', offer_deliverables => '[]',
  offer_terms => public.rt_terms('{"surprise":true}')) $$,
  'P0001', 'offer_terms_invalid', 'terms with an unknown key are refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001', offer_deliverables => '[]',
  offer_terms => public.rt_terms('{"deliverables_per_creator":"two"}')) $$,
  'P0001', 'offer_terms_invalid', 'terms with the wrong kind of value are refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001', offer_deliverables => '[]',
  offer_terms => public.rt_terms('{"product":" Shea "}')) $$,
  'P0001', 'offer_terms_invalid', 'terms with untidy spaces are refused rather than changed');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001', offer_deliverables => '[]',
  offer_terms => '[1,2]'::jsonb) $$,
  'P0001', 'offer_terms_invalid', 'terms that are not an object are refused');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000001', offer_deliverables => '[]',
  offer_terms => public.rt_terms('{"objective":"Tell people to call 0803 123 4567"}')) $$,
  'P0001', 'brief_invalid', 'contact details in the terms are refused');

-- Limits ------------------------------------------------------------------------------------
-- Business E: three sent to one creator in a day, the fourth is refused even though each was taken back.
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9004"}';
select lives_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000020') $$, 'E sends the first offer to a creator');
reset role;
update public.rehire_offers set status = 'withdrawn', decided_at = now() where business_id = '00000000-0000-0000-0000-0000000a9004';
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9004"}';
select lives_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000020') $$, 'and a second after taking the first back');
reset role;
update public.rehire_offers set status = 'withdrawn', decided_at = now() where business_id = '00000000-0000-0000-0000-0000000a9004';
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9004"}';
select lives_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000020') $$, 'and a third');
reset role;
update public.rehire_offers set status = 'withdrawn', decided_at = now() where business_id = '00000000-0000-0000-0000-0000000a9004';
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9004"}';
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000020') $$,
  'P0001', 'offer_limit_reached', 'the fourth in a day to the same creator is refused');

-- Business F: five open offers, the sixth is refused.
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9005"}';
select lives_ok($$ select public.rt_send(('ee000000-0000-0000-0000-0000000000' || (30 + n))::uuid)
                     from generate_series(1, 5) n $$, 'F sends five offers to five creators');
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000036') $$,
  'P0001', 'offer_limit_reached', 'a sixth open offer is refused');

-- Business G: one sent earlier today plus eight more to other creators, then a tenth, so the eleventh is refused.
reset role;
insert into public.rehire_offers (business_id, creator_id, source_engagement_id, campaign_type, title, brief,
                                  deliverables, price_kobo, deliver_by, status, decided_at, expires_at)
select '00000000-0000-0000-0000-0000000a9006',
       ('00000000-0000-0000-0000-0000000b9' || (103 + n % 4))::uuid,
       'ee000000-0000-0000-0000-000000000040', 'influencer', 'Filler ' || n,
       'The brief of a filler offer, long enough.', '[{"platform":"instagram","kind":"reel","quantity":1}]',
       6000000, public.lagos_today() + 10, 'withdrawn', now(), now() + interval '5 days'
  from generate_series(1, 8) n;
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9006"}';
select lives_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040') $$,
  'G sends its tenth offer of the day');
reset role;
update public.rehire_offers set status = 'withdrawn', decided_at = now()
 where business_id = '00000000-0000-0000-0000-0000000a9006' and status = 'pending';
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9006"}';
select throws_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000040') $$,
  'P0001', 'offer_limit_reached', 'an eleventh in a day is refused, whoever it goes to');

-- Declining --------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000b9101"}';
select throws_ok($$ select public.decline_rehire_offer((select id from offer_ids where label = 'o1'), 'Not for me') $$,
  'P0001', 'no_such_offer', 'a creator cannot decline an offer made to someone else');
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9001"}';
select throws_ok($$ select public.decline_rehire_offer((select id from offer_ids where label = 'o1'), 'Not for me') $$,
  'P0001', 'no_such_offer', 'the business cannot decline its own offer');
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000b9102"}';
select throws_ok($$ select public.decline_rehire_offer((select id from offer_ids where label = 'o1'), 'x') $$,
  'P0001', 'reason_invalid', 'a reason of one character is refused');
select throws_ok($$ select public.decline_rehire_offer((select id from offer_ids where label = 'o1'), repeat('r', 201)) $$,
  'P0001', 'reason_invalid', 'and one of 201 characters');
select throws_ok($$ select public.decline_rehire_offer((select id from offer_ids where label = 'o1'),
  'Call me on 0803 123 4567') $$, 'P0001', 'reason_invalid', 'and one with a phone number');
select lives_ok($$ select public.decline_rehire_offer((select id from offer_ids where label = 'o1'),
  'Fully booked this month') $$, 'Creator 102 declines with a reason');
select throws_ok($$ select public.decline_rehire_offer((select id from offer_ids where label = 'o1'), null) $$,
  'P0001', 'offer_closed', 'declining twice is refused');
reset role;
select is((select status::text || ':' || decline_reason || ':' || (decided_at is not null)::text
             from public.rehire_offers where id = (select id from offer_ids where label = 'o1')),
  'declined:Fully booked this month:true', 'a decline records the reason and when');
select is(
  (select count(*)::int from public.notifications n
    where n.user_id = '00000000-0000-0000-0000-0000000a9001' and n.kind = 'rehire_offer_declined'
      and n.data ->> 'reason' = 'Fully booked this month' and n.data ->> 'name' = 'Creator 102'
      and n.data ->> 'title' = 'Second job' and n.data ->> 'offer_id' = (select id::text from offer_ids where label = 'o1')),
  1, 'Ada is told once, with the reason');

-- A decline without a reason: offer again to the same creator (the first is no longer pending).
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9001"}';
select lives_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000002') $$,
  'a declined pair can be offered again');
select throws_ok($$ select public.withdraw_rehire_offer((select id from offer_ids where label = 'o1')) $$,
  'P0001', 'offer_closed', 'a declined offer cannot be withdrawn');
reset role;
insert into offer_ids select 'o2', id from public.rehire_offers
 where creator_id = '00000000-0000-0000-0000-0000000b9102' and status = 'pending';
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000b9102"}';
select lives_ok($$ select public.decline_rehire_offer((select id from offer_ids where label = 'o2'), null) $$,
  'a decline needs no reason');
reset role;
select is((select decline_reason from public.rehire_offers where id = (select id from offer_ids where label = 'o2')),
  null::text, 'and stores none');
select is((select n.data -> 'reason' from public.notifications n
            where n.kind = 'rehire_offer_declined' and n.data ->> 'offer_id' = (select id::text from offer_ids where label = 'o2')),
  'null'::jsonb, 'with no reason in the notice');

-- Withdrawing -----------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9001"}';
select lives_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000002') $$, 'Ada offers Creator 102 once more');
reset role;
insert into offer_ids select 'o3', id from public.rehire_offers
 where creator_id = '00000000-0000-0000-0000-0000000b9102' and status = 'pending';
select is((select count(*)::int from public.notifications where user_id = '00000000-0000-0000-0000-0000000b9102'
            and kind = 'rehire_offer_received'), 3, 'who has now been told three times');
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9002"}';
select throws_ok($$ select public.withdraw_rehire_offer((select id from offer_ids where label = 'o3')) $$,
  'P0001', 'no_such_offer', 'another business cannot withdraw it');
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000b9102"}';
select throws_ok($$ select public.withdraw_rehire_offer((select id from offer_ids where label = 'o3')) $$,
  'P0001', 'no_such_offer', 'the creator cannot withdraw it');
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9001"}';
select lives_ok($$ select public.withdraw_rehire_offer((select id from offer_ids where label = 'o3')) $$,
  'Ada withdraws it');
select throws_ok($$ select public.withdraw_rehire_offer((select id from offer_ids where label = 'o3')) $$,
  'P0001', 'offer_closed', 'withdrawing twice is refused');
reset role;
select is((select status::text from public.rehire_offers where id = (select id from offer_ids where label = 'o3')),
  'withdrawn', 'it is withdrawn');
select is((select count(*)::int from public.notifications where user_id = '00000000-0000-0000-0000-0000000b9102'), 3,
  'the creator was not told of the withdrawal');
select is((select count(*)::int from public.notifications where user_id = '00000000-0000-0000-0000-0000000a9001'
            and kind <> 'rehire_offer_declined'), 0,
  'and the business was told of nothing it did itself');

-- Lapsing ------------------------------------------------------------------------------------------
-- Three offers to Creator 102 went out today; age them so a fourth is not over the daily limit.
update public.rehire_offers set created_at = now() - interval '2 days'
 where creator_id = '00000000-0000-0000-0000-0000000b9102';
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9001"}';
select lives_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000002') $$, 'Ada offers once more, to let it run out');
reset role;
insert into offer_ids select 'o4', id from public.rehire_offers
 where creator_id = '00000000-0000-0000-0000-0000000b9102' and status = 'pending';
update public.rehire_offers set expires_at = now() - interval '1 minute', created_at = now() - interval '6 days'
 where id = (select id from offer_ids where label = 'o4');
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000b9102"}';
select throws_ok($$ select public.decline_rehire_offer((select id from offer_ids where label = 'o4')) $$,
  'P0001', 'offer_closed', 'an offer past its time cannot be declined');
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9001"}';
select throws_ok($$ select public.withdraw_rehire_offer((select id from offer_ids where label = 'o4')) $$,
  'P0001', 'offer_closed', 'nor withdrawn');
select is(
  (select o ->> 'status' from jsonb_array_elements(public.my_rehire_offers()) o
    where o ->> 'id' = (select id::text from offer_ids where label = 'o4')),
  'lapsed', 'it reads as lapsed through my_rehire_offers()');
reset role;
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000a9001' and kind = 'rehire_offer_lapsed'
              and data ->> 'name' = 'Creator 102' and data ->> 'title' = 'Second job'
              and data ->> 'offer_id' = (select id::text from offer_ids where label = 'o4')), 1,
  'Ada is told it ran out, once');
select is((select status::text from public.rehire_offers where id = (select id from offer_ids where label = 'o4')),
  'lapsed', 'and it is stored as lapsed');
select ok(exists (select 1 from public.rehire_offers where id = (select id from offer_ids where label = 'o4')
                    and status = 'lapsed' and decided_at is not null), 'with the time it lapsed');

-- The daily job lapses every due offer, once.
insert into public.rehire_offers (business_id, creator_id, source_engagement_id, campaign_type, title, brief,
                                  deliverables, price_kobo, deliver_by, status, expires_at, created_at)
values ('00000000-0000-0000-0000-0000000a9002', '00000000-0000-0000-0000-0000000b9108',
        'ee000000-0000-0000-0000-000000000008', 'influencer', 'Old offer',
        'The brief of an old offer, long enough.', '[{"platform":"instagram","kind":"reel","quantity":1}]',
        6000000, public.lagos_today() + 10, 'pending', now() - interval '1 second', now() - interval '6 days');
set local role service_role;
select is(public.lapse_rehire_offers(), 1, 'the daily job lapses exactly the due offer');
select is(public.lapse_rehire_offers(), 0, 'running it again finds nothing');
reset role;
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000a9002' and kind = 'rehire_offer_lapsed'), 1,
  'and tells the business once, never twice');
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000b9108'), 0,
  'the creator is not told when an offer runs out');

-- Who sees what ---------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9001"}';
select is(jsonb_array_length(public.my_rehire_offers()),
  (select count(*)::int from public.rehire_offers where business_id = '00000000-0000-0000-0000-0000000a9001'),
  'Ada lists every offer she sent');
select is((select array_agg(distinct o -> 'counterpart' ->> 'handle' order by o -> 'counterpart' ->> 'handle')
             from jsonb_array_elements(public.my_rehire_offers()) o),
  array['cre-101', 'cre-102'], 'with the creators'' handles');
select ok(not (public.my_rehire_offers()::text like '%@%' or public.my_rehire_offers()::text like '%0000a9001%'),
  'and neither an email nor a user id');
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000b9101"}';
select is(jsonb_array_length(public.my_rehire_offers()), 1, 'Creator 101 sees only the offer made to them');
select is((public.my_rehire_offers() -> 0 -> 'counterpart') ->> 'name', 'Ada Offers', 'with the business''s name');
select is(public.my_rehire_offers() -> 0 -> 'terms' ->> 'product', 'Shea body butter',
  'and the terms they would agree to');
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000b9107"}';
select is(public.my_rehire_offers(), '[]'::jsonb, 'a creator with no offers sees none');
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9002"}';
select is(jsonb_array_length(public.my_rehire_offers()), 1, 'another business sees only its own');
select is((select count(*)::int from public.rehire_offers), 1, 'and reads only its own rows of the table');

-- Visitors -----------------------------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{}';
select throws_ok($$ select public.rehire_prefill(gen_random_uuid()) $$, '42501', null, 'a visitor cannot prefill');
select throws_ok($$ select public.send_rehire_offer(gen_random_uuid(), 'Second job',
  'Make us another video about the new range, please.', 6000000, public.lagos_today() + 10, null, '[]', null) $$,
  '42501', null, 'cannot send');
select throws_ok($$ select public.decline_rehire_offer(gen_random_uuid(), null) $$, '42501', null, 'cannot decline');
select throws_ok($$ select public.withdraw_rehire_offer(gen_random_uuid()) $$, '42501', null, 'cannot withdraw');
select throws_ok($$ select public.my_rehire_offers() $$, '42501', null, 'cannot list');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "f9000000-0000-0000-0000-0000000a9001"}';
select throws_ok($$ select public.lapse_rehire_offers() $$, '42501', null, 'only the service role lapses in bulk');

select * from finish();
rollback;
