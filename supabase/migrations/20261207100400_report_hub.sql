-- Reports on the Creator Hub (design §7.2, docs/superpowers/specs/2026-12-02-creator-hub-design.md).
--
-- A creator can have a published Hub without a marketplace listing, so the
-- report button on pitchype.me/<handle> needs report_creator() to find them
-- too. The report is the same profile_reports row; an admin's "hide" hides
-- both the profile and the Hub (hub_visible). Otherwise as in 20261109133549.
create or replace function public.report_creator(
  creator_slug text,
  reason_code public.report_reason,
  note text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  reported uuid;
begin
  select c.user_id into reported from public.listed_creators c where c.slug = creator_slug;
  if reported is null then
    select p.user_id into reported from public.influencer_profiles p
     where p.slug = creator_slug and public.hub_visible(p);
  end if;
  if reported is null then
    raise exception 'no listed creator with that address' using errcode = 'P0002';
  end if;

  insert into public.profile_reports (user_id, reason, details, reporter_user_id)
  values (reported, reason_code, nullif(btrim(note), ''), public.current_user_id());
end;
$$;
