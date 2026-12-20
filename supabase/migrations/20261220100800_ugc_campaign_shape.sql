-- UGC campaigns, part 9: closing the gaps the final review found (design
-- docs/superpowers/specs/2026-12-19-ugc-campaigns-design.md). No money
-- function changes.
--
-- Invariants:
--   * A UGC campaign never carries an influencer-only field. Checkpoints and
--     final requirements would make submit_work() refuse a UGC delivery (the
--     UGC form sends links only), so the 7-day review clock could never start;
--     a destination link is for pay per click and fixed influencer posts. The
--     shape is a check constraint, so every role is held to it, including a
--     business updating its own draft through the column grants.
--   * A UGC campaign has no platform or deliverable rows. They are an
--     influencer campaign's brief; a trigger refuses them for every role.
--   * usage_agreements is the record of what a creator accepted: it is
--     append-only for every role, the table owner and the service role included.
--   * A hire still stored as awaiting payment after its 48 hours is lapsed, so
--     its licence is none, not pending.

-- save_ugc_campaign_draft() creates the row through save_campaign_draft() with
-- exactly these defaults (checkpoints off, no final requirements, no
-- destination link) and sets the type afterwards, so it satisfies this.
alter table public.campaigns
  add constraint campaigns_ugc_shape_check
  check (
    campaign_type <> 'ugc'
    or (not checkpoints_enabled
        and cardinality(final_requirements) = 0
        and destination_url is null)
  );

-- security definer so it can read the campaign whoever inserts the row.
create function public.refuse_ugc_campaign_rows()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.campaigns k
              where k.id = new.campaign_id and k.campaign_type = 'ugc') then
    raise exception 'wrong_campaign_type' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.refuse_ugc_campaign_rows() from public, anon, authenticated, service_role;

create trigger campaign_platforms_not_ugc
  before insert on public.campaign_platforms
  for each row execute function public.refuse_ugc_campaign_rows();

create trigger campaign_deliverables_not_ugc
  before insert on public.campaign_deliverables
  for each row execute function public.refuse_ugc_campaign_rows();

-- Append-only: the triggers fire for every role and also under
-- session_replication_role = replica. A cascade from a deleted application
-- reaches the row trigger too and is refused; that is intended, because an
-- application with an agreement can't be deleted in any case (its hires
-- restrict the delete, and the agreement's campaign and creator keys don't
-- cascade).
create trigger usage_agreements_append_only
  before update or delete on public.usage_agreements
  for each row execute function public.reject_change('usage_agreements_append_only');

create trigger usage_agreements_no_truncate
  before truncate on public.usage_agreements
  for each statement execute function public.reject_change('usage_agreements_append_only');

alter table public.usage_agreements enable always trigger usage_agreements_append_only;
alter table public.usage_agreements enable always trigger usage_agreements_no_truncate;

revoke update, delete, truncate on table public.usage_agreements from service_role;

-- hire_usage_agreement(), as in 20261220100300, with one more branch: an unpaid
-- hire past its deadline reads as lapsed (engagement_lapsed, the one rule every
-- screen uses), so it has no licence rather than a pending one.
create or replace function public.hire_usage_agreement(engagement uuid)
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
  if e.status = 'cancelled' or public.engagement_lapsed(e) then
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
