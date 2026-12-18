-- A campaign becomes `completed` once its work is done. Until now nothing set
-- the status: a campaign stayed `open` for ever after every hire had settled,
-- so it kept showing under "Live" in the business's list and counted as live
-- on the admin overview.
--
-- The rule (campaign_is_finished): the campaign is a listed one (not the
-- hidden campaign behind a rate-card order), it is `open`, and
--   1. it can take no more hires: its application deadline has passed, or
--      every place is held (held_places, the same count apply and approve use);
--   2. at least one hire was paid for (a campaign nobody was hired on never
--      "completes"; it just runs out);
--   3. every hire has ended: settled (accepted, auto-released, refunded) or
--      cancelled, an unpaid hire past its deadline counting as cancelled; a hire
--      still awaiting payment, funded, in progress, submitted, denied or in
--      dispute keeps the campaign open;
--   4. no application is still waiting for a decision, and none was hired and
--      then lapsed unpaid (the business can still hire that creator again).
--      Approving needs an `open` campaign, so completing one with a decision
--      waiting would take that choice away from the business.
-- Paused and closed campaigns are left as they are: pausing and closing are
-- the business's (or an admin's) own acts.
--
-- What this protects:
--   1. It moves no money and touches no engagement: it only sets a campaign's
--      status, after every hire has ended. No money function is changed.
--   2. Safe to run twice or late: the sweep re-checks each campaign under its
--      lock (the same lock approve_application takes first), so a hire approved
--      at the same moment either wins, and the campaign stays open, or comes
--      second and is refused because the campaign is no longer open.
--   3. Only the daily job calls it (service role).
--
-- After completion a campaign's wording, deadline and places can't change
-- (campaigns_before_write allows edits only while draft, open or paused), and
-- nobody can apply or be approved on it.

create function public.campaign_is_finished(campaign uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.source = 'campaign'
    and c.status = 'open'
    and (c.applications_close_on < public.lagos_today()
         or public.held_places(c.id) >= c.places)
    and exists (
      select 1 from public.engagements e
       where e.campaign_id = c.id and e.funded_at is not null)
    and not exists (
      select 1 from public.engagements e
       where e.campaign_id = c.id
         and e.status not in ('accepted', 'auto_released', 'refunded', 'cancelled', 'paid_out')
         and not public.engagement_lapsed(e))
    and not exists (
      select 1 from public.applications a
       where a.campaign_id = c.id
         and (a.status in ('submitted', 'shortlisted')
              or public.hire_ended_unpaid(a.id)))
  from public.campaigns c
  where c.id = campaign
$$;

-- The daily sweep. Returns how many campaigns it completed.
create function public.complete_finished_campaigns()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  candidate uuid;
  done integer := 0;
begin
  for candidate in
    select c.id from public.campaigns c
     where c.source = 'campaign' and c.status = 'open'
       and public.campaign_is_finished(c.id)
  loop
    -- Lock only the ones that look finished, then ask again: what was true a
    -- moment ago may not be.
    perform 1 from public.campaigns c where c.id = candidate for update;
    if coalesce(public.campaign_is_finished(candidate), false) then
      update public.campaigns c set status = 'completed' where c.id = candidate;
      done := done + 1;
    end if;
  end loop;
  return done;
end;
$$;

revoke all on function public.campaign_is_finished(uuid) from public, anon, authenticated, service_role;
revoke all on function public.complete_finished_campaigns() from public, anon, authenticated;
grant execute on function public.complete_finished_campaigns() to service_role;
