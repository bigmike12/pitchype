-- Two things for the links on a campaign (follows 20261219100000_business_domains):
--
-- 1. The platform list becomes data an admin keeps (platform_domains), no longer
--    a list in a function. A link on a listed domain is allowed but always
--    waits for an admin; any other unverified link is refused.
-- 2. Every link on a campaign is scanned for malware and phishing by the server
--    when the campaign is sent (src/lib/url-scan.ts). link_scans keeps the
--    answers. A flagged link refuses the campaign; a link with no clean
--    answer sends it to an admin instead of straight to listing.

create table public.platform_domains (
  domain text primary key,
  note text check (note is null or char_length(note) between 2 and 200),
  added_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint platform_domains_domain_check check (
    domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
    and char_length(domain) between 4 and 253)
);

alter table public.platform_domains enable row level security;
create policy platform_domains_admin_read on public.platform_domains
  for select to authenticated
  using (public.current_user_role() = 'admin');
revoke all on public.platform_domains from public, anon, authenticated;
grant select on public.platform_domains to authenticated;

insert into public.platform_domains (domain) values
  ('instagram.com'), ('facebook.com'), ('tiktok.com'), ('youtube.com'), ('youtu.be'),
  ('x.com'), ('twitter.com'), ('linktr.ee'), ('spotify.com'), ('music.apple.com'),
  ('myshopify.com'), ('bumpa.shop'), ('selar.co');

create or replace function public.destination_on_platform(url text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.platform_domains p
     where regexp_replace(public.destination_host(url), '^www\.', '') = p.domain
        or public.destination_host(url) like '%.' || p.domain
  )
$$;

revoke all on function public.destination_on_platform(text) from public, anon, authenticated;
grant execute on function public.destination_on_platform(text) to service_role;

create function public.add_platform_domain(new_domain text, why text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins can change the platform list' using errcode = '42501';
  end if;
  insert into public.platform_domains (domain, note, added_by)
  values (new_domain, nullif(btrim(why), ''), public.current_user_id())
  on conflict (domain) do nothing;
end;
$$;

create function public.remove_platform_domain(dom text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins can change the platform list' using errcode = '42501';
  end if;
  delete from public.platform_domains where domain = dom;
end;
$$;

revoke all on function public.add_platform_domain(text, text) from public, anon;
revoke all on function public.remove_platform_domain(text) from public, anon;
grant execute on function public.add_platform_domain(text, text) to authenticated;
grant execute on function public.remove_platform_domain(text) to authenticated;

-- What the scanner said about a link. Only the server writes; admins read.
create table public.link_scans (
  url text primary key check (char_length(url) <= 2048),
  verdict text not null check (verdict in ('clean', 'unsafe')),
  threats text[] not null default '{}',
  provider text not null,
  scanned_at timestamptz not null default now()
);

alter table public.link_scans enable row level security;
create policy link_scans_admin_read on public.link_scans
  for select to authenticated
  using (public.current_user_role() = 'admin');
revoke all on public.link_scans from public, anon, authenticated;
grant select on public.link_scans to authenticated;

create function public.record_link_scan(scanned_url text, answer text, found text[], by_provider text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.link_scans (url, verdict, threats, provider, scanned_at)
  values (scanned_url, answer, coalesce(found, '{}'), by_provider, now())
  on conflict (url) do update
    set verdict = excluded.verdict, threats = excluded.threats,
        provider = excluded.provider, scanned_at = excluded.scanned_at
$$;

revoke all on function public.record_link_scan(text, text, text[], text) from public, anon, authenticated;
grant execute on function public.record_link_scan(text, text, text[], text) to service_role;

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
  link_urls text[];
  links_unscanned boolean := false;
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
      -- Every link on the campaign (the destination and the attached links) has
      -- been scanned by the server just before sending. A flagged link refuses
      -- the campaign; a link with no clean result (no scanner set up, or it
      -- didn't answer) sends it to an admin instead of straight to listing.
      select coalesce(array_agg(u), '{}') into link_urls
        from (select c.destination_url as u where c.destination_url is not null
              union
              select l.url from public.campaign_links l where l.campaign_id = c.id) x;
      if exists (select 1 from public.link_scans s
                  where s.url = any (link_urls) and s.verdict = 'unsafe'
                    and s.scanned_at > now() - interval '1 day') then
        raise exception 'link_unsafe' using errcode = 'P0001';
      end if;
      links_unscanned := exists (
        select 1 from unnest(link_urls) u
         where not exists (select 1 from public.link_scans s
                            where s.url = u and s.verdict = 'clean'
                              and s.scanned_at > now() - interval '1 day'));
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
         and not platform_link
         and not links_unscanned then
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
