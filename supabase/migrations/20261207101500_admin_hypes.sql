-- What admins see of fan money (Creator Hub design §6.9,
-- docs/superpowers/specs/2026-12-02-creator-hub-design.md): totals for a
-- period, a filtered list, a per-Hype trail that must add up, creators with
-- debt, and the per-creator early-release switch.
--
-- Every function checks inside that the caller is an admin (not_allowed), as
-- admin_engagement_trail() and admin_ledger() do. Lists never carry the fan's
-- email; the per-Hype trail does, for chargeback evidence.

-- An early release posts one group for all of a creator's held Hypes, so the
-- group can't carry one hype_id. Each released Hype keeps the group's id, so
-- its trail can show where its money went.
alter table public.hypes add column release_group_id uuid;

-- As in 20261207101000_hype_clearing, plus storing the group's id on each
-- released Hype. Same checks, locks, refusals and amounts.
create or replace function public.release_held_hypes_early()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  cfg public.fee_config := public.current_fee_config();
  releasing uuid[];
  held bigint;
  fee bigint;
  lines jsonb;
  release_group uuid;
begin
  if me is null or public.current_user_role() is distinct from 'influencer' then
    raise exception 'creators release Hypes' using errcode = '42501';
  end if;

  perform 1 from public.users u where u.id = me for no key update;

  if exists (select 1 from public.influencer_profiles p
              where p.user_id = me and p.hype_early_release_blocked_at is not null) then
    raise exception 'early_release_blocked' using errcode = 'P0001';
  end if;
  perform public.clear_due_hypes(me);
  if public.wallet_balance(me, 'creator_debt') > 0 then
    raise exception 'debt_outstanding' using errcode = 'P0001';
  end if;

  select array_agg(x.id order by x.id), coalesce(sum(x.net_kobo), 0) into releasing, held
    from (select y.id, y.net_kobo from public.hypes y
           where y.creator_id = me and y.status = 'held' and y.disputed_at is null and y.clears_at > now()
           order by y.id
           for update) x;
  if held = 0 then
    raise exception 'nothing_held' using errcode = 'P0001';
  end if;

  fee := round(held * cfg.hype_early_release_bps / 10000.0)::bigint;
  lines := jsonb_build_array(
    jsonb_build_object('account', 'creator_wallet_held', 'owner', me, 'amount', held));
  if held - fee > 0 then
    lines := lines || jsonb_build_object('account', 'creator_wallet', 'owner', me, 'amount', -(held - fee));
  end if;
  if fee > 0 then
    lines := lines || jsonb_build_object('account', 'platform_revenue', 'amount', -fee);
  end if;
  release_group := public.post_ledger_group('hype_released_early', me, null, null, null, null, null, cfg.id, lines);

  update public.hypes x set status = 'released_early', release_group_id = release_group
   where x.id = any (releasing);
  return jsonb_build_object('heldKobo', held, 'feeKobo', fee, 'releasedKobo', held - fee);
end;
$$;

-- As in 20261113100500_create_audit, plus the Hype events, so groups written
-- in one instant sort in the order the money moves.
create or replace function public.ledger_event_rank(event_type text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case event_type
           when 'payment_received' then 1
           when 'hire_funded' then 1
           when 'hype_received' then 1
           when 'paystack_fee' then 2
           when 'hire_settled' then 3
           when 'hype_cleared' then 3
           when 'hype_released_early' then 3
           when 'hype_reversed' then 4
           when 'hype_debt_paid' then 5
           when 'payout_requested' then 4
           when 'payout_rejected' then 5
           when 'payout_paid' then 5
           when 'payout_failed' then 5
           else 6
         end
$$;

-- As in 20261113100500_create_audit, plus each line's hype_id (the ledger
-- page's CSV carries it). Same filters, paging and order.
create or replace function public.admin_ledger(
  person uuid,
  engagement uuid,
  event_type text,
  from_date date,
  to_date date,
  row_limit integer,
  row_offset integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  page_size integer := greatest(1, least(coalesce(admin_ledger.row_limit, 50), 200));
  skip integer := greatest(0, coalesce(admin_ledger.row_offset, 0));
  result jsonb;
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  with matched as (
    select l.*
      from public.ledger_entries l
     where (admin_ledger.engagement is null or l.engagement_id = admin_ledger.engagement)
       and (admin_ledger.event_type is null or l.event_type = admin_ledger.event_type)
       and (admin_ledger.from_date is null
            or (l.created_at at time zone 'Africa/Lagos')::date >= admin_ledger.from_date)
       and (admin_ledger.to_date is null
            or (l.created_at at time zone 'Africa/Lagos')::date <= admin_ledger.to_date)
       and (admin_ledger.person is null or exists (
             select 1
               from public.ledger_entries m
               left join public.engagements g on g.id = m.engagement_id
               left join public.payouts p on p.id = m.payout_id
              where m.group_id = l.group_id
                and admin_ledger.person in (m.owner_user_id, m.actor_user_id, g.business_id, g.creator_id,
                                            p.user_id)))
  ),
  page as (
    select m.*
      from matched m
     order by m.created_at desc, public.ledger_event_rank(m.event_type) desc, m.group_id, m.account, m.id
     limit page_size offset skip
  )
  select jsonb_build_object(
           'total', (select count(*) from matched),
           'row_limit', page_size,
           'row_offset', skip,
           'rows', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', r.id, 'group_id', r.group_id, 'event_type', r.event_type, 'account', r.account,
                      'owner_user_id', r.owner_user_id, 'owner_name', public.audit_name(r.owner_user_id),
                      'engagement_id', r.engagement_id, 'payment_id', r.payment_id, 'payout_id', r.payout_id,
                      'paystack_reference', r.paystack_reference, 'amount_kobo', r.amount_kobo,
                      'actor_user_id', r.actor_user_id,
                      'actor_name', coalesce(public.audit_name(r.actor_user_id), 'System'),
                      'reason', r.reason, 'fee_config_id', r.fee_config_id, 'hype_id', r.hype_id,
                      'created_at', r.created_at)
                    order by r.created_at desc, public.ledger_event_rank(r.event_type) desc, r.group_id,
                             r.account, r.id)
               from page r
           ), '[]'::jsonb)
         )
    into result;
  return result;
end;
$$;

-- As in 20261207100700_hype_ledger, plus: a note that has something to say
-- (the ledger doesn't balance, or Paystack differs) lists held Hype money
-- and creator debt as their own lines (design §6.9). No note is still no
-- note.
create or replace function public.reconciliation_figures(totals jsonb, paystack_balance_kobo bigint)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  owed_and_earned bigint := coalesce((totals ->> 'escrow')::bigint, 0)
                          + coalesce((totals ->> 'business_wallet')::bigint, 0)
                          + coalesce((totals ->> 'creator_wallet')::bigint, 0)
                          + coalesce((totals ->> 'creator_wallet_held')::bigint, 0)
                          + coalesce((totals ->> 'payout_in_flight')::bigint, 0)
                          + coalesce((totals ->> 'platform_revenue')::bigint, 0);
  other_assets bigint := coalesce((totals ->> 'paystack_fees')::bigint, 0)
                       + coalesce((totals ->> 'creator_debt')::bigint, 0);
  expected bigint := -owed_and_earned - other_assets;
  ledger_sum bigint := owed_and_earned + other_assets + coalesce((totals ->> 'paystack')::bigint, 0);
  difference bigint := paystack_balance_kobo - expected;
  notes text[] := '{}';
begin
  if ledger_sum <> 0 then
    notes := notes || format('Ledger accounts sum to %s kobo, not 0.', ledger_sum);
  end if;
  if difference <> 0 then
    notes := notes || format('Paystack balance differs from expected cash by %s kobo.', difference);
  end if;
  -- When there's something to look at, show the Hype accounts on their own.
  if cardinality(notes) > 0 then
    if coalesce((totals ->> 'creator_wallet_held')::bigint, 0) <> 0 then
      notes := notes || format('Held for Hypes: %s kobo.', -(totals ->> 'creator_wallet_held')::bigint);
    end if;
    if coalesce((totals ->> 'creator_debt')::bigint, 0) <> 0 then
      notes := notes || format('Creator debt: %s kobo.', (totals ->> 'creator_debt')::bigint);
    end if;
  end if;

  return jsonb_build_object(
    'expected_cash_kobo', expected,
    'difference_kobo', difference,
    'ledger_balanced', ledger_sum = 0,
    'note', case when cardinality(notes) > 0 then array_to_string(notes, ' ') end
  );
end;
$$;

-- Totals ------------------------------------------------------------------------------------------

-- For Hypes paid in [from_at, to_at): what fans paid (G), Paystack's charges
-- on those payments, and what the creators were credited (N). Revenue is the
-- platform_revenue moved by Hype events in the period: F + S when paid, early
-- release fees, less what reversals kept back. The rest are balances right
-- now. Hypes never booked (needs_review, unpaid) count only as needsReview.
create function public.admin_hype_totals(from_at timestamptz, to_at timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  with booked as (
    select x.id, x.total_kobo, x.net_kobo
      from public.hypes x
     where x.status in ('held', 'cleared', 'released_early', 'reversed')
       and x.paid_at >= from_at and x.paid_at < to_at
  )
  select jsonb_build_object(
           'collectedKobo', coalesce((select sum(total_kobo) from booked), 0),
           'creatorCreditsKobo', coalesce((select sum(net_kobo) from booked), 0),
           'paystackChargesKobo', coalesce((
             select sum(l.amount_kobo) from public.ledger_entries l
              where l.event_type = 'paystack_fee' and l.account = 'paystack_fees'
                and l.hype_id in (select id from booked)), 0),
           'revenueKobo', coalesce((
             select -sum(l.amount_kobo) from public.ledger_entries l
              where l.account = 'platform_revenue'
                and l.event_type in ('hype_received', 'hype_released_early', 'hype_reversed')
                and l.created_at >= from_at and l.created_at < to_at), 0),
           'heldKobo', coalesce((
             select -sum(l.amount_kobo) from public.ledger_entries l where l.account = 'creator_wallet_held'), 0),
           'debtOutstandingKobo', coalesce((
             select sum(l.amount_kobo) from public.ledger_entries l where l.account = 'creator_debt'), 0),
           'releasedEarlyCount', (select count(*) from public.hypes x where x.status = 'released_early'),
           'reversedCount', (select count(*) from public.hypes x where x.status = 'reversed'),
           'needsReviewCount', (select count(*) from public.hypes x where x.status = 'needs_review'),
           'disputedCount', (select count(*) from public.hypes x
                              where x.disputed_at is not null and x.status <> 'reversed'))
    into result;
  return result;
end;
$$;

-- The list ----------------------------------------------------------------------------------------

-- Hypes, newest first, 50 a page. Every filter is optional (null means any);
-- the dates match when it was paid (when it was started, if never paid).
-- Never the fan's email.
create function public.admin_list_hypes(status public.hype_status, creator uuid, from_at timestamptz,
                                        to_at timestamptz, reference text, page integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  page_size constant integer := 50;
  skip integer := (greatest(1, least(coalesce(admin_list_hypes.page, 1), 100000)) - 1) * page_size;
  result jsonb;
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  with matched as (
    select x.*, coalesce(x.paid_at, x.created_at) as happened_at
      from public.hypes x
     where (admin_list_hypes.status is null or x.status = admin_list_hypes.status)
       and (admin_list_hypes.creator is null or x.creator_id = admin_list_hypes.creator)
       and (admin_list_hypes.from_at is null or coalesce(x.paid_at, x.created_at) >= admin_list_hypes.from_at)
       and (admin_list_hypes.to_at is null or coalesce(x.paid_at, x.created_at) < admin_list_hypes.to_at)
       and (admin_list_hypes.reference is null or x.reference = lower(btrim(admin_list_hypes.reference)))
  ),
  shown as (
    select m.* from matched m order by m.happened_at desc, m.id limit page_size offset skip
  )
  select jsonb_build_object(
           'total', (select count(*) from matched),
           'page_size', page_size,
           'rows', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', s.id, 'reference', s.reference, 'creator_id', s.creator_id,
                      'creator_name', p.display_name, 'creator_handle', p.slug,
                      'amount_kobo', s.amount_kobo, 'charge_kobo', s.charge_kobo, 'fee_kobo', s.fee_kobo,
                      'net_kobo', s.net_kobo, 'total_kobo', s.total_kobo, 'status', s.status,
                      'paid_at', s.paid_at, 'clears_at', s.clears_at, 'created_at', s.created_at,
                      'disputed', s.disputed_at is not null and s.status <> 'reversed')
                    order by s.happened_at desc, s.id)
               from shown s
               left join public.influencer_profiles p on p.user_id = s.creator_id
           ), '[]'::jsonb))
    into result;
  return result;
end;
$$;

-- The trail ---------------------------------------------------------------------------------------

-- One Hype and every ledger group that moved its money, oldest first: its own
-- groups (hype_id) and, if it was released early, the shared release group.
-- adds_up holds when every group balances and the Hype's own held money is
-- where its status says: still held for held; gone for cleared and reversed
-- (unless the reversal came after an early release, whose group moved it);
-- moved by the release group for released_early; never booked otherwise.
create function public.admin_hype_trail(hype uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  h public.hypes;
  group_ids uuid[];
  own_held bigint;
  received integer;
  cash_in bigint;
  balanced boolean;
  adds_up boolean;
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  select * into h from public.hypes x where x.id = admin_hype_trail.hype;
  if h.id is null then
    raise exception 'no_such_hype' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(distinct l.group_id), '{}') into group_ids
    from public.ledger_entries l
   where l.hype_id = h.id or (h.release_group_id is not null and l.group_id = h.release_group_id);

  select coalesce(-sum(l.amount_kobo), 0) into own_held
    from public.ledger_entries l where l.hype_id = h.id and l.account = 'creator_wallet_held';
  select count(distinct l.group_id), coalesce(sum(l.amount_kobo) filter (where l.account = 'paystack'), 0)
    into received, cash_in
    from public.ledger_entries l where l.hype_id = h.id and l.event_type = 'hype_received';
  select not exists (
           select 1 from public.ledger_entries l where l.group_id = any (group_ids)
            group by l.group_id having sum(l.amount_kobo) <> 0)
    into balanced;

  adds_up := balanced and case
    when h.status in ('held', 'cleared', 'released_early', 'reversed') and (received <> 1 or cash_in <> h.total_kobo)
      then false
    when h.status = 'held' then own_held = h.net_kobo
    when h.status = 'cleared' then own_held = 0
    when h.status = 'released_early' then own_held = h.net_kobo and h.release_group_id = any (group_ids)
    when h.status = 'reversed' then
      own_held = case when h.release_group_id is null then 0 else h.net_kobo end
      and exists (select 1 from public.ledger_entries l where l.hype_id = h.id and l.event_type = 'hype_reversed')
    else cardinality(group_ids) = 0
  end;

  return jsonb_build_object(
    'hype', jsonb_build_object(
      'id', h.id, 'reference', h.reference, 'creator_id', h.creator_id,
      'creator_name', public.audit_name(h.creator_id),
      'creator_handle', (select p.slug from public.influencer_profiles p where p.user_id = h.creator_id),
      'amount_kobo', h.amount_kobo, 'charge_kobo', h.charge_kobo, 'fee_kobo', h.fee_kobo,
      'net_kobo', h.net_kobo, 'total_kobo', h.total_kobo, 'status', h.status,
      'supporter_name', h.supporter_name, 'anonymous', h.anonymous, 'message', h.message, 'email', h.email,
      'paid_at', h.paid_at, 'clears_at', h.clears_at, 'disputed_at', h.disputed_at,
      'reversed_at', h.reversed_at, 'hidden_from_supporters', h.hidden_from_supporters,
      'fee_config_id', h.fee_config_id, 'created_at', h.created_at),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
               'group_id', g.group_id, 'event_type', g.event_type, 'created_at', g.created_at,
               'actor_name', coalesce(public.audit_name(g.actor_user_id), 'System'),
               'reason', g.reason, 'paystack_reference', g.paystack_reference,
               'shared', g.group_id = h.release_group_id, 'lines', g.lines)
             order by g.created_at, public.ledger_event_rank(g.event_type), g.group_id)
        from (
          select l.group_id, l.event_type, min(l.created_at) as created_at, l.actor_user_id, l.reason,
                 l.paystack_reference,
                 jsonb_agg(jsonb_build_object(
                   'account', l.account, 'owner_name', public.audit_name(l.owner_user_id),
                   'amount_kobo', l.amount_kobo)
                 order by l.account, l.id) as lines
            from public.ledger_entries l
           where l.group_id = any (group_ids)
           group by l.group_id, l.event_type, l.actor_user_id, l.reason, l.paystack_reference
        ) g
    ), '[]'::jsonb),
    'adds_up', adds_up);
end;
$$;

-- Debts and the early-release switch --------------------------------------------------------------

-- Creators who owe debt or whose early release is blocked, most owed first.
create function public.admin_creator_debts()
returns table (creator_id uuid, display_name text, handle text, debt_kobo bigint,
               early_release_blocked boolean, blocked_reason text, blocked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  return query
    select p.user_id, p.display_name, p.slug, coalesce(d.debt, 0)::bigint,
           p.hype_early_release_blocked_at is not null, p.hype_early_release_blocked_reason,
           p.hype_early_release_blocked_at
      from public.influencer_profiles p
      left join (
        select l.owner_user_id, sum(l.amount_kobo) as debt
          from public.ledger_entries l where l.account = 'creator_debt'
         group by l.owner_user_id
      ) d on d.owner_user_id = p.user_id
     where coalesce(d.debt, 0) > 0 or p.hype_early_release_blocked_at is not null
     order by coalesce(d.debt, 0) desc, p.display_name;
end;
$$;

-- Turns a creator's early release off (with a reason of 3 to 500 characters)
-- or back on. Refusals (P0001): not_allowed, block_reason_required,
-- no_such_creator.
create function public.admin_set_early_release_block(creator uuid, blocked boolean, reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  why text := btrim(coalesce(reason, ''));
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if blocked and char_length(why) not between 3 and 500 then
    raise exception 'block_reason_required' using errcode = 'P0001';
  end if;

  update public.influencer_profiles p
     set hype_early_release_blocked_at = case when blocked then now() end,
         hype_early_release_blocked_reason = case when blocked then why end
   where p.user_id = creator;
  if not found then
    raise exception 'no_such_creator' using errcode = 'P0001';
  end if;
end;
$$;

-- Grants -------------------------------------------------------------------------------------------

revoke all on function public.admin_hype_totals(timestamptz, timestamptz) from public, anon;
revoke all on function public.admin_list_hypes(public.hype_status, uuid, timestamptz, timestamptz, text, integer)
  from public, anon;
revoke all on function public.admin_hype_trail(uuid) from public, anon;
revoke all on function public.admin_creator_debts() from public, anon;
revoke all on function public.admin_set_early_release_block(uuid, boolean, text) from public, anon;

grant execute on function public.admin_hype_totals(timestamptz, timestamptz) to authenticated;
grant execute on function public.admin_list_hypes(public.hype_status, uuid, timestamptz, timestamptz, text, integer)
  to authenticated;
grant execute on function public.admin_hype_trail(uuid) to authenticated;
grant execute on function public.admin_creator_debts() to authenticated;
grant execute on function public.admin_set_early_release_block(uuid, boolean, text) to authenticated;
