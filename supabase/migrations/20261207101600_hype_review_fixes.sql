-- Fixes from the Creator Hub's final review (2026-12-03).
--
-- reverse_hype: a chargeback that refunds the fan less than they paid takes
-- back only what was refunded, up to the creator's share N (design §6.1: the
-- reversed amount comes out of the creator's balance). Before, the creator
-- always gave back all of N and the difference was booked as Pitchype's
-- revenue. A full refund is unchanged. A held Hype's whole share still leaves
-- the hold, because a reversed Hype never clears; what wasn't taken back goes
-- to the creator's wallet in the same group.
--
-- release_held_hypes_early: takes the held amount the creator was shown and
-- refuses amount_changed when it differs, so the 3% is never charged on money
-- they didn't see (as approve_application_at_rate refuses rate_changed).
-- Otherwise as in 20261207101500_admin_hypes.

create or replace function public.reverse_hype(reference text, event_key text, refunded_kobo bigint,
                                    chargeback_fee_kobo bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  h public.hypes;
  from_held bigint := 0;
  from_wallet bigint := 0;
  to_debt bigint := 0;
  to_wallet bigint := 0;
  taken bigint;
  revenue bigint;
  why text;
  lines jsonb;
begin
  if refunded_kobo is null or refunded_kobo < 0 or chargeback_fee_kobo is null or chargeback_fee_kobo < 0 then
    raise exception 'invalid_reversal' using errcode = '22023';
  end if;

  insert into public.payment_events (event_key, payload)
  values (reverse_hype.event_key, '{}'::jsonb)
  on conflict do nothing;
  if not found then
    return jsonb_build_object('result', 'duplicate');
  end if;

  select * into h from public.hypes x where x.reference = reverse_hype.reference;
  if h.id is null then
    return jsonb_build_object('result', 'unknown_reference');
  end if;
  perform 1 from public.users u where u.id = h.creator_id for no key update;
  select * into h from public.hypes x where x.id = h.id for update;
  if h.status = 'reversed' then
    return jsonb_build_object('result', 'duplicate');
  end if;
  if h.status not in ('held', 'cleared', 'released_early') then
    raise warning 'hype % lost a dispute but was never booked (status %)', h.reference, h.status;
    return jsonb_build_object('result', 'not_paid');
  end if;

  -- The creator gives back what the fan got back, up to their share: all of
  -- N on a full refund, less on a partial one.
  taken := least(h.net_kobo, refunded_kobo);
  if h.status = 'held' then
    -- The whole share leaves the hold (a reversed Hype never clears); what
    -- wasn't taken back goes to the wallet.
    from_held := h.net_kobo;
    to_wallet := h.net_kobo - taken;
  else
    from_wallet := least(taken, greatest(public.wallet_balance(h.creator_id, 'creator_wallet'), 0));
    to_debt := taken - from_wallet;
  end if;
  -- (F + S) when Paystack refunded exactly what the fan paid; 0 when it
  -- refunded no more than N; above G, the extra is Pitchype's loss.
  revenue := refunded_kobo - taken;
  if refunded_kobo <> h.total_kobo then
    why := 'Paystack refunded a different amount';
  end if;

  lines := '[]'::jsonb;
  if from_held > 0 then
    lines := lines || jsonb_build_object('account', 'creator_wallet_held', 'owner', h.creator_id, 'amount', from_held);
  end if;
  if from_wallet > 0 then
    lines := lines || jsonb_build_object('account', 'creator_wallet', 'owner', h.creator_id, 'amount', from_wallet);
  end if;
  if to_wallet > 0 then
    lines := lines || jsonb_build_object('account', 'creator_wallet', 'owner', h.creator_id, 'amount', -to_wallet);
  end if;
  if to_debt > 0 then
    lines := lines || jsonb_build_object('account', 'creator_debt', 'owner', h.creator_id, 'amount', to_debt);
  end if;
  if revenue <> 0 then
    lines := lines || jsonb_build_object('account', 'platform_revenue', 'amount', revenue);
  end if;
  if refunded_kobo > 0 then
    lines := lines || jsonb_build_object('account', 'paystack', 'amount', -refunded_kobo);
  end if;
  if chargeback_fee_kobo > 0 then
    lines := lines
      || jsonb_build_object('account', 'paystack', 'amount', -chargeback_fee_kobo)
      || jsonb_build_object('account', 'paystack_fees', 'amount', chargeback_fee_kobo);
  end if;

  perform public.post_ledger_group('hype_reversed', null, why, null, null, null, h.reference, h.fee_config_id,
                                   lines, h.id);
  update public.hypes x set status = 'reversed', reversed_at = now() where x.id = h.id;

  return jsonb_build_object('result', 'reversed', 'takenFromHeld', from_held - to_wallet,
                            'takenFromWallet', from_wallet, 'addedToDebt', to_debt);
end;
$$;

drop function public.release_held_hypes_early();

create function public.release_held_hypes_early(expected_held_kobo bigint)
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
  -- The creator confirmed a fee on the amount they were shown. A Hype that
  -- arrived (or cleared) since changes it: they look again.
  if expected_held_kobo is distinct from held then
    raise exception 'amount_changed' using errcode = 'P0001';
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

revoke all on function public.release_held_hypes_early(bigint) from public, anon;
grant execute on function public.release_held_hypes_early(bigint) to authenticated;
