-- Proves the approval-before-posting switch on rate-card requests and rehire
-- offers (migration 20261223100600): it defaults to off, is stored when a
-- request or offer is sent, is copied onto the hidden campaign when the creator
-- accepts, and from there the existing gate on submissions refuses final work
-- until a draft is approved. A request or offer without the switch behaves
-- exactly as before. The frozen value cannot be edited by any signed-in role
-- and no function changes it. A content (UGC) rehire offer whose source campaign
-- has post_on carries it into the frozen terms and onto the hidden campaign's
-- terms row. Nothing here moves money.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(59);

-- People ------------------------------------------------------------------------------
-- Business Ada. Creators: r1 (request with the switch), r2 (request without it),
-- r3 (request sent with the old three arguments), r4 (request left to lapse and
-- be withdrawn: the value must survive), h1 (posts hire, offer with the switch),
-- h2 (posts hire, offer without it), h3 (content hire whose source asks for a
-- post on Instagram), h4 (content hire with no post_on), h5 (content hire with
-- post_on and 10 pieces asked), h6 (content hire, 10 pieces and no post_on).
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000d1001', 'f1000000-0000-0000-0000-000000000001', 'ada.reqoffer@example.com', 'business');
insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000d2' || lpad(n::text, 3, '0'))::uuid,
       ('f1000000-0000-0000-0000-0000000d2' || lpad(n::text, 3, '0'))::uuid,
       'c' || n || '.reqoffer@example.com', 'influencer'
  from generate_series(1, 10) n;
insert into public.business_profiles (user_id, business_name, contact_name, state, city)
values ('00000000-0000-0000-0000-0000000d1001', 'Ada Req Offer', 'Ada Obi', 'Lagos', 'Ikeja');
insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published)
select u.id, 'Creator ' || right(u.id::text, 3), 'Oyo', 'Ibadan', 'ro-' || right(u.id::text, 3), '{fashion}', true
  from public.users u where u.email like 'c%.reqoffer@example.com';
insert into public.influencer_platforms (user_id, platform, handle, follower_range)
select u.id, 'instagram', 'ro' || right(u.id::text, 3), '1k_5k'
  from public.users u where u.email like 'c%.reqoffer@example.com';

-- A rate-card line for each of the first four creators.
insert into public.rate_card_lines (id, user_id, platform, kind, price_kobo, turnaround_days, position)
select ('e3000000-0000-0000-0000-00000000000' || n)::uuid,
       ('00000000-0000-0000-0000-0000000d2' || lpad(n::text, 3, '0'))::uuid, 'instagram', 'reel', 4000000, 7, 1
  from generate_series(1, 4) n;

-- Earlier settled hires to rehire from (as in rehire_offers_accept.test.sql).
create function pg_temp.hire(n integer, cre uuid, ctype text default 'influencer',
                             post text[] default '{}', pieces integer default 2)
returns uuid
language plpgsql
as $$
declare
  suffix text := lpad(n::text, 12, '0');
  camp uuid := ('ca100000-0000-0000-0000-' || suffix)::uuid;
  app uuid := ('ad100000-0000-0000-0000-' || suffix)::uuid;
  eng uuid := ('ee100000-0000-0000-0000-' || suffix)::uuid;
begin
  insert into public.campaigns (id, business_id, status, campaign_type, title, brief, price_kobo, places,
                                applications_close_on, deliver_by, published_at, submitted_at)
  values (camp, '00000000-0000-0000-0000-0000000d1001', 'in_progress', ctype, 'Earlier job ' || n,
          'The brief of the earlier job, long enough.', 6000000, 1,
          public.lagos_today() - 5, public.lagos_today() - 1, now(), now());
  if ctype = 'ugc' then
    insert into public.ugc_campaign_terms (campaign_id, product, objective, content_format, deliverables_per_creator,
                                           script_mode, rights_organic_social, rights_territory, rights_months, post_on)
    values (camp, 'Shea body butter', 'Show how it feels', 'video', pieces, 'creator_writes', true, 'nigeria', 6, post);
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
  values (eng, app, camp, '00000000-0000-0000-0000-0000000d1001', cre, 'accepted', 6000000,
          now() + interval '48 hours', now() - interval '2 days', 'release', 6000000, 0);
  return eng;
end;
$$;

select pg_temp.hire(5, '00000000-0000-0000-0000-0000000d2005');                                       -- h1
select pg_temp.hire(6, '00000000-0000-0000-0000-0000000d2006');                                       -- h2
select pg_temp.hire(7, '00000000-0000-0000-0000-0000000d2007', 'ugc', array['instagram']);            -- h3
select pg_temp.hire(8, '00000000-0000-0000-0000-0000000d2008', 'ugc');                                -- h4
select pg_temp.hire(9, '00000000-0000-0000-0000-0000000d2009', 'ugc', array['instagram'], 9);         -- h5
select pg_temp.hire(10, '00000000-0000-0000-0000-0000000d2010', 'ugc', '{}', 10);                     -- h6

-- A final submission, as the creator's submit_work() would write it (the gate is a
-- trigger on the insert).
create function pg_temp.submit(eng uuid)
returns void language sql as $$
  insert into public.submissions (engagement_id, round, links, review_deadline_at)
  values (eng, 1, array['https://x.com/p/1'], now() + interval '7 days')
$$;

-- The columns ---------------------------------------------------------------------------------
select is((select is_nullable || ':' || column_default from information_schema.columns
            where table_schema = 'public' and table_name = 'rate_card_requests' and column_name = 'drafts_required'),
  'NO:false', 'rate_card_requests.drafts_required is not null and defaults to false');
select is((select is_nullable || ':' || column_default from information_schema.columns
            where table_schema = 'public' and table_name = 'rehire_offers' and column_name = 'drafts_required'),
  'NO:false', 'rehire_offers.drafts_required is not null and defaults to false');
select is((select count(*)::int from pg_proc where proname = 'send_rate_request' and pronamespace = 'public'::regnamespace), 1,
  'there is one send_rate_request (the old signature was dropped)');
select is((select count(*)::int from pg_proc where proname = 'send_rehire_offer' and pronamespace = 'public'::regnamespace), 1,
  'and one send_rehire_offer');

-- Sending requests ------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-000000000001"}';
select public.send_rate_request('e3000000-0000-0000-0000-000000000001', 1, 'One reel about our new range, please.', true);
select public.send_rate_request('e3000000-0000-0000-0000-000000000002', 1, 'One reel about our new range, please.', false);
select public.send_rate_request('e3000000-0000-0000-0000-000000000003', 1, 'One reel about our new range, please.');
select public.send_rate_request('e3000000-0000-0000-0000-000000000004', 1, 'One reel about our new range, please.', null);
reset role;

select is((select drafts_required from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000d2001'),
  true, 'a request sent with the switch stores it');
select is((select drafts_required from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000d2002'),
  false, 'sent with false stores false');
select is((select drafts_required from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000d2003'),
  false, 'sent the old way, with three arguments, stores false');
select is((select drafts_required from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000d2004'),
  false, 'a null switch reads as false');

-- Nobody can edit it once sent --------------------------------------------------------------------
select ok(not has_column_privilege('authenticated', 'public.rate_card_requests', 'drafts_required', 'UPDATE')
          and not has_column_privilege('authenticated', 'public.rate_card_requests', 'drafts_required', 'INSERT'),
  'signed-in roles hold no write privilege on the request''s switch');
select ok(not has_column_privilege('anon', 'public.rate_card_requests', 'drafts_required', 'UPDATE')
          and not has_column_privilege('anon', 'public.rehire_offers', 'drafts_required', 'UPDATE'),
  'nor the signed-out role on either table');
set local role authenticated;
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-000000000001"}';
select throws_ok($$ update public.rate_card_requests set drafts_required = false
                     where creator_id = '00000000-0000-0000-0000-0000000d2001' $$,
  '42501', null, 'the business cannot turn the switch off on a request it sent');
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-0000000d2001"}';
select throws_ok($$ update public.rate_card_requests set drafts_required = false
                     where creator_id = '00000000-0000-0000-0000-0000000d2001' $$,
  '42501', null, 'nor can the creator');
reset role;
select is((select drafts_required from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000d2001'),
  true, 'it still reads true');
select is((select count(*)::int from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.prosrc ~* 'update\s+public\.(rate_card_requests|rehire_offers)[^;]*drafts_required'), 0,
  'no function in the public schema updates the switch on either table');

-- Accepting a request ---------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-0000000d2001"}';
select isnt(public.accept_rate_request((select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000d2001')),
  null, 'the creator accepts the request with the switch');
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-0000000d2002"}';
select isnt(public.accept_rate_request((select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000d2002')),
  null, 'and the one without it');
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-0000000d2003"}';
select isnt(public.accept_rate_request((select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000d2003')),
  null, 'and the one sent with three arguments');
reset role;

select is((select k.drafts_required from public.campaigns k join public.engagements e on e.campaign_id = k.id
            where e.creator_id = '00000000-0000-0000-0000-0000000d2001' and k.source = 'rate_card'),
  true, 'the hidden campaign carries the switch');
select is((select k.drafts_required from public.campaigns k join public.engagements e on e.campaign_id = k.id
            where e.creator_id = '00000000-0000-0000-0000-0000000d2002' and k.source = 'rate_card'),
  false, 'a request without it makes a campaign without it');
select is((select k.drafts_required from public.campaigns k join public.engagements e on e.campaign_id = k.id
            where e.creator_id = '00000000-0000-0000-0000-0000000d2003' and k.source = 'rate_card'),
  false, 'and so does one sent the old way');
select is((select k.payment_model::text from public.campaigns k join public.engagements e on e.campaign_id = k.id
            where e.creator_id = '00000000-0000-0000-0000-0000000d2001' and k.source = 'rate_card'),
  'fixed', 'the campaign is fixed price, which the switch needs');
select is((select drafts_required from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000d2001'),
  true, 'accepting leaves the request''s own value as it was');

-- The gate then holds: final work needs an approved draft ---------------------------------------------
select throws_ok($$ select pg_temp.submit((select e.id from public.engagements e
                                            where e.creator_id = '00000000-0000-0000-0000-0000000d2001')) $$,
  'P0001', 'draft_not_approved', 'the hire from the request with the switch refuses final work without an approved draft');
select lives_ok($$ select pg_temp.submit((select e.id from public.engagements e
                                           where e.creator_id = '00000000-0000-0000-0000-0000000d2002')) $$,
  'the hire from a request without it takes final work as it always did');
select lives_ok($$ select pg_temp.submit((select e.id from public.engagements e
                                           where e.creator_id = '00000000-0000-0000-0000-0000000d2003')) $$,
  'and so does the one sent the old way');
insert into public.post_drafts (engagement_id, round, links, status, review_by, decided_at, decided_by)
select e.id, 1, array['https://drive.google.com/file/d/abc/view'], 'approved', now() + interval '3 days', now(),
       '00000000-0000-0000-0000-0000000d1001'
  from public.engagements e where e.creator_id = '00000000-0000-0000-0000-0000000d2001';
select lives_ok($$ select pg_temp.submit((select e.id from public.engagements e
                                           where e.creator_id = '00000000-0000-0000-0000-0000000d2001')) $$,
  'with an approved draft the first hire takes it too');

-- A request that ends any other way keeps what it was sent with ------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-000000000001"}';
select public.withdraw_rate_request((select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000d2004'));
reset role;
select is((select status::text || ':' || drafts_required::text from public.rate_card_requests
            where creator_id = '00000000-0000-0000-0000-0000000d2004'), 'withdrawn:false',
  'withdrawing changes the status and nothing else');

-- Sending rehire offers -----------------------------------------------------------------------------------
create function public.ro_offer(src uuid, draft boolean default null, terms jsonb default null,
                              deliverables jsonb default '[{"platform":"instagram","kind":"reel","quantity":2}]')
returns uuid
language sql
as $$
  select case when draft is null
    then public.send_rehire_offer(src, 'Second job', 'Make us another video about the new range, please.',
           6000000, public.lagos_today() + 10, null, deliverables, terms)
    else public.send_rehire_offer(src, 'Second job', 'Make us another video about the new range, please.',
           6000000, public.lagos_today() + 10, null, deliverables, terms, draft)
  end
$$;
grant execute on function public.ro_offer(uuid, boolean, jsonb, jsonb) to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-000000000001"}';
select lives_ok($$ select public.ro_offer('ee100000-0000-0000-0000-000000000005', true) $$,
  'an offer for a posts hire is sent with the switch');
select lives_ok($$ select public.ro_offer('ee100000-0000-0000-0000-000000000006') $$,
  'another is sent the old way, with eight arguments');
-- The prefill's own terms, as the form would send them back, for the content hires.
select lives_ok($$ select public.ro_offer('ee100000-0000-0000-0000-000000000007', true,
                    public.rehire_prefill('ee100000-0000-0000-0000-000000000007') -> 'terms', '[]') $$,
  'a content offer from a hire whose campaign asked for a post is sent with the prefill''s terms and the switch');
select lives_ok($$ select public.ro_offer('ee100000-0000-0000-0000-000000000008', false,
                    (public.rehire_prefill('ee100000-0000-0000-0000-000000000008') -> 'terms') - 'post_on', '[]') $$,
  'a content offer whose terms leave post_on out is sent too');
reset role;

select is((select drafts_required from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000d2005'),
  true, 'an offer sent with the switch stores it');
select is((select drafts_required from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000d2006'),
  false, 'an offer sent the old way stores false');
select is((select drafts_required from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000d2008'),
  false, 'and one sent with false');
select is((select terms -> 'post_on' from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000d2007'),
  '["instagram"]'::jsonb, 'the content offer''s frozen terms carry the source campaign''s post_on');
select is((select terms -> 'post_on' from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000d2008'),
  '[]'::jsonb, 'terms without post_on freeze as none');

-- The refusals around it --------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-000000000001"}';
select throws_ok($$ select public.ro_offer('ee100000-0000-0000-0000-000000000009', false,
                     (public.rehire_prefill('ee100000-0000-0000-0000-000000000009') -> 'terms')
                       || '{"deliverables_per_creator": 10}', '[]') $$,
  'P0001', 'offer_terms_invalid', 'asking for 10 pieces while creators also post is refused (the table''s own check)');
select lives_ok($$ select public.ro_offer('ee100000-0000-0000-0000-000000000010', false,
                     public.rehire_prefill('ee100000-0000-0000-0000-000000000010') -> 'terms', '[]') $$,
  'but 10 pieces with no posting duty is fine');
reset role;

-- Nobody can edit an offer's switch either ------------------------------------------------------------------------
select ok(not has_column_privilege('authenticated', 'public.rehire_offers', 'drafts_required', 'UPDATE')
          and not has_column_privilege('authenticated', 'public.rehire_offers', 'drafts_required', 'INSERT'),
  'signed-in roles hold no write privilege on the offer''s switch');
set local role authenticated;
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-000000000001"}';
select throws_ok($$ update public.rehire_offers set drafts_required = false
                     where creator_id = '00000000-0000-0000-0000-0000000d2005' $$,
  '42501', null, 'the business cannot turn the switch off on an offer it sent');
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-0000000d2005"}';
select throws_ok($$ update public.rehire_offers set drafts_required = false
                     where creator_id = '00000000-0000-0000-0000-0000000d2005' $$,
  '42501', null, 'nor can the creator');
reset role;
select is((select drafts_required from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000d2005'),
  true, 'it still reads true');

-- Accepting an offer ------------------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-0000000d2005"}';
select isnt(public.accept_rehire_offer((select id from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000d2005')),
  null, 'the creator accepts the offer with the switch');
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-0000000d2006"}';
select isnt(public.accept_rehire_offer((select id from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000d2006')),
  null, 'and the one without it');
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-0000000d2007"}';
select isnt(public.accept_rehire_offer((select id from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000d2007'), true),
  null, 'and a content offer with a post_on, ticking the usage terms');
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-0000000d2008"}';
select isnt(public.accept_rehire_offer((select id from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000d2008'), true),
  null, 'and one without');
reset role;

select is((select k.drafts_required from public.campaigns k join public.engagements e on e.campaign_id = k.id
            where e.creator_id = '00000000-0000-0000-0000-0000000d2005' and k.source = 'rehire'),
  true, 'the hidden campaign carries the offer''s switch');
select is((select k.drafts_required from public.campaigns k join public.engagements e on e.campaign_id = k.id
            where e.creator_id = '00000000-0000-0000-0000-0000000d2006' and k.source = 'rehire'),
  false, 'an offer without it makes a campaign without it');
select is((select k.drafts_required from public.campaigns k join public.engagements e on e.campaign_id = k.id
            where e.creator_id = '00000000-0000-0000-0000-0000000d2008' and k.source = 'rehire'),
  false, 'so does the content offer without it');
select is((select k.payment_model::text from public.campaigns k join public.engagements e on e.campaign_id = k.id
            where e.creator_id = '00000000-0000-0000-0000-0000000d2005' and k.source = 'rehire'),
  'fixed', 'the campaign is fixed price');
select throws_ok($$ select pg_temp.submit((select e.id from public.engagements e join public.campaigns k on k.id = e.campaign_id
                                            where e.creator_id = '00000000-0000-0000-0000-0000000d2005' and k.source = 'rehire')) $$,
  'P0001', 'draft_not_approved', 'the hire from the offer with the switch refuses final work without an approved draft');
select lives_ok($$ select pg_temp.submit((select e.id from public.engagements e join public.campaigns k on k.id = e.campaign_id
                                           where e.creator_id = '00000000-0000-0000-0000-0000000d2006' and k.source = 'rehire')) $$,
  'the hire from an offer without it takes final work as it always did');

-- The content offer's posting duty reaches the hidden campaign ------------------------------------------------------------
select is((select t.post_on from public.ugc_campaign_terms t join public.campaigns k on k.id = t.campaign_id
            join public.engagements e on e.campaign_id = k.id
            where e.creator_id = '00000000-0000-0000-0000-0000000d2007' and k.source = 'rehire'),
  array['instagram'], 'the hidden content campaign''s terms carry the source''s post_on');
select is((select t.post_on from public.ugc_campaign_terms t join public.campaigns k on k.id = t.campaign_id
            join public.engagements e on e.campaign_id = k.id
            where e.creator_id = '00000000-0000-0000-0000-0000000d2008' and k.source = 'rehire'),
  '{}'::text[], 'and one without a duty carries none');
select is((select u.terms -> 'post_on' from public.usage_agreements u
            join public.engagements e on e.application_id = u.application_id
            where e.creator_id = '00000000-0000-0000-0000-0000000d2007' and e.campaign_id <> 'ca100000-0000-0000-0000-000000000007'),
  '["instagram"]'::jsonb, 'the creator''s recorded agreement names the platform');

select is((select k.drafts_required from public.campaigns k join public.engagements e on e.campaign_id = k.id
            where e.creator_id = '00000000-0000-0000-0000-0000000d2007' and k.source = 'rehire'),
  true, 'the content offer''s hidden campaign carries the offer''s switch too');
select throws_ok($$ select pg_temp.submit((select e.id from public.engagements e join public.campaigns k on k.id = e.campaign_id
                                            where e.creator_id = '00000000-0000-0000-0000-0000000d2007' and k.source = 'rehire')) $$,
  'P0001', 'draft_not_approved', 'the hire from the content offer with the switch refuses final work without an approved draft');

-- Nothing here touched money ----------------------------------------------------------------------------------------------
select is((select count(*)::int from public.ledger_entries l
            join public.engagements e on e.id = l.engagement_id
            where e.business_id = '00000000-0000-0000-0000-0000000d1001'
              and e.id::text not like 'ee100000%'), 0,
  'no ledger row exists for any hire these functions made');
select is((select count(*)::int from public.engagements e
            where e.business_id = '00000000-0000-0000-0000-0000000d1001'
              and e.id::text not like 'ee100000%' and e.status <> 'awaiting_payment'), 0,
  'and every one of them still waits for payment');

select * from finish();
rollback;
