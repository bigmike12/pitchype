-- Durable admin alerts: things the server notices that an admin has to look at,
-- stored so they can't be missed. Until now a card payment that needed review,
-- a payment in another currency, a Hype held for review and a ledger that
-- disagreed with Paystack each left one log line (or a callout on /admin/money
-- that only shows when someone opens it). Admins have no bell and no email.
--
-- What this protects:
--   1. One open alert per thing. A webhook retried five times, or the return
--      page and the webhook both seeing the same payment, raise one alert: a
--      partial unique index on (kind, reference) for open alerts, and the
--      raise function does nothing when one is already open.
--   2. Alerts never carry money or personal details: a short sentence written
--      by our own code (no Paystack body, no email, no card or bank detail).
--   3. Only the server raises alerts (service role) and only an admin resolves
--      one, with a written note. Nobody writes the table directly, and rows are
--      never deleted: a resolved alert is the record of what was looked at.
--   4. Raising an alert changes no money and no status. It is a to-do list for
--      people, nothing more.

create table public.admin_alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in (
    'payment_needs_review',
    'payment_currency_mismatch',
    'hype_needs_review',
    'reconciliation_difference'
  )),
  -- What the alert is about: a Paystack reference, or 'reconciliation'.
  reference text not null check (char_length(reference) between 1 and 100),
  detail text not null check (char_length(detail) between 1 and 300),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.users (id),
  resolution_note text check (
    resolution_note is null or char_length(resolution_note) between 3 and 500
  ),

  constraint admin_alerts_resolved_together check (
    (resolved_at is null) = (resolved_by is null)
    and (resolved_at is null) = (resolution_note is null)
  )
);

-- One open alert per kind and reference; a resolved one doesn't count, so the
-- same payment can raise a fresh alert if it comes back.
create unique index admin_alerts_one_open_idx
  on public.admin_alerts (kind, reference) where resolved_at is null;
create index admin_alerts_created_idx on public.admin_alerts (created_at desc);

alter table public.admin_alerts enable row level security;

create policy "admins read alerts"
  on public.admin_alerts for select to authenticated
  using (public.current_user_role() = 'admin');

revoke all on public.admin_alerts from anon;
revoke insert, update, delete, truncate on public.admin_alerts
  from authenticated, service_role;

-- The server raises an alert. True when it is new, false when one is already
-- open for the same thing. Service role only.
create function public.raise_admin_alert(kind text, reference text, detail text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_reference text := btrim(coalesce(reference, ''));
  v_detail text := btrim(coalesce(detail, ''));
  inserted integer;
begin
  if kind is null
     or kind not in ('payment_needs_review', 'payment_currency_mismatch',
                     'hype_needs_review', 'reconciliation_difference')
     or char_length(v_reference) not between 1 and 100
     or char_length(v_detail) not between 1 and 300 then
    raise exception 'alert_invalid' using errcode = 'P0001';
  end if;

  insert into public.admin_alerts (kind, reference, detail)
  values (kind, v_reference, v_detail)
  on conflict (kind, reference) where resolved_at is null do nothing;
  get diagnostics inserted = row_count;
  return inserted = 1;
end;
$$;

-- An admin closes an alert with a note on what they found or did.
create function public.resolve_admin_alert(alert_id uuid, note text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note text := btrim(coalesce(note, ''));
  alert public.admin_alerts;
begin
  perform public.require_admin();
  if char_length(v_note) not between 3 and 500 then
    raise exception 'alert_note_required' using errcode = 'P0001';
  end if;

  select * into alert from public.admin_alerts where id = alert_id for update;
  if not found then
    raise exception 'no_such_alert' using errcode = 'P0001';
  end if;
  -- Resolving twice keeps the first note; the second admin is told it's done.
  if alert.resolved_at is not null then
    raise exception 'alert_resolved' using errcode = 'P0001';
  end if;

  update public.admin_alerts
     set resolved_at = now(),
         resolved_by = public.current_user_id(),
         resolution_note = v_note
   where id = alert_id;
end;
$$;

revoke all on function public.raise_admin_alert(text, text, text)
  from public, anon, authenticated;
revoke all on function public.resolve_admin_alert(uuid, text) from public, anon;

grant execute on function public.raise_admin_alert(text, text, text) to service_role;
grant execute on function public.resolve_admin_alert(uuid, text) to authenticated;
