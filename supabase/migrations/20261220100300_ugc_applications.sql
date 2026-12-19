-- UGC campaigns, part 4: applying with sample links and a recorded acceptance of
-- the usage terms (design docs/superpowers/specs/2026-12-19-ugc-campaigns-design.md,
-- sections 5 and 8). apply_to_campaign() is not changed: apply_to_ugc_campaign()
-- calls it, then writes the samples and the agreement in the same transaction.
-- Nothing here touches a money function.
--
-- Invariants:
--   * A UGC application cannot commit without a usage agreement, whichever
--     function made it (a deferred constraint trigger, so calling plain
--     apply_to_campaign() on a UGC campaign cannot skip the creator's acceptance).
--   * The agreement is written once: applying again after a lapse keeps the
--     first accepted_at and the first frozen terms.
--   * Only the hire's business, its creator and admins read an agreement; the
--     tables have no policies and no grants for any client role.
--
-- Errors (P0001): usage_terms_not_accepted, samples_required, samples_invalid,
-- wrong_campaign_type, no_such_engagement.

create table public.application_samples (
  application_id uuid not null references public.applications (id) on delete cascade,
  position smallint not null check (position between 1 and 3),
  url text not null check (char_length(url) between 1 and 500 and url like 'https://%'),
  caption text check (caption is null or char_length(caption) between 1 and 100),
  primary key (application_id, position)
);

-- What the creator accepted, frozen at the moment they applied.
create table public.usage_agreements (
  application_id uuid primary key references public.applications (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id),
  creator_id uuid not null references public.users (id),
  terms jsonb not null,
  accepted_at timestamptz not null default now()
);
create index usage_agreements_campaign_idx on public.usage_agreements (campaign_id);
create index usage_agreements_creator_idx on public.usage_agreements (creator_id);

-- Default deny: read only through the functions below.
alter table public.application_samples enable row level security;
alter table public.usage_agreements enable row level security;
revoke all on table public.application_samples from anon, authenticated;
revoke all on table public.usage_agreements from anon, authenticated;

-- The backstop. Security definer so it can read the agreement table; it fires
-- at commit, after apply_to_ugc_campaign() has written the agreement.
create function public.applications_ugc_agreement_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.applications a where a.id = new.id)
     and exists (select 1 from public.campaigns k where k.id = new.campaign_id and k.campaign_type = 'ugc')
     and not exists (select 1 from public.usage_agreements u where u.application_id = new.id) then
    raise exception 'usage_terms_not_accepted' using errcode = 'P0001';
  end if;
  return null;
end;
$$;
revoke all on function public.applications_ugc_agreement_check() from public, anon, authenticated;

create constraint trigger applications_ugc_agreement_required
  after insert on public.applications
  deferrable initially deferred
  for each row execute function public.applications_ugc_agreement_check();

-- sample_links is a JSON list of up to 3 objects: {"url": "https://...", "caption": "..."}
-- (caption optional). Only the shape is checked here; the allowed hosts and the
-- link scan are the server's job.
create function public.apply_to_ugc_campaign(
  campaign uuid,
  proposed_price_kobo bigint,
  note text,
  sample_links jsonb,
  accept boolean
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  k public.campaigns;
  t public.ugc_campaign_terms;
  links jsonb := coalesce(sample_links, '[]'::jsonb);
  item jsonb;
  link_url text;
  link_caption text;
  new_application uuid;
begin
  if me is null or public.current_user_role() is distinct from 'influencer' then
    raise exception 'creators apply to campaigns' using errcode = '42501';
  end if;

  select * into k from public.campaigns c where c.id = campaign;
  -- A campaign that is missing or not open reads the same as it does in apply_to_campaign().
  if k.id is null or k.status <> 'open' then
    raise exception 'campaign_closed' using errcode = 'P0001';
  end if;
  if k.campaign_type <> 'ugc' then
    raise exception 'wrong_campaign_type' using errcode = 'P0001';
  end if;
  if accept is distinct from true then
    raise exception 'usage_terms_not_accepted' using errcode = 'P0001';
  end if;

  if jsonb_typeof(links) <> 'array' or jsonb_array_length(links) > 3 then
    raise exception 'samples_invalid' using errcode = 'P0001';
  end if;
  for item in select value from jsonb_array_elements(links) loop
    if jsonb_typeof(item) <> 'object'
       or jsonb_typeof(item -> 'url') is distinct from 'string'
       or jsonb_typeof(coalesce(item -> 'caption', 'null'::jsonb)) not in ('string', 'null') then
      raise exception 'samples_invalid' using errcode = 'P0001';
    end if;
    link_url := btrim(item ->> 'url');
    link_caption := nullif(btrim(item ->> 'caption'), '');
    if char_length(link_url) not between 1 and 500
       or link_url not like 'https://%'
       or char_length(coalesce(link_caption, 'x')) > 100 then
      raise exception 'samples_invalid' using errcode = 'P0001';
    end if;
  end loop;

  select * into t from public.ugc_campaign_terms u where u.campaign_id = k.id;
  if t.campaign_id is null then
    raise exception 'wrong_campaign_type' using errcode = 'P0001';
  end if;
  if t.samples_required and jsonb_array_length(links) = 0 then
    raise exception 'samples_required' using errcode = 'P0001';
  end if;

  -- Identity, standing, blocks, eligibility, price, the lapsed-hire path and the
  -- notice to the business are all apply_to_campaign()'s, unchanged. It reads the
  -- caller through auth.uid(), which a security definer caller keeps.
  new_application := public.apply_to_campaign(campaign, proposed_price_kobo, note);

  delete from public.application_samples s where s.application_id = new_application;
  insert into public.application_samples (application_id, position, url, caption)
  select new_application, ordinality::smallint, btrim(value ->> 'url'), nullif(btrim(value ->> 'caption'), '')
    from jsonb_array_elements(links) with ordinality;

  -- Written once: a second application after a lapse keeps the first acceptance.
  insert into public.usage_agreements (application_id, campaign_id, creator_id, terms)
  values (new_application, k.id, me, to_jsonb(t))
  on conflict (application_id) do nothing;

  return new_application;
end;
$$;
revoke all on function public.apply_to_ugc_campaign(uuid, bigint, text, jsonb, boolean) from public, anon;
grant execute on function public.apply_to_ugc_campaign(uuid, bigint, text, jsonb, boolean) to authenticated;

-- The agreement for a hire, for its business, its creator and admins. Anyone
-- else, and a hire that does not exist, gets the same answer. Null when the hire
-- is not a UGC one (no agreement was recorded).
-- Licence: it starts when the hire's money was released in full (accepted or
-- auto-released); a refund or a split gives none; it ends rights_months later,
-- or never when the terms had no end date.
create function public.hire_usage_agreement(engagement uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  e public.engagements;
  ag public.usage_agreements;
  months integer;
  licence_state text;
  starts timestamptz;
  ends timestamptz;
begin
  if me is null then
    raise exception 'no_such_engagement' using errcode = 'P0001';
  end if;
  select * into e from public.engagements x where x.id = engagement;
  if e.id is null
     or not (me = e.business_id or me = e.creator_id or public.current_user_role() = 'admin') then
    raise exception 'no_such_engagement' using errcode = 'P0001';
  end if;

  select * into ag from public.usage_agreements u where u.application_id = e.application_id;
  if ag.application_id is null then
    return null;
  end if;

  months := (ag.terms ->> 'rights_months')::integer;
  if e.status = 'cancelled' then
    licence_state := 'none';
  elsif e.settled_at is null then
    licence_state := 'pending';
  elsif e.status in ('accepted', 'auto_released') and e.released_kobo = e.agreed_price_kobo then
    starts := e.settled_at;
    if months is not null then
      ends := ((e.settled_at at time zone 'UTC') + make_interval(months => months)) at time zone 'UTC';
    end if;
    licence_state := case when ends is not null and now() >= ends then 'ended' else 'active' end;
  else
    licence_state := 'none';
  end if;

  return jsonb_build_object(
    'terms', ag.terms,
    'creator_accepted_at', ag.accepted_at,
    'business_approved_at', e.approved_at,
    'licence', jsonb_build_object('state', licence_state, 'starts_at', starts, 'ends_at', ends)
  );
end;
$$;
revoke all on function public.hire_usage_agreement(uuid) from public, anon;
grant execute on function public.hire_usage_agreement(uuid) to authenticated;
