-- Destination links must be on a domain the business has verified (CLAUDE.md
-- §5 "Business domains"). A business proves it controls a domain by adding a
-- DNS TXT record; the app checks it (src/lib/dns.ts) and records the result
-- here. Only campaigns sent for listing from now on are checked: a live
-- campaign keeps its locked destination. Platform links (an Instagram profile,
-- a Linktree page) can't be verified this way and are refused.

create table public.business_domains (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  -- Lower case, no scheme or path, e.g. example.com or shop.example.com.
  domain text not null,
  -- Written into the TXT record; 32 hex characters from a random uuid.
  token text not null default replace(gen_random_uuid()::text, '-', ''),
  verified_at timestamptz,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint business_domains_domain_check check (
    char_length(domain) between 4 and 253
    and domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
  ),
  constraint business_domains_token_check check (token ~ '^[0-9a-f]{32}$'),
  constraint business_domains_user_domain_unique unique (user_id, domain)
);

alter table public.business_domains enable row level security;

-- Businesses read their own domains (token and state); nobody writes the
-- table directly: add_business_domain() and mark_business_domain_checked() do.
create policy business_domains_own_read on public.business_domains
  for select to authenticated
  using (user_id = public.current_user_id());

revoke all on public.business_domains from public, anon, authenticated;
grant select on public.business_domains to authenticated;

-- True when the link's host (destination_host(), from the per-click
-- migration) is one of the business's verified domains or a subdomain of one,
-- so www.example.com counts for example.com. Never a substring match:
-- notexample.com is not example.com.
create function public.destination_verified(owner uuid, url text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.business_domains d
     where d.user_id = owner
       and d.verified_at is not null
       and (public.destination_host(url) = d.domain
            or public.destination_host(url) like '%.' || d.domain)
  )
$$;

revoke all on function public.destination_verified(uuid, text) from public, anon, authenticated;

-- Pages on someone else's platform can't be verified: nobody can add a DNS
-- record at instagram.com. A link to one is allowed but always waits for an
-- admin. Any other host has to be a verified domain, which is what pushes a
-- business with its own website to verify it. Equal to a listed domain or a
-- subdomain of it, never a substring match. (bumpa.shop and selar.co are
-- assumed store addresses: confirm them with a real store.)
create function public.destination_on_platform(url text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select exists (
    select 1
      from unnest(array[
        'instagram.com', 'facebook.com', 'tiktok.com', 'youtube.com', 'youtu.be',
        'x.com', 'twitter.com', 'linktr.ee', 'spotify.com', 'music.apple.com',
        'myshopify.com', 'bumpa.shop', 'selar.co'
      ]) as p(domain)
     where regexp_replace(public.destination_host(url), '^www\.', '') = p.domain
        or public.destination_host(url) like '%.' || p.domain
  )
$$;

-- 'verified', 'platform' or 'unverified', for the submit check and the admin queue.
create function public.destination_state(owner uuid, url text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.destination_verified(owner, url) then 'verified'
    when public.destination_on_platform(url) then 'platform'
    else 'unverified'
  end
$$;

revoke all on function public.destination_state(uuid, text) from public, anon, authenticated;
grant execute on function public.destination_state(uuid, text) to service_role;

-- The same answer for a campaign by id, for the page a creator reads. The app
-- calls it only after get_campaign() has said the viewer may see the campaign.
create function public.campaign_destination_state(campaign uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select public.destination_state(k.business_id, k.destination_url)
    from public.campaigns k
   where k.id = campaign and k.destination_url is not null
$$;

revoke all on function public.campaign_destination_state(uuid) from public, anon, authenticated;
grant execute on function public.campaign_destination_state(uuid) to service_role;

-- The business adds a domain and gets the token to put in its DNS. Adding the
-- same domain again returns the same token. Invalid names fail the check.
create function public.add_business_domain(new_domain text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  owner uuid := public.current_user_id();
  stored_token text;
begin
  if owner is null or public.current_user_role() is distinct from 'business' then
    raise exception 'only businesses can add a domain' using errcode = '42501';
  end if;
  insert into public.business_domains (user_id, domain)
  values (owner, new_domain)
  on conflict (user_id, domain) do nothing;
  select d.token into stored_token
    from public.business_domains d
   where d.user_id = owner and d.domain = new_domain;
  return stored_token;
end;
$$;

revoke all on function public.add_business_domain(text) from public, anon;
grant execute on function public.add_business_domain(text) to authenticated;

-- The business takes a domain off its list. Campaigns already sent keep their
-- link: the rule is checked only when a campaign is sent for listing.
create function public.remove_business_domain(dom text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  owner uuid := public.current_user_id();
begin
  if owner is null or public.current_user_role() is distinct from 'business' then
    raise exception 'only businesses can remove a domain' using errcode = '42501';
  end if;
  delete from public.business_domains where user_id = owner and domain = dom;
end;
$$;

revoke all on function public.remove_business_domain(text) from public, anon;
grant execute on function public.remove_business_domain(text) to authenticated;

-- The server checks the TXT record (src/lib/dns.ts) and records the answer.
-- A domain once verified stays verified until its record is seen missing
-- when a campaign is sent for listing (the app then records false).
create function public.mark_business_domain_checked(owner uuid, dom text, found boolean)
returns void
language sql
volatile
set search_path = ''
as $$
  update public.business_domains d
     set checked_at = now(),
         verified_at = case
           when not found then null
           else coalesce(d.verified_at, now())
         end
   where d.user_id = owner and d.domain = dom
$$;

revoke all on function public.mark_business_domain_checked(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.mark_business_domain_checked(uuid, text, boolean) to service_role;

create or replace function public.transition_campaign(
  campaign_id uuid,
  action text,
  note text default null
)
returns public.campaign_status
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  caller uuid := public.current_user_id();
  caller_role public.user_role := public.current_user_role();
  c public.campaigns;
  clean_note text := nullif(btrim(note), '');
  new_status public.campaign_status;
  platform_link boolean := false;
begin
  select * into c from public.campaigns k where k.id = campaign_id for update;
  if c.id is null then
    raise exception 'no such campaign' using errcode = 'P0002';
  end if;

  if action in ('submit', 'withdraw', 'pause', 'resume', 'close') then
    if caller is null or c.business_id <> caller then
      raise exception 'only the business that owns this campaign can do that' using errcode = '42501';
    end if;
  elsif action in ('approve', 'reject', 'take_down') then
    if caller_role is distinct from 'admin' then
      raise exception 'only admins can do that' using errcode = '42501';
    end if;
  else
    raise exception 'unknown action %', action using errcode = '22023';
  end if;

  case action
    when 'submit' then
      if c.status <> 'draft' then
        raise exception 'only drafts can be submitted' using errcode = '55000';
      end if;
      -- Sending a campaign for listing needs a verified owner. Resuming a
      -- paused campaign and admin actions are not gated: a live campaign stays live.
      if not public.identity_verified(c.business_id) then
        raise exception 'identity_required' using errcode = 'P0001';
      end if;
      -- A destination link must be on a domain the business has proved it
      -- owns (business_domains; subdomains count), or on a known platform
      -- (Instagram, Spotify, a Shopify store...), which an admin then checks.
      -- Checked only when the campaign is sent for listing: a live
      -- campaign's terms stay locked.
      if c.destination_url is not null then
        case public.destination_state(c.business_id, c.destination_url)
          when 'platform' then platform_link := true;
          when 'unverified' then
            raise exception 'destination_unverified' using errcode = 'P0001';
          else null;
        end case;
      end if;
      if c.applications_close_on < public.lagos_today() then
        raise exception 'the application deadline has passed' using errcode = '22023';
      end if;
      if not exists (select 1 from public.campaign_deliverables d where d.campaign_id = c.id)
         or exists (
           select 1 from public.campaign_platforms p
            where p.campaign_id = c.id
              and not exists (
                select 1 from public.campaign_deliverables d
                 where d.campaign_id = c.id and d.platform = p.platform
              )
         )
      then
        raise exception 'every platform needs at least one deliverable' using errcode = '22023';
      end if;
      -- A new campaign says when it starts and ends, and checkpoints (if on)
      -- need room before final delivery. The schedule is generated here and
      -- stays fixed while the campaign is live.
      if c.post_from is null or c.ends_on is null then
        raise exception 'timeline_required' using errcode = 'P0001';
      end if;
      if c.post_from < public.lagos_today() then
        raise exception 'timeline_in_past' using errcode = 'P0001';
      end if;
      perform public.generate_campaign_checkpoints(c.id);
      if c.checkpoints_enabled and not exists (
        select 1 from public.campaign_checkpoints cc where cc.campaign_id = c.id
      ) then
        raise exception 'checkpoints_do_not_fit' using errcode = 'P0001';
      end if;
      -- A business is trusted once an admin has approved one of its campaigns.
      -- Per-click campaigns always wait for an admin, who checks the content
      -- and the clicks. So does a campaign whose link is on a platform page, and
      -- any campaign with a link, PDF or image attached: an admin looks at what
      -- creators will be sent to or shown before it is listed.
      if c.payment_model = 'fixed'
         and exists (select 1 from public.campaigns k
                      where k.business_id = c.business_id and k.approved_at is not null)
         and not exists (select 1 from public.campaign_files f where f.campaign_id = c.id)
         and not exists (select 1 from public.campaign_links l where l.campaign_id = c.id)
         and not platform_link then
        new_status := 'open';
      else
        new_status := 'pending_review';
      end if;
      update public.campaigns k
         set status = new_status,
             submitted_at = now(),
             published_at = case when new_status = 'open' then coalesce(k.published_at, now()) else k.published_at end,
             review_note = null
       where k.id = c.id;

    when 'withdraw' then
      if c.status <> 'pending_review' then
        raise exception 'only campaigns waiting for review can be withdrawn' using errcode = '55000';
      end if;
      new_status := 'draft';
      update public.campaigns k set status = new_status where k.id = c.id;

    when 'approve' then
      if c.status <> 'pending_review' then
        raise exception 'this campaign is not waiting for review' using errcode = '55000';
      end if;
      if c.applications_close_on < public.lagos_today() then
        raise exception 'the application deadline has passed; send it back instead' using errcode = '22023';
      end if;
      -- A start date that has passed while waiting for review: the business
      -- picks new dates. A campaign submitted before timelines existed has none.
      if c.post_from is not null and c.post_from < public.lagos_today() then
        raise exception 'timeline_in_past' using errcode = 'P0001';
      end if;
      new_status := 'open';
      update public.campaigns k
         set status = new_status, approved_at = now(), approved_by = caller,
             published_at = coalesce(k.published_at, now())
       where k.id = c.id;

    when 'reject' then
      if c.status <> 'pending_review' then
        raise exception 'this campaign is not waiting for review' using errcode = '55000';
      end if;
      if clean_note is null then
        raise exception 'say why it is being sent back' using errcode = '22023';
      end if;
      new_status := 'draft';
      update public.campaigns k set status = new_status, review_note = clean_note where k.id = c.id;

    when 'pause' then
      if c.status <> 'open' then
        raise exception 'only open campaigns can be paused' using errcode = '55000';
      end if;
      new_status := 'paused';
      update public.campaigns k set status = new_status where k.id = c.id;

    when 'resume' then
      if c.status <> 'paused' then
        raise exception 'only paused campaigns can be resumed' using errcode = '55000';
      end if;
      if c.applications_close_on < public.lagos_today() then
        raise exception 'the application deadline has passed; extend it first' using errcode = '22023';
      end if;
      new_status := 'open';
      update public.campaigns k set status = new_status where k.id = c.id;

    when 'close' then
      if c.status not in ('open', 'paused') then
        raise exception 'only open or paused campaigns can be closed' using errcode = '55000';
      end if;
      new_status := 'closed';
      update public.campaigns k set status = new_status, closed_at = now() where k.id = c.id;

    when 'take_down' then
      if c.status not in ('pending_review', 'open', 'paused') then
        raise exception 'this campaign is not live' using errcode = '55000';
      end if;
      if clean_note is null then
        raise exception 'give a reason the business will see' using errcode = '22023';
      end if;
      new_status := 'closed';
      update public.campaigns k
         set status = new_status, closed_at = now(), removed_reason = clean_note
       where k.id = c.id;
  end case;

  return new_status;
end;
$$;

revoke all on function public.transition_campaign(uuid, text, text) from public, anon;
