-- Telling a creator their connection needs reconnecting (design:
-- docs/superpowers/specs/2026-12-11-social-connect-design.md §5.2).
--
-- Invariants this migration protects:
--   1. A connection is marked only as the caller saw it: still 'connected',
--      with the same access token expiry. A refresh that rotated the tokens
--      meanwhile, or a disconnect and reconnect, leaves a working connection
--      alone.
--   2. The creator is told once, and only when the mark changed the row.
--   3. Only the server may call it.

-- Dropped first: replacing cannot add a parameter, and the unguarded version
-- must not stay callable.
drop function public.mark_social_needs_reconnect(uuid, public.social_platform, text);

create function public.mark_social_needs_reconnect(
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
  update public.social_connections c
     set status = 'needs_reconnect', last_error = reason
   where c.user_id = creator
     and c.platform = on_platform
     and c.status = 'connected'
     and date_trunc('milliseconds', c.access_expires_at)
         = date_trunc('milliseconds', seen_access_expires);

  if found then
    perform public.notify(creator, 'social_needs_reconnect',
                          jsonb_build_object('platform', on_platform));
  end if;
end;
$$;

revoke all on function public.mark_social_needs_reconnect(
  uuid, public.social_platform, text, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.mark_social_needs_reconnect(
  uuid, public.social_platform, text, timestamptz)
  to service_role;
