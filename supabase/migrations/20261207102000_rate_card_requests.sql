-- Rate-card requests: a brand asks for a line, the creator answers (design §5.2
-- in docs/superpowers/specs/2026-12-03-rate-card-design.md). Nothing here
-- touches money: no payment exists until the creator accepts, which is the next
-- migration (20261207102100_accept_rate_request).
--
-- A request freezes the line's platform, kind, price and turnaround when it is
-- sent, so editing or deleting the line afterwards changes nothing about it.
-- Nobody writes the table directly: every change is one of the functions
-- below. A request is open for 5 days; a pending request past its expiry is
-- treated as lapsed by every function, and written as lapsed by the daily job
-- or the next time its brand or creator opens their requests.

create type public.rate_request_status
  as enum ('pending', 'accepted', 'declined', 'lapsed', 'withdrawn');

create table public.rate_card_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.users (id) on delete restrict,
  creator_id uuid not null references public.users (id) on delete restrict,
  -- The line asked for; null once the creator has deleted it. The terms below
  -- are what was agreed to ask for.
  line_id uuid references public.rate_card_lines (id) on delete set null,
  platform public.social_platform not null,
  kind public.deliverable_kind not null,
  quantity smallint not null,
  unit_price_kobo bigint not null,
  turnaround_days smallint not null,
  brief text not null,
  status public.rate_request_status not null default 'pending',
  decline_reason text,
  expires_at timestamptz not null,
  decided_at timestamptz,
  -- Set when the creator accepts (next migration).
  campaign_id uuid references public.campaigns (id) on delete restrict,
  engagement_id uuid references public.engagements (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint rate_card_requests_quantity_check check (quantity between 1 and 5),
  constraint rate_card_requests_brief_check
    check (brief = btrim(brief) and char_length(brief) between 20 and 2000),
  constraint rate_card_requests_reason_check
    check (decline_reason is null
           or (decline_reason = btrim(decline_reason) and char_length(decline_reason) between 2 and 200)),
  constraint rate_card_requests_accepted_check
    check ((status = 'accepted') = (engagement_id is not null)),
  constraint rate_card_requests_not_self check (business_id <> creator_id)
);

-- One waiting request per brand and creator.
create unique index rate_card_requests_one_pending
  on public.rate_card_requests (business_id, creator_id) where status = 'pending';
create index rate_card_requests_creator_idx on public.rate_card_requests (creator_id, status);
create index rate_card_requests_business_idx on public.rate_card_requests (business_id, status);
create index rate_card_requests_due_idx on public.rate_card_requests (expires_at) where status = 'pending';

create trigger rate_card_requests_set_updated_at
  before update on public.rate_card_requests
  for each row execute function public.set_updated_at();

alter table public.rate_card_requests enable row level security;
revoke all on table public.rate_card_requests from anon, authenticated;
grant select on table public.rate_card_requests to authenticated;

create policy "People see requests they sent or received, admins see all"
  on public.rate_card_requests for select to authenticated
  using (
    creator_id = (select public.current_user_id())
    or business_id = (select public.current_user_id())
    or (select public.current_user_role()) = 'admin'
  );

-- Words for a line, matching lineSummary() in src/lib/rate-card.ts:
-- "2 Instagram reels", "1 YouTube Short".
create function public.rate_line_text(
  on_platform public.social_platform,
  of_kind public.deliverable_kind,
  qty integer
)
returns text
language sql
immutable
set search_path = ''
as $$
  select qty::text || ' '
         || case on_platform
              when 'instagram' then 'Instagram'
              when 'tiktok' then 'TikTok'
              when 'youtube' then 'YouTube'
              else 'X'
            end
         || ' '
         || case of_kind
              when 'post' then case when qty = 1 then 'post' else 'posts' end
              when 'reel' then case when qty = 1 then 'reel' else 'reels' end
              when 'story' then case when qty = 1 then 'story' else 'stories' end
              when 'video' then case when qty = 1 then 'video' else 'videos' end
              else case when qty = 1 then 'Short' else 'Shorts' end
            end
$$;

-- Lapsing ----------------------------------------------------------------------------------

-- Marks pending requests past their expiry as lapsed and tells each brand once
-- (the status change happens once, so the notice does). `who` limits it to one
-- person's requests, as brand or creator; null is everyone's. Internal: called
-- by the functions below and by lapse_rate_requests().
create function public.lapse_due_rate_requests(who uuid default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r record;
  lapsed integer := 0;
begin
  for r in
    with due as (
      update public.rate_card_requests q
         set status = 'lapsed', decided_at = now()
       where q.status = 'pending'
         and q.expires_at <= now()
         and (who is null or q.business_id = who or q.creator_id = who)
      returning q.id, q.business_id, q.creator_id, q.platform, q.kind, q.quantity, q.unit_price_kobo
    )
    select * from due
  loop
    perform public.notify(r.business_id, 'rate_request_lapsed', jsonb_build_object(
      'request_id', r.id,
      'name', public.display_name_of(r.creator_id),
      'line', public.rate_line_text(r.platform, r.kind, r.quantity),
      'total_kobo', r.quantity * r.unit_price_kobo));
    lapsed := lapsed + 1;
  end loop;
  return lapsed;
end;
$$;

-- The daily job: every due request, everywhere.
create function public.lapse_rate_requests()
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  select public.lapse_due_rate_requests(null)
$$;

-- Sending ---------------------------------------------------------------------------------------

create function public.send_rate_request(line uuid, qty integer, brief text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  ln public.rate_card_lines;
  cleaned text := btrim(brief);
  new_id uuid;
begin
  if me is null or public.current_user_role() is distinct from 'business' then
    raise exception 'businesses request rate card lines' using errcode = '42501';
  end if;
  perform public.check_standing(me);
  if not public.identity_verified(me) then
    raise exception 'identity_required' using errcode = 'P0001';
  end if;

  -- The brand's row first, so two requests at once can't both pass the limits.
  perform 1 from public.users u where u.id = me for update;
  -- A request that ran out frees its place before the limits are counted.
  perform public.lapse_due_rate_requests(me);

  -- Only an active line of a listed creator. An unknown line, an inactive one
  -- and one of an unlisted, hidden or suspended creator all read the same.
  select l.* into ln
    from public.rate_card_lines l
    join public.listed_creators c on c.user_id = l.user_id
   where l.id = line and l.active;
  if ln.id is null then
    raise exception 'line_unavailable' using errcode = 'P0001';
  end if;
  if public.is_blocked_between(me, ln.user_id) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if qty is null or qty < 1 or qty > 5 then
    raise exception 'quantity_invalid' using errcode = 'P0001';
  end if;
  if cleaned is null or char_length(cleaned) < 20 or char_length(cleaned) > 2000
     or public.contact_detail_kind(cleaned) is not null then
    raise exception 'brief_invalid' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.rate_card_requests r
     where r.business_id = me and r.creator_id = ln.user_id and r.status = 'pending'
  ) then
    raise exception 'request_open' using errcode = 'P0001';
  end if;
  if (select count(*) from public.rate_card_requests r
       where r.business_id = me and r.status = 'pending') >= 5 then
    raise exception 'too_many_requests' using errcode = 'P0001';
  end if;

  insert into public.rate_card_requests
    (business_id, creator_id, line_id, platform, kind, quantity, unit_price_kobo,
     turnaround_days, brief, expires_at)
  values
    (me, ln.user_id, ln.id, ln.platform, ln.kind, qty, ln.price_kobo,
     ln.turnaround_days, cleaned, now() + interval '5 days')
  returning id into new_id;

  perform public.notify(ln.user_id, 'rate_request_received', jsonb_build_object(
    'request_id', new_id,
    'name', public.display_name_of(me),
    'line', public.rate_line_text(ln.platform, ln.kind, qty),
    'total_kobo', qty * ln.price_kobo));
  return new_id;
end;
$$;

-- Answering and withdrawing -----------------------------------------------------------------------

create function public.decline_rate_request(request uuid, reason text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  r public.rate_card_requests;
  cleaned text := nullif(btrim(reason), '');
begin
  if me is null then
    raise exception 'sign in to answer a request' using errcode = '42501';
  end if;
  select q.* into r from public.rate_card_requests q
   where q.id = request and q.creator_id = me for update;
  if r.id is null then
    raise exception 'no_such_request' using errcode = 'P0001';
  end if;
  -- Past its expiry counts as lapsed even if not yet written as such.
  if r.status <> 'pending' or r.expires_at <= now() then
    raise exception 'request_closed' using errcode = 'P0001';
  end if;
  if cleaned is not null
     and (char_length(cleaned) < 2 or char_length(cleaned) > 200
          or public.contact_detail_kind(cleaned) is not null) then
    raise exception 'reason_invalid' using errcode = 'P0001';
  end if;

  update public.rate_card_requests q
     set status = 'declined', decline_reason = cleaned, decided_at = now()
   where q.id = r.id;

  perform public.notify(r.business_id, 'rate_request_declined', jsonb_build_object(
    'request_id', r.id,
    'name', public.display_name_of(r.creator_id),
    'line', public.rate_line_text(r.platform, r.kind, r.quantity),
    'total_kobo', r.quantity * r.unit_price_kobo,
    'reason', cleaned));
end;
$$;

create function public.withdraw_rate_request(request uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  r public.rate_card_requests;
begin
  if me is null then
    raise exception 'sign in to withdraw a request' using errcode = '42501';
  end if;
  select q.* into r from public.rate_card_requests q
   where q.id = request and q.business_id = me for update;
  if r.id is null then
    raise exception 'no_such_request' using errcode = 'P0001';
  end if;
  if r.status <> 'pending' or r.expires_at <= now() then
    raise exception 'request_closed' using errcode = 'P0001';
  end if;
  update public.rate_card_requests q
     set status = 'withdrawn', decided_at = now()
   where q.id = r.id;
end;
$$;

-- Reading -------------------------------------------------------------------------------------------

-- The caller's requests, newest first, with the other person's name (and a
-- creator's handle and photo for a brand). No email address, no user id.
create function public.my_rate_requests()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  result jsonb;
begin
  if me is null then
    raise exception 'sign in to see your requests' using errcode = '42501';
  end if;
  -- Written as lapsed before they are read, so what is stored never lags what
  -- the person sees.
  perform public.lapse_due_rate_requests(me);

  select coalesce(jsonb_agg(
           jsonb_build_object(
             'id', r.id,
             'status', r.status,
             'line', public.rate_line_text(r.platform, r.kind, r.quantity),
             'platform', r.platform,
             'kind', r.kind,
             'quantity', r.quantity,
             'unitPriceKobo', r.unit_price_kobo,
             'turnaroundDays', r.turnaround_days,
             'brief', r.brief,
             'declineReason', r.decline_reason,
             'expiresAt', r.expires_at,
             'createdAt', r.created_at,
             'decidedAt', r.decided_at,
             'engagementId', r.engagement_id,
             'counterpart',
               case
                 when r.creator_id = me then
                   jsonb_build_object('name', public.display_name_of(r.business_id),
                                      'handle', null, 'photo', null)
                 else
                   (select jsonb_build_object(
                             'name', p.display_name,
                             'handle', p.slug,
                             'photo', jsonb_build_object('mediaKey', p.media_key, 'photoVersion', p.photo_version))
                      from public.influencer_profiles p
                     where p.user_id = r.creator_id)
               end)
           order by r.created_at desc, r.id),
         '[]'::jsonb)
    into result
    from public.rate_card_requests r
   where r.creator_id = me or r.business_id = me;
  return result;
end;
$$;

revoke all on function public.rate_line_text(public.social_platform, public.deliverable_kind, integer) from public, anon, authenticated;
revoke all on function public.lapse_due_rate_requests(uuid) from public, anon, authenticated;
revoke all on function public.lapse_rate_requests() from public, anon, authenticated;
revoke all on function public.send_rate_request(uuid, integer, text) from public, anon;
revoke all on function public.decline_rate_request(uuid, text) from public, anon;
revoke all on function public.withdraw_rate_request(uuid) from public, anon;
revoke all on function public.my_rate_requests() from public, anon;
grant execute on function public.lapse_rate_requests() to service_role;
grant execute on function public.send_rate_request(uuid, integer, text) to authenticated;
grant execute on function public.decline_rate_request(uuid, text) to authenticated;
grant execute on function public.withdraw_rate_request(uuid) to authenticated;
grant execute on function public.my_rate_requests() to authenticated;
