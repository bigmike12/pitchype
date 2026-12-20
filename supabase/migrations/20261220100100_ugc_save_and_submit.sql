-- UGC campaigns, part 2: saving a UGC draft and submitting it
-- (design docs/superpowers/specs/2026-12-19-ugc-campaigns-design.md, section 5).
-- A UGC campaign has no platforms, deliverable rows or timeline of its own; its
-- brief and rights live in ugc_campaign_terms. Nothing here changes a money function.

-- A list of short points from the browser, trimmed. An item that is empty after
-- trimming is refused (ugc_points_ok accepts whitespace, so the check is here).
-- Private to the save function below.
create function public.ugc_clean_points(points jsonb)
returns text[]
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  cleaned text[];
begin
  if points is null or jsonb_typeof(points) = 'null' then
    return '{}';
  end if;
  if jsonb_typeof(points) <> 'array' then
    raise exception 'ugc_terms_invalid' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(btrim(p.item) order by p.position), '{}') into cleaned
    from jsonb_array_elements_text(points) with ordinality as p (item, position);
  if exists (select 1 from unnest(cleaned) x where x is null or x = '') then
    raise exception 'ugc_terms_invalid' using errcode = 'P0001';
  end if;
  return cleaned;
end;
$$;
revoke all on function public.ugc_clean_points(jsonb) from public, anon, authenticated;

-- A plain list of words (platforms, languages) from the browser. Only the count
-- is checked here (the table); the values are checked in TypeScript.
create function public.ugc_text_list(items jsonb)
returns text[]
language plpgsql
immutable
security invoker
set search_path = ''
as $$
begin
  if items is null or jsonb_typeof(items) = 'null' then
    return '{}';
  end if;
  if jsonb_typeof(items) <> 'array' then
    raise exception 'ugc_terms_invalid' using errcode = 'P0001';
  end if;
  return coalesce(
    (select array_agg(btrim(p.item) order by p.position)
       from jsonb_array_elements_text(items) with ordinality as p (item, position)),
    '{}');
end;
$$;
revoke all on function public.ugc_text_list(jsonb) from public, anon, authenticated;

-- Creates or updates a UGC draft and its terms in one call. `shared` carries the
-- fields every campaign has (title, brief, guidelines, niches, states, price_kobo,
-- places, applications_close_on, deliver_by, content_style); `terms` carries the
-- ugc_campaign_terms columns. Contact-detail checks stay in TypeScript, as for
-- influencer campaigns. security definer so it can set campaign_type, which no
-- role may write; it therefore checks the caller, the owner and the type itself.
create function public.save_ugc_campaign_draft(
  campaign_id uuid,
  shared jsonb,
  terms jsonb
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  caller uuid := public.current_user_id();
  existing public.campaigns;
  saved_id uuid;
  clean_script text := nullif(btrim(terms->>'script'), '');
  clean_equipment text := nullif(btrim(terms->>'equipment_note'), '');
begin
  if caller is null or public.current_user_role() is distinct from 'business' then
    raise exception 'businesses save campaign drafts' using errcode = '42501';
  end if;

  if campaign_id is not null then
    select * into existing from public.campaigns k
     where k.id = campaign_id and k.business_id = caller and k.status = 'draft'
       for update;
    if existing.id is null then
      -- Not theirs, not a draft or not there: the message save_campaign_draft gives.
      raise exception 'no draft campaign with that id' using errcode = 'P0002';
    end if;
    if existing.campaign_type <> 'ugc' then
      raise exception 'wrong_campaign_type' using errcode = 'P0001';
    end if;
  end if;

  if terms is null or jsonb_typeof(terms) <> 'object' or shared is null or jsonb_typeof(shared) <> 'object' then
    raise exception 'ugc_terms_invalid' using errcode = 'P0001';
  end if;

  saved_id := public.save_campaign_draft(
    campaign_id,
    btrim(shared->>'title'),
    btrim(shared->>'brief'),
    nullif(btrim(shared->>'guidelines'), ''),
    public.ugc_text_list(shared->'niches'),
    public.ugc_text_list(shared->'states'),
    false,
    (shared->>'price_kobo')::bigint,
    (shared->>'places')::integer,
    (shared->>'applications_close_on')::date,
    null,
    (shared->>'deliver_by')::date,
    '[]'::jsonb,
    '[]'::jsonb,
    'fixed',
    null, null, true, '{}',
    null,
    false, null, null, '{}',
    false,
    nullif(btrim(shared->>'content_style'), '')
  );

  if campaign_id is null then
    update public.campaigns k set campaign_type = 'ugc' where k.id = saved_id;
  end if;

  insert into public.ugc_campaign_terms as t (
    campaign_id, product, objective, content_format, usage_platforms, max_video_seconds,
    deliverables_per_creator, talking_points, dos, donts, script_mode, script,
    languages, equipment_note, samples_required,
    rights_organic_social, rights_paid_ads, rights_website, rights_product_pages,
    rights_email, rights_repost_by_others, rights_portfolio, rights_months, rights_territory
  )
  values (
    saved_id,
    btrim(terms->>'product'),
    btrim(terms->>'objective'),
    btrim(terms->>'content_format'),
    public.ugc_text_list(terms->'usage_platforms'),
    (terms->>'max_video_seconds')::smallint,
    (terms->>'deliverables_per_creator')::smallint,
    public.ugc_clean_points(terms->'talking_points'),
    public.ugc_clean_points(terms->'dos'),
    public.ugc_clean_points(terms->'donts'),
    btrim(terms->>'script_mode'),
    clean_script,
    public.ugc_text_list(terms->'languages'),
    clean_equipment,
    coalesce((terms->>'samples_required')::boolean, true),
    coalesce((terms->>'rights_organic_social')::boolean, false),
    coalesce((terms->>'rights_paid_ads')::boolean, false),
    coalesce((terms->>'rights_website')::boolean, false),
    coalesce((terms->>'rights_product_pages')::boolean, false),
    coalesce((terms->>'rights_email')::boolean, false),
    coalesce((terms->>'rights_repost_by_others')::boolean, false),
    coalesce((terms->>'rights_portfolio')::boolean, true),
    (terms->>'rights_months')::smallint,
    btrim(terms->>'rights_territory')
  )
  on conflict on constraint ugc_campaign_terms_pkey do update
    set product = excluded.product,
        objective = excluded.objective,
        content_format = excluded.content_format,
        usage_platforms = excluded.usage_platforms,
        max_video_seconds = excluded.max_video_seconds,
        deliverables_per_creator = excluded.deliverables_per_creator,
        talking_points = excluded.talking_points,
        dos = excluded.dos,
        donts = excluded.donts,
        script_mode = excluded.script_mode,
        script = excluded.script,
        languages = excluded.languages,
        equipment_note = excluded.equipment_note,
        samples_required = excluded.samples_required,
        rights_organic_social = excluded.rights_organic_social,
        rights_paid_ads = excluded.rights_paid_ads,
        rights_website = excluded.rights_website,
        rights_product_pages = excluded.rights_product_pages,
        rights_email = excluded.rights_email,
        rights_repost_by_others = excluded.rights_repost_by_others,
        rights_portfolio = excluded.rights_portfolio,
        rights_months = excluded.rights_months,
        rights_territory = excluded.rights_territory;

  return saved_id;
end;
$$;

revoke all on function public.save_ugc_campaign_draft(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_ugc_campaign_draft(uuid, jsonb, jsonb) to authenticated;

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
      if c.campaign_type = 'ugc' then
        -- A UGC campaign has no platforms, deliverable rows or timeline: its
        -- brief and rights are the terms row, which must exist.
        if not exists (select 1 from public.ugc_campaign_terms t where t.campaign_id = c.id) then
          raise exception 'ugc_terms_incomplete' using errcode = 'P0001';
        end if;
      else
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
