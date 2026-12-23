-- UGC campaigns that also ask the creator to post the content (post-approval
-- plan, Task 9; design docs/superpowers/specs/2026-12-20-post-approval-design.md
-- section 4.5).
--
-- Invariants:
--   * post_on is part of the terms row, so it is locked with the rest once the
--     campaign leaves draft (ugc_campaign_terms_guard() already refuses every
--     update to the row), and it is frozen with the rest in usage_agreements
--     (apply_to_ugc_campaign() stores to_jsonb of the whole row).
--   * Empty means delivery only, which is every campaign made before this: the
--     column defaults to '{}', so existing rows and old-style saves read as none.
--   * Only the four platforms we can check a link for are allowed, at most four.
--   * save_ugc_campaign_draft() is re-created from 20261220100100 with only the
--     post_on column added to the insert and the conflict update. A terms object
--     with no post_on key saves as '{}' (ugc_text_list(null) is '{}').
--   * get_own_ugc_campaign(), campaign_card() and apply_to_ugc_campaign() return
--     the terms row whole (to_jsonb), so none of them is touched.
-- No money function changes.

alter table public.ugc_campaign_terms
  add column post_on text[] not null default '{}',
  add constraint ugc_terms_post_on_check check (
    post_on <@ array['tiktok', 'instagram', 'youtube', 'x']::text[]
    and cardinality(post_on) <= 4
  );

-- Creates or updates a UGC draft and its terms in one call. `shared` carries the
-- fields every campaign has (title, brief, guidelines, niches, states, price_kobo,
-- places, applications_close_on, deliver_by, content_style); `terms` carries the
-- ugc_campaign_terms columns. Contact-detail checks stay in TypeScript, as for
-- influencer campaigns. security definer so it can set campaign_type, which no
-- role may write; it therefore checks the caller, the owner and the type itself.
create or replace function public.save_ugc_campaign_draft(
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
    rights_email, rights_repost_by_others, rights_portfolio, rights_months, rights_territory,
    post_on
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
    btrim(terms->>'rights_territory'),
    public.ugc_text_list(terms->'post_on')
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
        rights_territory = excluded.rights_territory,
        post_on = excluded.post_on;

  return saved_id;
end;
$$;

revoke all on function public.save_ugc_campaign_draft(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_ugc_campaign_draft(uuid, jsonb, jsonb) to authenticated;
