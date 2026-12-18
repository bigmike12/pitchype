-- Idle connections end (docs/app-review-audit.md §9.2, item 7).
--
-- A connection's refresh_expires_at is always set: TikTok's refresh token, the
-- YouTube refresh token (Google's default when it gives no lifetime), and for
-- Instagram the long-lived token itself. Reads and refreshes push it forward;
-- a connection nobody has read for that long can never be refreshed again, so
-- it is marked as needing reconnecting, which empties its tokens.
--
-- Called once a day by /api/cron/social-reads. It goes through
-- mark_social_needs_reconnect, so the creator is told once, the guard against
-- a racing refresh still holds, and YouTube's figures are deleted as above.

create function public.expire_idle_social_connections()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  idle record;
  ended integer := 0;
begin
  for idle in
    select c.user_id, c.platform, c.access_expires_at
      from public.social_connections c
     where c.status = 'connected'
       and c.refresh_expires_at <= now()
  loop
    perform public.mark_social_needs_reconnect(
      idle.user_id, idle.platform, 'refresh_expired', idle.access_expires_at);
    ended := ended + 1;
  end loop;
  return ended;
end;
$$;

revoke all on function public.expire_idle_social_connections() from public, anon, authenticated;
grant execute on function public.expire_idle_social_connections() to service_role;
