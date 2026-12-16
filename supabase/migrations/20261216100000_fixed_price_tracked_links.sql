-- Tracked links on fixed-price hires (design: docs/superpowers/specs/2026-12-16-fixed-price-tracked-links-design.md).
--
-- A fixed-price hire whose campaign has a destination gets one tracked link, so
-- the business sees clicks Pitchype counted. Clicks here are measurement only:
-- nothing reads them for money. Settlement, the cap, the window and the
-- per-click totals all stay per-click (settle_click_hire and
-- settle_due_click_hires already refuse other payment models).

-- 1. start_engagement(): make the link for any campaign with a destination.
create or replace function public.start_engagement(engagement uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  business uuid;
  e public.engagements;
  tries int := 0;
  started timestamptz := now();
begin
  select g.business_id into business from public.engagements g where g.id = engagement;
  perform 1 from public.users u where u.id = business for no key update;
  select * into e from public.engagements x where x.id = engagement for update;
  if e.id is null or me is null or e.creator_id is distinct from me then
    raise exception 'no_such_engagement' using errcode = 'P0001';
  end if;
  if e.status <> 'funded' then
    raise exception 'engagement_locked' using errcode = 'P0001';
  end if;

  update public.engagements x
     set status = 'in_progress', started_at = started, updated_at = now()
   where x.id = e.id;

  -- Per-click campaigns always get a link; fixed-price campaigns get one when
  -- the business has set a destination (the link measures, it never pays).
  if exists (
    select 1 from public.campaigns k
     where k.id = e.campaign_id
       and (k.payment_model = 'per_click' or k.destination_url is not null)
  ) then
    loop
      begin
        insert into public.tracked_links (code, engagement_id, campaign_id, business_id, creator_id)
        values (public.new_link_code(), e.id, e.campaign_id, e.business_id, e.creator_id);
        exit;
      exception when unique_violation then
        tries := tries + 1;
        if tries >= 5 then
          raise;
        end if;
      end;
    end loop;
  end if;

  -- A campaign with checkpoints gets this hire's kickoff and checkpoints,
  -- counted from the moment they started. Records only: no money, no status.
  if exists (select 1 from public.campaigns k where k.id = e.campaign_id and k.checkpoints_enabled) then
    perform public.create_hire_checkpoints(e.id, e.campaign_id, started);
  end if;
end;
$$;

-- 2. record_click(): fixed-price links count human visits until the hire settles.
create or replace function public.record_click(
  code text, visitor_hash text, ua_hash text, referrer_host text, source text, client_class text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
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
      when (
        select count(*) from public.link_clicks l
         where l.visitor_hash = visitor_hash and l.created_at > now() - interval '60 seconds'
      ) >= 20 then 'rate_limited'
    end;

    insert into public.link_clicks (link_id, visitor_hash, ua_hash, referrer_host, source, is_billable, filter_reason)
    values (link.id, visitor_hash, ua_hash, left(referrer_host, 255),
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
    when (
      select count(*) from public.link_clicks l
       where l.visitor_hash = visitor_hash and l.created_at > now() - interval '60 seconds'
    ) >= 20 then 'rate_limited'
  end;

  insert into public.link_clicks (link_id, visitor_hash, ua_hash, referrer_host, source, is_billable, filter_reason)
  values (link.id, visitor_hash, ua_hash, left(referrer_host, 255),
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
