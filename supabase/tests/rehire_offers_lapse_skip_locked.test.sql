-- Proves the lapse after migration 20261221100300 (`for update skip locked`):
-- it still lapses exactly the due pending offers, tells each business once,
-- leaves live and decided offers alone, can be limited to one person, is safe
-- to run again, and keeps its grants. That it skips an offer another session is
-- holding is proved by scripts/money-race.mjs (scenario 52), because one
-- session cannot hold a lock against itself.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000da001', 'fd000000-0000-0000-0000-0000000da001', 'biz1.rehirelapse@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000da002', 'fd000000-0000-0000-0000-0000000da002', 'biz2.rehirelapse@example.com', 'business');
insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000db' || lpad(n::text, 3, '0'))::uuid,
       ('fd000000-0000-0000-0000-0000000db' || lpad(n::text, 3, '0'))::uuid,
       'cre' || n || '.rehirelapse@example.com', 'influencer'
  from generate_series(1, 5) n;
insert into public.business_profiles (user_id, business_name, contact_name, state, city)
select u.id, 'Biz ' || right(u.id::text, 4), 'Contact', 'Lagos', 'Ikeja'
  from public.users u where u.email like 'biz%.rehirelapse@example.com';
insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published)
select u.id, 'Creator ' || right(u.id::text, 3), 'Oyo', 'Ibadan', 'cre-lapse-' || right(u.id::text, 3), '{fashion}', true
  from public.users u where u.email like 'cre%.rehirelapse@example.com';

-- A settled hire per offer (the offers' source).
create function public.rt_hire(n integer, biz uuid, cre uuid)
returns uuid
language plpgsql
as $$
declare
  suffix text := lpad(n::text, 12, '0');
  camp uuid := ('ca000000-0000-0000-0000-' || suffix)::uuid;
  app uuid := ('ad000000-0000-0000-0000-' || suffix)::uuid;
  eng uuid := ('ee000000-0000-0000-0000-' || suffix)::uuid;
begin
  insert into public.campaigns (id, business_id, status, campaign_type, title, brief, price_kobo, places,
                                applications_close_on, deliver_by, published_at, submitted_at)
  values (camp, biz, 'in_progress', 'influencer', 'Earlier job ' || n,
          'The brief of the earlier job, long enough.', 6000000, 1,
          public.lagos_today() - 5, public.lagos_today() - 1, now(), now());
  insert into public.campaign_platforms (campaign_id, platform, min_followers) values (camp, 'instagram', '1k_5k');
  insert into public.campaign_deliverables (campaign_id, position, platform, kind, quantity)
  values (camp, 1, 'instagram', 'reel', 2);
  insert into public.applications (id, campaign_id, creator_id, status) values (app, camp, cre, 'approved');
  insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, status,
                                  agreed_price_kobo, pay_by, settled_at, settle_outcome, released_kobo, refunded_kobo)
  values (eng, app, camp, biz, cre, 'accepted', 6000000, now() + interval '48 hours',
          now() - interval '2 days', 'release', 6000000, 0);
  return eng;
end;
$$;

select public.rt_hire(n, '00000000-0000-0000-0000-0000000da001'::uuid,
                      ('00000000-0000-0000-0000-0000000db' || lpad(n::text, 3, '0'))::uuid)
  from generate_series(1, 5) n;

-- Offers: c1 and c2 are past their time, c3 is live, c4 was declined long ago
-- (past its time too, but decided), c5 is due and belongs to business 2's pair.
create function public.rt_offer(n integer, st text, expires interval)
returns void
language sql
as $$
  insert into public.rehire_offers (business_id, creator_id, source_engagement_id, campaign_type, title, brief,
                                    deliverables, price_kobo, deliver_by, status, expires_at, created_at)
  values ('00000000-0000-0000-0000-0000000da001',
          ('00000000-0000-0000-0000-0000000db' || lpad(n::text, 3, '0'))::uuid,
          ('ee000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
          'influencer', 'Offer ' || n, 'The brief of an offer, long enough.',
          '[{"platform":"instagram","kind":"reel","quantity":1}]', 6000000, public.lagos_today() + 10,
          st::public.rehire_offer_status, now() + expires, now() - interval '6 days')
$$;
select public.rt_offer(1, 'pending', interval '-1 second');
select public.rt_offer(2, 'pending', interval '-1 hour');
select public.rt_offer(3, 'pending', interval '2 days');
select public.rt_offer(4, 'declined', interval '-1 day');

select ok((select prosrc ilike '%for update skip locked%' from pg_proc
            where oid = 'public.lapse_due_rehire_offers(uuid)'::regprocedure),
  'the lapse selects its rows with for update skip locked');
select ok(not has_function_privilege('service_role', 'public.lapse_due_rehire_offers(uuid)', 'execute')
      and not has_function_privilege('authenticated', 'public.lapse_due_rehire_offers(uuid)', 'execute')
      and not has_function_privilege('anon', 'public.lapse_due_rehire_offers(uuid)', 'execute'),
  'no role may call the internal lapse');
select ok(has_function_privilege('service_role', 'public.lapse_rehire_offers()', 'execute')
      and not has_function_privilege('authenticated', 'public.lapse_rehire_offers()', 'execute'),
  'only the service role runs the daily lapse');

-- Limited to one person first: c1's offer only.
select is(public.lapse_due_rehire_offers('00000000-0000-0000-0000-0000000db001'), 1,
  'limited to one creator it lapses only that creator''s due offer');
select is((select status::text from public.rehire_offers where title = 'Offer 2'), 'pending',
  'the other due offer is left for the daily run');

select is(public.lapse_rehire_offers(), 1, 'the daily run lapses the remaining due offer');
select is((select string_agg(title || ':' || status, ',' order by title) from public.rehire_offers),
  'Offer 1:lapsed,Offer 2:lapsed,Offer 3:pending,Offer 4:declined',
  'due pending offers are lapsed; a live one and a decided one are untouched');
select ok((select count(*) = 2 from public.rehire_offers where status = 'lapsed' and decided_at is not null),
  'each lapsed offer has the time it lapsed');
select is(public.lapse_rehire_offers(), 0, 'running it again lapses nothing');
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000da001' and kind = 'rehire_offer_lapsed'), 2,
  'the business is told once per lapsed offer, not again on the second run');
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000da001' and kind = 'rehire_offer_lapsed'
              and data ->> 'title' = 'Offer 1'), 1,
  'the notice names the offer');
select is((select count(*)::int from public.notifications
            where user_id::text like '00000000-0000-0000-0000-0000000db%'), 0,
  'the creators are not told when an offer runs out');
select ok(public.lapse_due_rehire_offers('00000000-0000-0000-0000-0000000da002') = 0,
  'limited to a business with no offers it finds nothing');

select * from finish();
rollback;
