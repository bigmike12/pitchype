-- A hidden rating reaches the rated person without its stars or reply.
--
-- own_received_ratings() (from 20261205100100_hire_rating_reads, its only
-- definition) already left out a hidden rating's comment, but still returned
-- its stars and the reply to it. The ratings page shows a hidden rating only
-- as "Removed by Pitchype", so nothing it hid should reach the browser: the
-- stars and the reply are null too. Every other column and the order are as
-- before; replied_at stays, as it says only when a reply was written.

create or replace function public.own_received_ratings()
returns table (
  rating_id uuid,
  engagement_id uuid,
  stars smallint,
  comment text,
  rater_name text,
  rated_month date,
  reply text,
  replied_at timestamptz,
  reply_editable boolean,
  hidden boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.engagement_id,
         case when r.hidden_at is null then r.stars end,
         case when r.hidden_at is null then r.comment end,
         case when r.rater_role = 'business' then b.business_name else p.display_name end,
         date_trunc('month', timezone('Africa/Lagos', r.created_at))::date,
         case when r.hidden_at is null then r.reply end,
         r.replied_at,
         r.hidden_at is null and (r.replied_at is null or now() < r.replied_at + interval '7 days'),
         r.hidden_at is not null
    from public.hire_ratings r
    left join public.business_profiles b on b.user_id = r.rater_id
    left join public.influencer_profiles p on p.user_id = r.rater_id
   where r.rated_id = public.current_user_id()
     and public.hire_rating_revealed(r.engagement_id)
   order by r.created_at desc, r.id desc
$$;

revoke all on function public.own_received_ratings() from public, anon;
grant execute on function public.own_received_ratings() to authenticated;
