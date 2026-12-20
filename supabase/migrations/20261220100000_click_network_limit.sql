-- A limit per network on tracked-link clicks.
--
-- Pay per click bills a click once per visitor per link per 24 hours, and
-- allows a visitor 20 hits a minute. A "visitor" was a keyed hash of the IP
-- address AND the User-Agent, so anyone who changed the User-Agent on each
-- request was a new visitor every time: a creator could fill their cap, and
-- be paid the business's budget, with a loop around their own tracked link.
--
-- Each click now also stores network_hash, a keyed hash of the address alone
-- (the full IPv4 address, or the IPv6 /64; src/lib/clicks.ts hashNetwork()).
-- record_click() bills at most 5 clicks per link per network in 24 hours.
-- Five, not one: many phones in Nigeria share one public address, and a post
-- that does well can send several real people from the same one. Raise or
-- lower per_network_limit below with that trade-off in mind.
--
-- Money: no ledger or settlement function changes. Settlement reads
-- billable_clicks as before; this only decides which clicks are billable.
-- Clicks recorded before this migration have no network_hash and are never
-- counted against a network. Lock order is unchanged (engagement for share,
-- then the link for update), so the count below is taken under the link's lock.

alter table public.link_clicks add column network_hash text;

alter table public.link_clicks
  add constraint link_clicks_network_size_check check (char_length(network_hash) <= 128);

alter table public.link_clicks drop constraint link_clicks_reason_check;
alter table public.link_clicks add constraint link_clicks_reason_check check (filter_reason is null or filter_reason in (
  'preview', 'bot', 'blocked_channel', 'hire_ended', 'window_closed', 'cap_reached',
  'repeat', 'network_limit', 'rate_limited'
));

create index link_clicks_network_idx on public.link_clicks (link_id, network_hash, created_at)
  where network_hash is not null;

-- One signature only: the new argument has a default so a caller that doesn't
-- send it still works (and skips the network check), but the old six-argument
-- function must not stay beside it.
drop function public.record_click(text, text, text, text, text, text);

create function public.record_click(
  code text, visitor_hash text, ua_hash text, referrer_host text, source text, client_class text,
  network_hash text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  per_network_limit constant integer := 5;
  hire uuid;
  e public.engagements;
  link public.tracked_links;
  k public.campaigns;
  cap bigint;
  reason text;
begin
  select t.engagement_id into hire from public.tracked_links t where t.code = code;
  if hire is null then
    return null;
  end if;
  select * into e from public.engagements g where g.id = hire for share;
  select * into link from public.tracked_links t where t.code = code for update;
  select * into k from public.campaigns c where c.id = link.campaign_id;

  if k.payment_model <> 'per_click' then
    -- Measurement only: no cap, no click window, no notice, no money.
    reason := case
      when client_class = 'preview' then 'preview'
      when client_class <> 'human' then 'bot'
      when source = any (k.blocked_channels) then 'blocked_channel'
      when e.settled_at is not null or e.status not in ('in_progress', 'submitted', 'denied', 'disputed') then 'hire_ended'
      when exists (
        select 1 from public.link_clicks l
         where l.link_id = link.id and l.visitor_hash = visitor_hash and l.is_billable
           and l.created_at > now() - interval '24 hours'
      ) then 'repeat'
      when network_hash is not null and (
        select count(*) from public.link_clicks l
         where l.link_id = link.id and l.network_hash = network_hash and l.is_billable
           and l.created_at > now() - interval '24 hours'
      ) >= per_network_limit then 'network_limit'
      when (
        select count(*) from public.link_clicks l
         where l.visitor_hash = visitor_hash and l.created_at > now() - interval '60 seconds'
      ) >= 20 then 'rate_limited'
    end;

    insert into public.link_clicks (link_id, visitor_hash, network_hash, ua_hash, referrer_host, source, is_billable, filter_reason)
    values (link.id, visitor_hash, network_hash, ua_hash, left(referrer_host, 255),
            case when source in ('whatsapp', 'telegram', 'facebook', 'instagram', 'tiktok', 'x', 'youtube',
                                 'snapchat', 'other_site') then source else 'unknown' end,
            reason is null, reason);

    update public.tracked_links t
       set total_hits = t.total_hits + 1,
           billable_clicks = t.billable_clicks + (case when reason is null then 1 else 0 end)
     where t.id = link.id;

    return jsonb_build_object(
      'destination', k.destination_url,
      'utmTags', k.utm_tags,
      'campaignId', k.id,
      'billable', reason is null,
      'reason', reason
    );
  end if;

  cap := e.agreed_price_kobo / e.cpc_kobo;

  reason := case
    when client_class = 'preview' then 'preview'
    when client_class <> 'human' then 'bot'
    when source = any (k.blocked_channels) then 'blocked_channel'
    when e.status <> 'in_progress' or e.clicks_stopped_at is not null then 'hire_ended'
    when not public.click_window_open(k.deliver_by, now()) then 'window_closed'
    when link.billable_clicks >= cap then 'cap_reached'
    when exists (
      select 1 from public.link_clicks l
       where l.link_id = link.id and l.visitor_hash = visitor_hash and l.is_billable
         and l.created_at > now() - interval '24 hours'
    ) then 'repeat'
    when network_hash is not null and (
      select count(*) from public.link_clicks l
       where l.link_id = link.id and l.network_hash = network_hash and l.is_billable
         and l.created_at > now() - interval '24 hours'
    ) >= per_network_limit then 'network_limit'
    when (
      select count(*) from public.link_clicks l
       where l.visitor_hash = visitor_hash and l.created_at > now() - interval '60 seconds'
    ) >= 20 then 'rate_limited'
  end;

  insert into public.link_clicks (link_id, visitor_hash, network_hash, ua_hash, referrer_host, source, is_billable, filter_reason)
  values (link.id, visitor_hash, network_hash, ua_hash, left(referrer_host, 255),
          case when source in ('whatsapp', 'telegram', 'facebook', 'instagram', 'tiktok', 'x', 'youtube',
                               'snapchat', 'other_site') then source else 'unknown' end,
          reason is null, reason);

  update public.tracked_links t
     set total_hits = t.total_hits + 1,
         billable_clicks = t.billable_clicks + (case when reason is null then 1 else 0 end)
   where t.id = link.id;

  if reason is null and link.billable_clicks + 1 = cap then
    perform public.notify(e.creator_id, 'click_cap_reached', jsonb_build_object(
        'engagement_id', e.id,
        'campaign_title', k.title,
        'cap', cap,
        'earned_kobo', e.agreed_price_kobo),
      'click_cap:' || e.id);
  end if;

  return jsonb_build_object(
    'destination', k.destination_url,
    'utmTags', k.utm_tags,
    'campaignId', k.id,
    'billable', reason is null,
    'reason', reason
  );
end;
$$;

revoke all on function public.record_click(text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_click(text, text, text, text, text, text, text) to service_role;
