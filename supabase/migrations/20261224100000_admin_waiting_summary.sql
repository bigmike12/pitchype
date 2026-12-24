-- The admin morning summary (design:
-- docs/superpowers/specs/2026-12-24-admin-morning-summary-design.md): a failed
-- daily job step can raise an admin alert, and the job that emails admins each
-- morning can count what is waiting on them.
--
-- What this protects:
--   1. The counts function returns counts and the oldest time per queue,
--      nothing else: no names, amounts or ids.
--   2. Only the server (service role) may call it. The job has no admin
--      session, and service_role has no read on disputes, payouts or
--      rating_reports, so it runs as its owner.
--   3. Nothing here writes, apart from the alert the existing function raises.
--      The alert rules (server raises, admin resolves, one open per thing,
--      never deleted) are unchanged.

alter table public.admin_alerts drop constraint admin_alerts_kind_check;
alter table public.admin_alerts add constraint admin_alerts_kind_check check (kind in (
  'payment_needs_review',
  'payment_currency_mismatch',
  'hype_needs_review',
  'reconciliation_difference',
  'job_failed'
));

-- As before (20261218100000), with 'job_failed' allowed. Grants carry over.
create or replace function public.raise_admin_alert(kind text, reference text, detail text)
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
                     'hype_needs_review', 'reconciliation_difference', 'job_failed')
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

-- One row per queue, always, in the order the email lists them. Campaigns and
-- verification requests count once they have waited more than 24 hours; the
-- rest count as soon as they are there.
create function public.admin_waiting_summary()
returns table (queue text, waiting integer, oldest timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select 'campaigns', count(*)::integer, min(coalesce(c.submitted_at, c.created_at))
    from public.campaigns c
   where c.status = 'pending_review'
     and coalesce(c.submitted_at, c.created_at) < now() - interval '24 hours'
  union all
  select 'verification', count(*)::integer, min(v.submitted_at)
    from public.verification_requests v
   where v.status = 'pending'
     and v.submitted_at < now() - interval '24 hours'
  union all
  select 'reports', count(*)::integer, min(r.created_at)
    from (
      select created_at from public.profile_reports where resolved_at is null
      union all
      select created_at from public.campaign_reports where resolved_at is null
      union all
      select created_at from public.rating_reports where resolved_at is null
    ) r
  union all
  select 'disputes', count(*)::integer, min(d.opened_at)
    from public.disputes d
   where d.status = 'open'
  union all
  select 'appeals', count(*)::integer, min(a.created_at)
    from public.moderation_appeals a
   where a.status = 'open'
  union all
  select 'payouts', count(*)::integer, min(p.created_at)
    from public.payouts p
   where p.status = 'requested'
  union all
  select 'alerts', count(*)::integer, min(al.created_at)
    from public.admin_alerts al
   where al.resolved_at is null
$$;

revoke all on function public.admin_waiting_summary() from public, anon, authenticated;
grant execute on function public.admin_waiting_summary() to service_role;
