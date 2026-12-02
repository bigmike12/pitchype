-- Where a creator's old address leads (Creator Hub design §5). After the one
-- free handle change, /creators/<old> and pitchype.me/<old> redirect to the
-- new handle, but only while the creator is visible: published, not hidden
-- and not suspended. Anything else answers null and the page is a 404, so an
-- old address never reveals more than the current one would.
-- 20261207100200 adds "or their hub is published" once hubs exist.

create function public.slug_redirect_target(old text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.slug
    from public.slug_redirects r
    join public.influencer_profiles p on p.user_id = r.user_id
   where r.old_slug = old
     and p.slug is not null
     and p.published
     and p.hidden_at is null
     and not public.is_suspended(p.user_id)
$$;

revoke all on function public.slug_redirect_target(text) from public;
grant execute on function public.slug_redirect_target(text) to anon, authenticated, service_role;
