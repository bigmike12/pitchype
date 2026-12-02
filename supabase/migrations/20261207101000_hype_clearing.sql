-- Hypes clearing after the hold, and releasing early (Creator Hub design §6.5,
-- §6.6, docs/superpowers/specs/2026-12-02-creator-hub-design.md).
--
-- Invariants:
--   - A Hype leaves creator_wallet_held once: held → cleared or
--     released_early, each under the creator's lock and the Hype's, with the
--     status checked again after locking. Running anything twice moves nothing.
--   - A Hype with an open Paystack dispute (disputed_at) never clears or
--     releases early.
--   - Clearing pays the creator's debt first; nothing reaches the wallet while
--     debt is owed, and request_payout() refuses until it's paid.
--   - Lock order, as in the other money functions: the creator's users row,
--     then the Hypes.

-- Clearing ----------------------------------------------------------------------------------------

-- Moves every held, undisputed Hype past its hold to cleared (only `person`'s
-- when given). One hype_cleared group each: held +N, then debt −least(N, debt)
-- and wallet −(the rest). Each Hype in its own subtransaction, so one failure
-- doesn't stop the others. Answers how many cleared.
create function public.clear_due_hypes(person uuid default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  due record;
  h public.hypes;
  debt bigint;
  repaid bigint;
  lines jsonb;
  cleared integer := 0;
begin
  for due in
    select x.id, x.creator_id from public.hypes x
     where x.status = 'held' and x.disputed_at is null and x.clears_at <= now()
       and (person is null or x.creator_id = person)
     order by x.creator_id, x.clears_at, x.id
  loop
    begin
      perform 1 from public.users u where u.id = due.creator_id for no key update;
      select * into h from public.hypes x where x.id = due.id for update;
      if h.status <> 'held' or h.disputed_at is not null or h.clears_at > now() then
        continue;
      end if;

      debt := public.wallet_balance(h.creator_id, 'creator_debt');
      repaid := least(h.net_kobo, greatest(debt, 0));
      lines := jsonb_build_array(
        jsonb_build_object('account', 'creator_wallet_held', 'owner', h.creator_id, 'amount', h.net_kobo));
      if repaid > 0 then
        lines := lines || jsonb_build_object('account', 'creator_debt', 'owner', h.creator_id, 'amount', -repaid);
      end if;
      if h.net_kobo - repaid > 0 then
        lines := lines || jsonb_build_object('account', 'creator_wallet', 'owner', h.creator_id,
                                             'amount', -(h.net_kobo - repaid));
      end if;

      perform public.post_ledger_group('hype_cleared', null, null, null, null, null, h.reference,
                                       h.fee_config_id, lines, h.id);
      update public.hypes x set status = 'cleared' where x.id = h.id;
      cleared := cleared + 1;
    exception when others then
      raise warning 'clearing hype % failed: %', due.id, sqlstate;
    end;
  end loop;
  return cleared;
end;
$$;

-- Releasing early -------------------------------------------------------------------------------

-- What releasing now would move for the signed-in creator: the held,
-- undisputed Hypes still inside their hold (one already past it clears for
-- free instead), and the early-release fee at the current fee_config.
create function public.early_release_preview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  held bigint;
  fee bigint;
begin
  if me is null or public.current_user_role() is distinct from 'influencer' then
    raise exception 'creators release Hypes' using errcode = '42501';
  end if;
  select coalesce(sum(x.net_kobo), 0) into held from public.hypes x
   where x.creator_id = me and x.status = 'held' and x.disputed_at is null and x.clears_at > now();
  fee := round(held * (public.current_fee_config()).hype_early_release_bps / 10000.0)::bigint;
  return jsonb_build_object('heldKobo', held, 'feeKobo', fee, 'releasedKobo', held - fee);
end;
$$;

-- The signed-in creator releases all their held, undisputed Hypes now, for
-- the early-release fee charged now (the current fee_config, not the one each
-- Hype was paid under). Due Hypes are cleared first, free. Refusals (P0001):
--   early_release_blocked  an admin turned early release off for them
--   debt_outstanding       they owe debt after clearing
--   nothing_held           no Hype is inside its hold
create function public.release_held_hypes_early()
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
  perform public.post_ledger_group('hype_released_early', me, null, null, null, null, null, cfg.id, lines);

  update public.hypes x set status = 'released_early' where x.id = any (releasing);
  return jsonb_build_object('heldKobo', held, 'feeKobo', fee, 'releasedKobo', held - fee);
end;
$$;

-- Payouts --------------------------------------------------------------------------------------

-- As in 20261123100100_identity_gates, plus two steps after the creator lock:
-- due Hypes clear first, so a creator never waits for the daily run, and a
-- creator who owes debt can't withdraw (design §6.7).
create or replace function public.request_payout(amount_kobo bigint)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  cfg public.fee_config := public.current_fee_config();
  account public.bank_accounts;
  fee bigint;
  new_payout uuid;
begin
  if me is null or public.current_user_role() is distinct from 'influencer' then
    raise exception 'creators request payouts' using errcode = '42501';
  end if;
  -- Payouts need a verified identity, existing creators included. Nothing is
  -- taken: the earnings stay in the wallet.
  if not public.identity_verified(me) then
    raise exception 'identity_required' using errcode = 'P0001';
  end if;

  -- Lock the creator first: the balance below is read under this lock.
  perform 1 from public.users u where u.id = me for no key update;

  perform public.clear_due_hypes(me);
  if public.wallet_balance(me, 'creator_debt') > 0 then
    raise exception 'debt_outstanding' using errcode = 'P0001';
  end if;

  select * into account from public.bank_accounts b where b.user_id = me;
  if account.id is null then
    raise exception 'no_bank_account' using errcode = 'P0001';
  end if;
  if amount_kobo is null or amount_kobo < cfg.min_payout_kobo then
    raise exception 'payout_too_small' using errcode = 'P0001';
  end if;
  fee := public.transfer_fee_for(amount_kobo);
  if fee >= amount_kobo then
    raise exception 'payout_fee_too_high' using errcode = 'P0001';
  end if;
  if public.wallet_balance(me, 'creator_wallet') < amount_kobo then
    raise exception 'payout_not_enough_balance' using errcode = 'P0001';
  end if;

  insert into public.payouts (user_id, amount_kobo, transfer_fee_kobo, fee_config_id,
                              bank_name, last4, account_name, recipient_code)
  values (me, amount_kobo, fee, cfg.id,
          account.bank_name, account.last4, account.account_name, account.recipient_code)
  returning id into new_payout;

  perform public.post_ledger_group('payout_requested', me, null, null, null, new_payout, null, cfg.id,
    jsonb_build_array(
      jsonb_build_object('account', 'creator_wallet', 'owner', me, 'amount', amount_kobo),
      jsonb_build_object('account', 'payout_in_flight', 'amount', -amount_kobo)
    ));
  return new_payout;
end;
$$;

-- Grants ---------------------------------------------------------------------------------------

revoke all on function public.clear_due_hypes(uuid) from public, anon, authenticated;
revoke all on function public.early_release_preview() from public, anon;
revoke all on function public.release_held_hypes_early() from public, anon;

grant execute on function public.clear_due_hypes(uuid) to service_role;
grant execute on function public.early_release_preview() to authenticated;
grant execute on function public.release_held_hypes_early() to authenticated;
