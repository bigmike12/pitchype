-- Pay for several hires with one card payment (design:
-- docs/superpowers/specs/2026-12-18-pay-all-hires-design.md).
--
-- Until now each hire is paid on its own: ten approved creators means ten trips
-- to Paystack, ten charges and ten Paystack fees. A batch is ONE Paystack
-- transaction that funds 2 to 20 of a business's hires at once.
--
-- How it stays safe: nothing about paying a single hire changes. A batch is
-- made of ordinary `payments` rows, one per hire, each with its own total and
-- business fee exactly as start_payment() would make them; the batch only
-- adds the one Paystack reference and the one card charge over them. When
-- Paystack confirms the charge, record_batch_payment() hands each hire's
-- payment to the existing record_card_payment(), unchanged, with that hire's
-- own amount and its share of Paystack's fee. So funding, stranding, the
-- ledger groups, notifications and the fault-refund maths are the ones already
-- tested.
--
-- Invariants this migration protects:
--   1. Every kobo Paystack collected is in the ledger, hire by hire: the sum of
--      the per-hire cash-in groups equals what Paystack collected. Extra
--      collected (Paystack passing its charge on) goes to the business wallet
--      through the last hire's payment, as record_card_payment already does.
--   2. Paystack's fee is shared across the hires in proportion to what each
--      paid by card (the last hire takes the rounding), so each hire's
--      "Paystack charge of the payment that funded it" is real and the
--      creator-fault refund stays break-even. One charge on the whole is never
--      more than the charges on the parts (1.5% plus one flat ₦100, capped), so
--      each hire's share stays below its business fee.
--   3. Paying less than the batch asked for funds nothing and records nothing
--      (batch_underpaid): a person looks, as with any impossible payment.
--   4. Idempotent: the batch's event key is stored first; a repeat answers
--      'duplicate'. Each hire's own event key is derived from it.
--   5. Lock order is the existing one: the business's users row first, then
--      the hires' engagements in id order, then each payment. Every function
--      that touches one hire's payment takes the business row first, so a
--      batch and a single payment on one of its hires cannot deadlock.
--   6. A hire that can no longer be funded when the money arrives (lapsed,
--      cancelled, or paid another way) has its share stranded into the
--      business wallet, as for a single payment; the rest are funded.
--   7. Paying by card only, in this first version: a business with money in its
--      wallet pays its hires one by one so the wallet is used first (CLAUDE.md
--      §6.3). Refused with `wallet_has_balance`.

create table public.payment_batches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.users (id) on delete restrict,
  -- pit_bt_<uuid without dashes>; sent to Paystack as the transaction reference.
  reference text not null unique,
  -- What the card is charged: the sum of the hires' totals.
  card_total_kobo bigint not null check (card_total_kobo > 0),
  status text not null default 'initiated' check (status in ('initiated', 'succeeded')),
  -- What Paystack actually charged, from the verified transaction.
  paystack_fee_kobo bigint check (paystack_fee_kobo is null or paystack_fee_kobo >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint payment_batches_reference_check check (reference ~ '^pit_bt_[0-9a-f]{32}$')
);

create index payment_batches_business_idx on public.payment_batches (business_id, created_at desc);

alter table public.payments
  add column batch_id uuid references public.payment_batches (id) on delete restrict;
create index payments_batch_idx on public.payments (batch_id) where batch_id is not null;

alter table public.payment_batches enable row level security;

create policy "Payment batches: the paying business, admins"
  on public.payment_batches for select to authenticated
  using (business_id = (select public.current_user_id())
         or (select public.current_user_role()) = 'admin');

revoke all on table public.payment_batches from anon, authenticated, service_role;
grant select on table public.payment_batches to authenticated;

-- Starting a batch --------------------------------------------------------------------------------

create function public.start_batch_payment(engagements uuid[], fee_notice_seen boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  my_email text;
  cfg public.fee_config := public.current_fee_config();
  ids uuid[];
  e public.engagements;
  seen integer := 0;
  fee bigint;
  total bigint;
  card_total bigint := 0;
  new_batch public.payment_batches;
begin
  if me is null or public.current_user_role() is distinct from 'business' then
    raise exception 'businesses pay for hires' using errcode = '42501';
  end if;
  if fee_notice_seen is not true then
    raise exception 'fee_notice_required' using errcode = '22023';
  end if;

  select array_agg(distinct x) into ids from unnest(engagements) as x where x is not null;
  if ids is null or cardinality(ids) not between 2 and 20 then
    raise exception 'batch_size' using errcode = 'P0001';
  end if;

  -- Business row first, then the hires in id order (see invariant 5).
  select u.email into my_email from public.users u where u.id = me for no key update;
  if public.wallet_balance(me, 'business_wallet') > 0 then
    raise exception 'wallet_has_balance' using errcode = 'P0001';
  end if;

  for e in
    select x.* from public.engagements x where x.id = any (ids) order by x.id for update
  loop
    seen := seen + 1;
    if e.business_id is distinct from me then
      raise exception 'no_such_engagement' using errcode = 'P0001';
    end if;
    if e.status <> 'awaiting_payment' or now() > e.pay_by then
      raise exception 'engagement_locked' using errcode = 'P0001';
    end if;
    fee := public.fee_kobo(e.agreed_price_kobo, cfg.business_fee_bps, cfg.min_fee_kobo);
    card_total := card_total + e.agreed_price_kobo + fee;
  end loop;
  if seen <> cardinality(ids) then
    raise exception 'no_such_engagement' using errcode = 'P0001';
  end if;

  insert into public.payment_batches (business_id, reference, card_total_kobo)
  values (me, 'pit_bt_' || replace(gen_random_uuid()::text, '-', ''), card_total)
  returning * into new_batch;

  for e in
    select x.* from public.engagements x where x.id = any (ids) order by x.id
  loop
    fee := public.fee_kobo(e.agreed_price_kobo, cfg.business_fee_bps, cfg.min_fee_kobo);
    total := e.agreed_price_kobo + fee;
    -- A payment still waiting for this hire is superseded; if it succeeds later
    -- it is stranded, as when a second single payment is started.
    update public.payments x
       set status = 'failed', updated_at = now()
     where x.engagement_id = e.id and x.status = 'initiated';
    insert into public.payments (engagement_id, reference, total_kobo, business_fee_kobo, fee_config_id,
                                 card_amount_kobo, wallet_part_kobo, fee_notice_seen_at, batch_id)
    values (e.id, 'pit_' || replace(gen_random_uuid()::text, '-', ''), total, fee, cfg.id,
            total, 0, now(), new_batch.id);
  end loop;

  return jsonb_build_object(
    'batch_id', new_batch.id,
    'reference', new_batch.reference,
    'card_amount_kobo', new_batch.card_total_kobo,
    'hires', cardinality(ids),
    'email', my_email
  );
end;
$$;

-- For the server (webhook and the return page) -------------------------------------------------------

-- Records a batch charge Paystack has confirmed (the caller verified it with
-- Paystack first). Returns jsonb: result 'funded' (at least one hire funded),
-- 'stranded' (none could be, all went to the wallet) or 'duplicate', with the
-- number of hires funded and stranded.
create function public.record_batch_payment(
  reference text,
  paid_kobo bigint,
  paystack_fee_kobo bigint,
  event_key text,
  payload jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  b public.payment_batches;
  m public.payments;
  members integer;
  i integer := 0;
  extra bigint;
  fee_left bigint;
  share bigint;
  paid_member bigint;
  outcome text;
  funded integer := 0;
  stranded integer := 0;
begin
  insert into public.payment_events (event_key, payload)
  values (record_batch_payment.event_key, coalesce(record_batch_payment.payload, '{}'::jsonb))
  on conflict do nothing;
  if not found then
    return jsonb_build_object('result', 'duplicate', 'funded', 0, 'stranded', 0);
  end if;

  select * into b from public.payment_batches x where x.reference = record_batch_payment.reference;
  if b.id is null then
    raise exception 'no_such_payment' using errcode = 'P0001';
  end if;

  -- The business first, then the hires in id order, then the batch.
  perform 1 from public.users u where u.id = b.business_id for no key update;
  perform 1 from public.engagements g
   where g.id in (select p.engagement_id from public.payments p where p.batch_id = b.id)
   order by g.id for update;
  select * into b from public.payment_batches x where x.id = b.id for update;

  if b.status = 'succeeded' then
    return jsonb_build_object('result', 'duplicate', 'funded', 0, 'stranded', 0);
  end if;
  if paid_kobo is null or paid_kobo <= 0 then
    raise exception 'invalid_paid_amount' using errcode = '22023';
  end if;
  if paystack_fee_kobo is null or paystack_fee_kobo < 0 or paystack_fee_kobo > paid_kobo then
    raise exception 'invalid_paystack_fee' using errcode = '22023';
  end if;
  -- Less than the batch asked for funds nothing (invariant 3). Raising undoes
  -- the event key above, so nothing is stored.
  if paid_kobo < b.card_total_kobo then
    raise exception 'batch_underpaid' using errcode = 'P0001';
  end if;

  extra := paid_kobo - b.card_total_kobo;
  fee_left := paystack_fee_kobo;
  select count(*) into members from public.payments p where p.batch_id = b.id;

  for m in
    select p.* from public.payments p where p.batch_id = b.id order by p.engagement_id
  loop
    i := i + 1;
    if i = members then
      -- The last hire takes the rounding of the fee and any extra collected.
      share := fee_left;
      paid_member := m.card_amount_kobo + extra;
    else
      share := floor(paystack_fee_kobo::numeric * m.card_amount_kobo / b.card_total_kobo)::bigint;
      paid_member := m.card_amount_kobo;
    end if;
    fee_left := fee_left - share;

    outcome := public.record_card_payment(
      m.reference, paid_member, share,
      record_batch_payment.event_key || ':' || m.reference,
      coalesce(record_batch_payment.payload, '{}'::jsonb));
    if outcome = 'funded' then
      funded := funded + 1;
    elsif outcome = 'stranded' then
      stranded := stranded + 1;
    end if;
  end loop;

  update public.payment_batches x
     set status = 'succeeded', paystack_fee_kobo = record_batch_payment.paystack_fee_kobo, updated_at = now()
   where x.id = b.id;

  return jsonb_build_object('result', case when funded > 0 then 'funded' else 'stranded' end,
                            'funded', funded, 'stranded', stranded);
end;
$$;

-- What a batch did, for its return page: one row per hire. Only the business
-- that paid (or an admin) can read it.
create function public.batch_payment_summary(batch_reference text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b public.payment_batches;
begin
  select * into b from public.payment_batches x where x.reference = batch_reference;
  if b.id is null
     or (b.business_id is distinct from public.current_user_id()
         and public.current_user_role() is distinct from 'admin') then
    raise exception 'no_such_payment' using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'status', b.status,
    'card_amount_kobo', b.card_total_kobo,
    'hires', coalesce((
      select jsonb_agg(jsonb_build_object(
               'engagement_id', g.id,
               'campaign_title', k.title,
               'creator_name', coalesce(i.display_name, 'Creator'),
               'funded', g.funded_at is not null,
               'payment_succeeded', p.status = 'succeeded')
             order by g.id)
        from public.payments p
        join public.engagements g on g.id = p.engagement_id
        join public.campaigns k on k.id = g.campaign_id
        left join public.influencer_profiles i on i.user_id = g.creator_id
       where p.batch_id = b.id), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.start_batch_payment(uuid[], boolean) from public, anon;
revoke all on function public.record_batch_payment(text, bigint, bigint, text, jsonb)
  from public, anon, authenticated;
revoke all on function public.batch_payment_summary(text) from public, anon;

grant execute on function public.start_batch_payment(uuid[], boolean) to authenticated;
grant execute on function public.record_batch_payment(text, bigint, bigint, text, jsonb) to service_role;
grant execute on function public.batch_payment_summary(text) to authenticated;
