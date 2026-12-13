-- Clicks per 1,000 verified followers (design
-- docs/superpowers/specs/2026-12-13-clicks-per-thousand-design.md).
--
-- Invariants:
--   * Read-only: nothing here writes, and no money, hire or review clock is touched.
--   * Only businesses and admins get rows (viewer_sees_creator_details()); anyone
--     else, including the service role, gets an empty result, never an error
--     that says whether a creator exists.
--   * Counts only hires that started (they have a tracked link) and settled, on
--     per-click campaigns. A started hire with no clicks counts and lowers the
--     rate; an unsettled, never-started or fixed-price hire does not.
--   * Followers are the sum of currently verified follower counts; self-reported
--     ranges never count.
--   * The rate (tenths of a click per 1,000 followers, rounded half up, bigint
--     math) exists only with at least 3 hires and 1,000 followers.

create function public.creator_click_rates(creators uuid[])
returns table (user_id uuid, clicks bigint, hires bigint, followers bigint, rate_tenths bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with hire_counts as (
    select t.creator_id,
           sum(t.billable_clicks)::bigint as clicks,
           count(*)::bigint as hires
      from public.tracked_links t
      join public.engagements e on e.id = t.engagement_id and e.settled_at is not null
      join public.campaigns c on c.id = t.campaign_id and c.payment_model = 'per_click'
     where t.creator_id = any (creators)
     group by t.creator_id
  ),
  verified as (
    select s.user_id, sum(s.verified_follower_count)::bigint as followers
      from public.creator_platform_status s
     where s.verified and s.user_id = any (creators)
     group by s.user_id
  )
  select h.creator_id,
         h.clicks,
         h.hires,
         coalesce(v.followers, 0)::bigint,
         case
           when h.hires >= 3 and coalesce(v.followers, 0) >= 1000
             then (h.clicks * 20000 + v.followers) / (2 * v.followers)
         end
    from hire_counts h
    left join verified v on v.user_id = h.creator_id
   where public.viewer_sees_creator_details()
$$;

revoke all on function public.creator_click_rates(uuid[]) from public, anon;
grant execute on function public.creator_click_rates(uuid[]) to authenticated;
