-- An admin's approval can no longer take a handle's badge from a connected
-- verification (owner's decision, 2026-12-13).
--
-- review_handle_verification() revokes whatever verified record the handle
-- already has before it verifies the request. When that record came from the
-- creator connecting their account (source 'connected', written by
-- verify_by_connection()), an approval would silently move the badge to
-- another creator. The approval now refuses with 'held_by_connection' and
-- changes nothing; rejecting a request is unchanged. Correcting a connected
-- owner who is wrong is a separate, audited process (docs/TODO.md).
--
-- Everything else in the function is as in 20261210100000, including its lock
-- order (the cut-off row, the platform row, the request, then the handle's
-- verified rows, which the revoke below already locked).

create or replace function public.review_handle_verification(
  request_id uuid,
  approve boolean,
  follower_count integer default null,
  recent_views integer[] default null,
  reject_reason text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  admin_id uuid := public.current_user_id();
  req_user uuid;
  req_platform public.social_platform;
  req public.verification_requests;
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins review verifications' using errcode = '42501';
  end if;

  -- Which rows to lock. A request never changes creator or platform; its
  -- status is read again under the locks below.
  select r.user_id, r.platform into req_user, req_platform
    from public.verification_requests r
   where r.id = request_id;
  if not found then
    raise exception 'this request is not waiting for review' using errcode = 'P0002';
  end if;

  -- Invariant 5's order: the cut-off row, the platform row, the request.
  perform 1
     from public.audience_cutoffs c
    where c.platform = req_platform
      for share;

  perform 1
     from public.influencer_platforms pl
    where pl.user_id = req_user and pl.platform = req_platform
      for update;
  if not found then
    -- The creator removed the platform; its release trigger ended the request.
    raise exception 'this request is not waiting for review' using errcode = 'P0002';
  end if;

  select * into req
    from public.verification_requests r
   where r.id = request_id
     for update;
  if req.id is null or req.status <> 'pending' or req.submitted_at is null then
    raise exception 'this request is not waiting for review' using errcode = 'P0002';
  end if;

  if not approve then
    if reject_reason is null or char_length(btrim(reject_reason)) not between 3 and 300 then
      raise exception 'write the reason the creator will see' using errcode = '22023';
    end if;

    update public.verification_requests r
       set status = 'rejected',
           rejection_reason = btrim(reject_reason),
           reviewed_by = admin_id,
           reviewed_at = now()
     where r.id = request_id;
    return;
  end if;

  if follower_count is null or follower_count < 0 then
    raise exception 'record the follower count you saw' using errcode = '22023';
  end if;

  -- A verification made by connecting the account is stronger evidence than a
  -- bio code, so an approval never takes its badge: one handle, one verified
  -- owner. If the connected owner is wrong, that is a dispute with its own
  -- record, not an approval. A connection that lands between this check and
  -- the update below is still never revoked (the update skips connected rows),
  -- and the one-verified-per-handle index then refuses the approval as a
  -- whole (23505), which the caller reads as the same refusal.
  perform 1
     from public.verification_requests r
    where r.platform = req.platform
      and r.handle = req.handle
      and r.status = 'verified'
      and r.source = 'connected'
      for update;
  if found then
    raise exception 'held_by_connection' using errcode = 'P0001';
  end if;

  update public.verification_requests r
     set status = 'revoked'
   where r.platform = req.platform
     and r.handle = req.handle
     and r.status = 'verified'
     and r.source <> 'connected';

  update public.verification_requests r
     set status = 'verified',
         follower_count_seen = follower_count,
         reviewed_by = admin_id,
         reviewed_at = now()
   where r.id = request_id;

  if recent_views is not null then
    perform public.write_audience_check(req.user_id, req.platform, follower_count, recent_views, admin_id);
  end if;
end;
$$;

revoke all on function public.review_handle_verification(uuid, boolean, integer, integer[], text) from public, anon;
grant execute on function public.review_handle_verification(uuid, boolean, integer, integer[], text) to authenticated;
