-- Verification rejections say why (owner's request, 2026-12-07): an admin who
-- can't find the code, or can't find the account (a mistyped handle, say),
-- writes a reason the creator sees on their profile and in the notice.
--
-- The reason is required for a rejection and stored on the request. Existing
-- rejected rows keep no reason; the constraint only checks what is written.

alter table public.verification_requests
  add column rejection_reason text;

alter table public.verification_requests
  add constraint verification_requests_rejection_reason_check
  check (
    rejection_reason is null
    or (rejection_reason = btrim(rejection_reason)
        and char_length(rejection_reason) between 3 and 300)
  );

-- The rejection notice carries the reason, so the bell and the email can show it.
create or replace function public.verification_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  facts jsonb := jsonb_build_object('platform', new.platform, 'handle', new.handle);
begin
  if old.status = 'pending' and new.status = 'verified' then
    perform public.notify(new.user_id, 'verification_approved', facts);
  elsif old.status = 'pending' and new.status = 'rejected' then
    perform public.notify(new.user_id, 'verification_rejected',
      facts || jsonb_build_object('reason', new.rejection_reason));
  end if;
  return null;
end;
$$;

-- Reviewing a verification. Same checks and locks as 20261204100200, plus the
-- reason. The old four-argument signature is replaced, not overloaded.
drop function public.review_handle_verification(uuid, boolean, integer, integer[]);

create function public.review_handle_verification(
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

  update public.verification_requests r
     set status = 'revoked'
   where r.platform = req.platform
     and r.handle = req.handle
     and r.status = 'verified';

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
