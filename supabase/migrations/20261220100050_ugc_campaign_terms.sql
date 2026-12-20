-- UGC campaigns, part 1: the campaign type and the terms a UGC brief carries
-- (design docs/superpowers/specs/2026-12-19-ugc-campaigns-design.md, section 5).
-- campaign_type is independent of payment_model; UGC is fixed price for now.
-- Nothing here changes a money function.

alter table public.campaigns
  add column campaign_type text not null default 'influencer'
    check (campaign_type in ('influencer', 'ugc'));

-- A later project relaxes this when UGC can be paid per view.
alter table public.campaigns
  add constraint campaigns_ugc_fixed_check check (campaign_type <> 'ugc' or payment_model = 'fixed');

-- The type is fixed once a campaign leaves draft. No role is granted a write on
-- the column: the function that saves a UGC draft (a later migration) sets it.
create function public.campaigns_type_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.status <> 'draft' and new.campaign_type is distinct from old.campaign_type then
    raise exception 'the campaign type is locked once a campaign is submitted' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger campaigns_type_guard
  before update on public.campaigns
  for each row execute function public.campaigns_type_guard();

-- A list of short points: at most max_items entries, each 1 to max_chars characters.
-- A function because a check constraint can't hold a subquery over the array.
create function public.ugc_points_ok(points text[], max_items integer, max_chars integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select points is not null
     and cardinality(points) <= max_items
     and not exists (
       select 1 from unnest(points) as p
        where p is null or char_length(p) not between 1 and max_chars
     )
$$;

create table public.ugc_campaign_terms (
  campaign_id uuid primary key references public.campaigns (id) on delete cascade,

  -- the brief
  product text not null check (char_length(product) between 2 and 200),
  objective text not null check (char_length(objective) between 1 and 300),
  content_format text not null check (content_format in ('video', 'image', 'carousel', 'mixed')),
  usage_platforms text[] not null default '{}' check (cardinality(usage_platforms) <= 6),
  max_video_seconds smallint check (max_video_seconds is null or max_video_seconds between 5 and 600),
  deliverables_per_creator smallint not null check (deliverables_per_creator between 1 and 10),
  talking_points text[] not null default '{}' check (public.ugc_points_ok(talking_points, 8, 200)),
  dos text[] not null default '{}' check (public.ugc_points_ok(dos, 8, 200)),
  donts text[] not null default '{}' check (public.ugc_points_ok(donts, 8, 200)),
  script_mode text not null check (script_mode in ('provided', 'optional', 'creator_writes')),
  script text,

  -- the creators
  languages text[] not null default '{}' check (cardinality(languages) <= 5),
  equipment_note text check (equipment_note is null or char_length(equipment_note) between 1 and 300),
  samples_required boolean not null default true,

  -- the usage rights
  rights_organic_social boolean not null default false,
  rights_paid_ads boolean not null default false,
  rights_website boolean not null default false,
  rights_product_pages boolean not null default false,
  rights_email boolean not null default false,
  rights_repost_by_others boolean not null default false,
  rights_portfolio boolean not null default true,
  rights_months smallint check (rights_months is null or rights_months in (3, 6, 12, 24)),
  rights_territory text not null check (rights_territory in ('nigeria', 'africa', 'worldwide')),

  -- a script is held only when the brief provides one
  constraint ugc_terms_script_check check (
    (script_mode = 'provided' and script is not null and char_length(script) between 1 and 2000)
    or (script_mode <> 'provided' and script is null)
  ),
  -- at least one of the five usage rights is ticked (reposting and portfolio are extras)
  constraint ugc_terms_usage_check check (
    rights_organic_social or rights_paid_ads or rights_website or rights_product_pages or rights_email
  )
);

-- Default deny: no policies, no direct grants. Businesses write through the
-- save function and creators read through the campaign functions (later tasks).
alter table public.ugc_campaign_terms enable row level security;
revoke all on table public.ugc_campaign_terms from anon, authenticated;

-- What a creator was shown is what applies, so terms freeze with the campaign.
create function public.ugc_campaign_terms_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.campaigns c where c.id = old.campaign_id and c.status <> 'draft'
  ) then
    raise exception 'UGC terms are locked once a campaign is submitted' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger ugc_campaign_terms_guard
  before update on public.ugc_campaign_terms
  for each row execute function public.ugc_campaign_terms_guard();
