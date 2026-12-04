-- Hype chargebacks and creator debt (Creator Hub design §6.7,
-- docs/superpowers/specs/2026-12-02-creator-hub-design.md).
--
-- The server verifies each Paystack dispute event by fetching the dispute
-- (src/lib/payments.ts), then calls one of these. Every one stores the event
-- key first, so a repeat (Paystack reminds every 4 hours) changes nothing.
--
-- Invariants:
--   - A Hype is reversed at most once, in one balanced hype_reversed group.
--   - The creator's share N comes back from held money if still held, else
--     from the wallet down to zero; the rest becomes creator_debt. No wallet
--     goes below zero.
--   - Pitchype's part (F + S) and Paystack's chargeback fee are Pitchype's
--     loss. Cash out is what Paystack refunded; any difference from what the
--     fan paid lands in platform_revenue with a reason.
--   - Debt is paid only by clearing Hypes (20261207101000) or by the creator
--     from their wallet here. Settling hires never touches it.
--   - Lock order: the creator's users row, then the Hype.

-- Marks a Hype as disputed, so it stops clearing. Answers disputed,
-- duplicate or unknown_reference.
create function public.mark_hype_disputed(reference text, event_key text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  h public.hypes;
begin
  insert into public.payment_events (event_key, payload)
  values (mark_hype_disputed.event_key, '{}'::jsonb)
  on conflict do nothing;
  if not found then
    return 'duplicate';
  end if;

  select * into h from public.hypes x where x.reference = mark_hype_disputed.reference;
  if h.id is null then
    return 'unknown_reference';
  end if;
  perform 1 from public.users u where u.id = h.creator_id for no key update;
  select * into h from public.hypes x where x.id = h.id for update;
  if h.status = 'reversed' or h.disputed_at is not null then
    return 'duplicate';
  end if;

  update public.hypes x set disputed_at = now() where x.id = h.id;
  return 'disputed';
end;
$$;

-- A dispute Pitchype won: the mark goes and a held Hype clears as usual.
-- Answers resolved, duplicate or unknown_reference.
create function public.clear_hype_dispute(reference text, event_key text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  h public.hypes;
begin
  insert into public.payment_events (event_key, payload)
  values (clear_hype_dispute.event_key, '{}'::jsonb)
  on conflict do nothing;
  if not found then
    return 'duplicate';
  end if;

  select * into h from public.hypes x where x.reference = clear_hype_dispute.reference;
  if h.id is null then
    return 'unknown_reference';
  end if;
  perform 1 from public.users u where u.id = h.creator_id for no key update;
  select * into h from public.hypes x where x.id = h.id for update;
  if h.status = 'reversed' or h.disputed_at is null then
    return 'duplicate';
  end if;

  update public.hypes x set disputed_at = null where x.id = h.id;
  return 'resolved';
end;
$$;

-- A dispute Pitchype lost: Paystack refunded `refunded_kobo` to the fan and
-- took `chargeback_fee_kobo`. Answers {"result": "reversed", takenFromHeld,
-- takenFromWallet, addedToDebt}, or {"result": "duplicate" |
-- "unknown_reference" | "not_paid"} with nothing written. A Hype whose
-- payment was never booked (needs_review, started, abandoned) has nothing to
-- reverse: an admin handles it by hand.
create function public.reverse_hype(reference text, event_key text, refunded_kobo bigint,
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

  if h.status = 'held' then
    from_held := h.net_kobo;
  else
    from_wallet := least(h.net_kobo, greatest(public.wallet_balance(h.creator_id, 'creator_wallet'), 0));
    to_debt := h.net_kobo - from_wallet;
  end if;
  -- (F + S) when Paystack refunded exactly what the fan paid; otherwise the
  -- difference is Pitchype's gain or loss too.
  revenue := refunded_kobo - h.net_kobo;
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

  return jsonb_build_object('result', 'reversed', 'takenFromHeld', from_held,
                            'takenFromWallet', from_wallet, 'addedToDebt', to_debt);
end;
$$;

-- The signed-in creator pays what they can of their debt from their wallet
-- ("Clear it from my balance"). Refusals (P0001): no_debt, nothing_to_pay.
create function public.pay_creator_debt()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  debt bigint;
  paying bigint;
begin
  if me is null or public.current_user_role() is distinct from 'influencer' then
    raise exception 'creators pay creator debt' using errcode = '42501';
  end if;
  perform 1 from public.users u where u.id = me for no key update;

  debt := public.wallet_balance(me, 'creator_debt');
  if debt <= 0 then
    raise exception 'no_debt' using errcode = 'P0001';
  end if;
  paying := least(debt, greatest(public.wallet_balance(me, 'creator_wallet'), 0));
  if paying <= 0 then
    raise exception 'nothing_to_pay' using errcode = 'P0001';
  end if;

  perform public.post_ledger_group('hype_debt_paid', me, null, null, null, null, null, null,
    jsonb_build_array(
      jsonb_build_object('account', 'creator_wallet', 'owner', me, 'amount', paying),
      jsonb_build_object('account', 'creator_debt', 'owner', me, 'amount', -paying)));
  return jsonb_build_object('paidKobo', paying, 'debtKobo', debt - paying);
end;
$$;

revoke all on function public.mark_hype_disputed(text, text) from public, anon, authenticated;
revoke all on function public.clear_hype_dispute(text, text) from public, anon, authenticated;
revoke all on function public.reverse_hype(text, text, bigint, bigint) from public, anon, authenticated;
revoke all on function public.pay_creator_debt() from public, anon;

grant execute on function public.mark_hype_disputed(text, text) to service_role;
grant execute on function public.clear_hype_dispute(text, text) to service_role;
grant execute on function public.reverse_hype(text, text, bigint, bigint) to service_role;
grant execute on function public.pay_creator_debt() to authenticated;
