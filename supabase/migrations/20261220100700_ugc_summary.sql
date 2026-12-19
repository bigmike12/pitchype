-- UGC campaigns, part 8: the results summary for a business's UGC campaign.
-- Read only: it writes nothing and no money function is touched (CLAUDE.md §6).
-- For the campaign's business and admins; everyone else, a missing campaign and
-- an influencer campaign get the same refusal, no_such_campaign (P0001), so it
-- says nothing about campaigns the caller can't see.
--
-- Keys:
--   hired                      hires not cancelled or refunded (an unpaid hire past its
--                              deadline counts as cancelled, as engagement_json shows it)
--   paid                       of those, funded or later (funded_at is set)
--   deliverables_expected      paid x deliverables_per_creator
--   submitted                  hires with at least one submission
--   approved                   hires accepted or auto-released (a split release counts)
--   submissions, denials       submissions made, and how many were denied
--   revision_rate              denials / submissions as a ratio to 3 decimals (0.333 = a third);
--                              null when there are no submissions
--   avg_delivery_days          mean days from the hire's start of work (engagements.started_at)
--                              to its first submission, to 0.1; null when none
--   spent_kobo                 sum of released_kobo, whole kobo
--   cost_per_deliverable_kobo  spent_kobo / (approved x deliverables_per_creator), integer
--                              division (floors); null when none approved
-- Money is integer kobo throughout; revision_rate and avg_delivery_days are the only
-- fractional values.

create function public.campaign_ugc_summary(campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  caller uuid := public.current_user_id();
  caller_role text := public.current_user_role()::text;
  found_campaign public.campaigns;
  per_creator integer;
  hired integer;
  paid integer;
  submitted integer;
  approved integer;
  submission_count integer;
  denial_count integer;
  spent bigint;
  avg_days numeric;
begin
  if caller is null or caller_role not in ('business', 'admin') then
    raise exception 'no_such_campaign' using errcode = 'P0001';
  end if;

  select * into found_campaign from public.campaigns k
   where k.id = campaign and k.campaign_type = 'ugc';
  if found_campaign.id is null
     or (caller_role = 'business' and found_campaign.business_id <> caller) then
    raise exception 'no_such_campaign' using errcode = 'P0001';
  end if;

  select t.deliverables_per_creator into per_creator
    from public.ugc_campaign_terms t where t.campaign_id = campaign;
  if per_creator is null then
    raise exception 'no_such_campaign' using errcode = 'P0001';
  end if;

  select count(*)::integer,
         (count(*) filter (where e.funded_at is not null))::integer,
         (count(*) filter (where e.status in ('accepted', 'auto_released')))::integer,
         coalesce(sum(e.released_kobo), 0)::bigint
    into hired, paid, approved, spent
    from public.engagements e
   where e.campaign_id = campaign
     and e.status not in ('cancelled', 'refunded')
     and not public.engagement_lapsed(e);

  select count(distinct s.engagement_id)::integer,
         count(*)::integer,
         (count(*) filter (where s.status = 'denied'))::integer
    into submitted, submission_count, denial_count
    from public.submissions s
    join public.engagements e on e.id = s.engagement_id
   where e.campaign_id = campaign
     and e.status not in ('cancelled', 'refunded')
     and not public.engagement_lapsed(e);

  select avg(extract(epoch from first_sub.at - e.started_at) / 86400.0)
    into avg_days
    from public.engagements e
    join lateral (
      select min(s.created_at) as at from public.submissions s where s.engagement_id = e.id
    ) first_sub on first_sub.at is not null
   where e.campaign_id = campaign
     and e.started_at is not null
     and e.status not in ('cancelled', 'refunded')
     and not public.engagement_lapsed(e);

  return jsonb_build_object(
    'hired', hired,
    'paid', paid,
    'deliverables_expected', paid * per_creator,
    'submitted', submitted,
    'approved', approved,
    'submissions', submission_count,
    'denials', denial_count,
    'revision_rate', case when submission_count = 0 then null
                          else round(denial_count::numeric / submission_count, 3) end,
    'avg_delivery_days', case when avg_days is null then null else round(avg_days, 1) end,
    'spent_kobo', spent,
    'cost_per_deliverable_kobo', case when approved = 0 then null
                                      else spent / (approved::bigint * per_creator) end
  );
end;
$$;

revoke all on function public.campaign_ugc_summary(uuid) from public, anon;
grant execute on function public.campaign_ugc_summary(uuid) to authenticated;
