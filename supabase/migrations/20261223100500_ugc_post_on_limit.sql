-- A UGC campaign that asks creators to also post the content cannot ask for 10
-- pieces per creator (post-approval plan, Task 10 fix).
--
-- Invariant: a final submission carries one link per piece plus at least one live
-- post link, and submissions.links holds at most 10 (submit_work() and the column
-- check), so with post_on set deliverables_per_creator must be 9 or fewer or no
-- creator could ever submit. The app refuses it in parseUgcForm(); this is the
-- same rule for every role. Existing rows have post_on = '{}', so they satisfy it.
-- Applies regardless of the drafts switch, which can change while a campaign is a draft.
-- No function and no money path changes.

alter table public.ugc_campaign_terms
  add constraint ugc_terms_post_on_deliverables_check check (
    cardinality(post_on) = 0 or deliverables_per_creator <= 9
  );
