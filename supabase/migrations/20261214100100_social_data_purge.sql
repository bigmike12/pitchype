-- Deleting a creator's social figures (docs/app-review-audit.md §3 and §9.2).
--
-- Invariants this migration protects:
--   1. Figures leave only through purge_social_figures(), the one place that
--      switches off the append-only triggers on these two tables. It does so
--      inside its own transaction, and switches them back on before it returns;
--      a failure rolls the switch back with the rest.
--   2. YouTube's figures and audience checks are deleted when the connection is
--      disconnected or stops working (Google: within 7 days of revocation).
--      TikTok and Instagram figures are kept, as before.
--   3. A connection that needs reconnecting loses its sealed tokens. A refused
--      or expired token is useless, and Google asks for its data to go.
--   4. Every purge writes one moderation_events row with the counts and the
--      reason, never the figures themselves.
--   5. A recheck request that was answered from a deleted check is closed,
--      not left pointing at nothing (its done/check_id rule).

create function public.purge_social_figures(
  creator uuid,
  only_platform public.social_platform,
  reason text,
  actor uuid
)
returns table (checks_deleted integer, figures_deleted integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n_checks integer;
  n_figures integer;
begin
  if reason is null or char_length(btrim(reason)) not between 2 and 200 then
    raise exception 'purge_reason_required' using errcode = 'P0001';
  end if;

  -- Serialises purges and profile writes for this creator.
  perform 1 from public.influencer_profiles p
    where p.user_id = creator
      for update;

  update public.audience_recheck_requests r
     set status = 'closed', check_id = null
   where r.check_id in (
           select a.id from public.audience_checks a
            where a.user_id = creator
              and (only_platform is null or a.platform = only_platform));

  alter table public.audience_checks disable trigger audience_checks_append_only;
  delete from public.audience_checks a
   where a.user_id = creator
     and (only_platform is null or a.platform = only_platform);
  get diagnostics n_checks = row_count;
  alter table public.audience_checks enable trigger audience_checks_append_only;

  alter table public.post_metric_snapshots disable trigger post_metric_snapshots_append_only;
  delete from public.post_metric_snapshots s
   where s.engagement_id in (
           select g.id from public.engagements g where g.creator_id = creator)
     and (only_platform is null or s.platform = only_platform);
  get diagnostics n_figures = row_count;
  alter table public.post_metric_snapshots enable trigger post_metric_snapshots_append_only;

  insert into public.moderation_events (user_id, kind, actor_id, reason, detail)
  values (creator, 'social_data_purged', actor, btrim(reason),
          'audience checks ' || n_checks || ', post figures ' || n_figures
          || ', ' || coalesce(only_platform::text, 'all platforms'));

  return query select n_checks, n_figures;
end;
$$;

-- Only the server (the deletion runbook, docs/social-data-deletion.md) may call
-- it directly; the connection functions below call it as its owner.
revoke all on function public.purge_social_figures(uuid, public.social_platform, text, uuid)
  from public, anon, authenticated;
grant execute on function public.purge_social_figures(uuid, public.social_platform, text, uuid)
  to service_role;

-- Disconnecting ------------------------------------------------------------------

create or replace function public.delete_social_connection(
  creator uuid,
  on_platform public.social_platform
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- The platform may have been taken off the profile; the delete still happens.
  perform 1 from public.influencer_platforms pl
    where pl.user_id = creator and pl.platform = on_platform
      for update;

  if on_platform = 'youtube' then
    perform public.purge_social_figures(creator, on_platform, 'disconnected', null);
  end if;

  delete from public.social_connections c
   where c.user_id = creator and c.platform = on_platform;
end;
$$;

-- Marking a connection that needs reconnecting -----------------------------------

create or replace function public.mark_social_needs_reconnect(
  creator uuid,
  on_platform public.social_platform,
  reason text,
  seen_access_expires timestamptz
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- One statement: if a refresh holds the row, this waits for it and then
  -- tests the row it wrote. The app reads the expiry into a JavaScript date,
  -- which keeps milliseconds, so both sides are compared to the millisecond.
  -- The tokens are emptied: they can't be used again, and the sealed copies
  -- are no longer needed (the column is not null, so the value is empty).
  update public.social_connections c
     set status = 'needs_reconnect',
         last_error = reason,
         access_token_enc = '',
         refresh_token_enc = ''
   where c.user_id = creator
     and c.platform = on_platform
     and c.status = 'connected'
     and date_trunc('milliseconds', c.access_expires_at)
         = date_trunc('milliseconds', seen_access_expires);

  if found then
    if on_platform = 'youtube' then
      perform public.purge_social_figures(creator, on_platform, 'access ended', null);
    end if;
    perform public.notify(creator, 'social_needs_reconnect',
                          jsonb_build_object('platform', on_platform));
  end if;
end;
$$;
