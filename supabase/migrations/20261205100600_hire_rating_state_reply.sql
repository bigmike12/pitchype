-- Hire ratings: the rater sees the reply to their own rating on the hire page
-- (design: docs/superpowers/specs/2026-11-28-hire-ratings-design.md §4.5). The
-- rating_reply notice sends the rater there and says the reply is waiting.
--
-- Invariants this migration protects:
--   1. A party's own rating carries the other side's reply only once the hire
--      is revealed (a reply can't be written earlier; this is the second lock)
--      and only while the rating isn't hidden: hiding takes the reply with it.
--   2. The rater is told their rating was hidden (`hidden`), never by whom or
--      why here; the rating_hidden notice carries the reason.
--   3. Everything else is unchanged from 20261205100100_hire_rating_reads.

create or replace function public.hire_rating_state(engagement uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  e public.engagements;
  revealed boolean;
  refusal text;
  closes_at timestamptz;
  other uuid;
begin
  select * into e from public.engagements where id = engagement;
  if not found then
    raise exception 'not_party' using errcode = 'P0001';
  end if;

  revealed := public.hire_rating_revealed(engagement);

  if public.current_user_role() = 'admin' then
    -- The rateable rule doesn't depend on the side, so the business stands in.
    if public.hire_rateable(engagement, e.business_id) is null then
      closes_at := public.hire_rating_closes_at(engagement);
    end if;
    return jsonb_build_object(
      'rateable', false,
      'closes_at', closes_at,
      'revealed', revealed,
      'business', (select jsonb_build_object('stars', r.stars, 'comment', r.comment, 'reply', r.reply,
                                             'hidden_at', r.hidden_at)
                     from public.hire_ratings r
                    where r.engagement_id = engagement and r.rater_id = e.business_id),
      'creator', (select jsonb_build_object('stars', r.stars, 'comment', r.comment, 'reply', r.reply,
                                            'hidden_at', r.hidden_at)
                    from public.hire_ratings r
                   where r.engagement_id = engagement and r.rater_id = e.creator_id)
    );
  end if;

  if me is null or me not in (e.business_id, e.creator_id) then
    raise exception 'not_party' using errcode = 'P0001';
  end if;
  other := case when me = e.business_id then e.creator_id else e.business_id end;

  refusal := public.hire_rateable(engagement, me);
  if refusal is null then
    closes_at := public.hire_rating_closes_at(engagement);
  end if;

  return jsonb_build_object(
    'rateable', refusal is null,
    'closes_at', closes_at,
    'revealed', revealed,
    'mine', (select jsonb_build_object(
                      'stars', r.stars,
                      'comment', r.comment,
                      'reply', case when revealed and r.hidden_at is null then r.reply end,
                      'hidden', r.hidden_at is not null)
               from public.hire_ratings r
              where r.engagement_id = engagement and r.rater_id = me),
    'theirs', case when revealed then
                (select jsonb_build_object('stars', r.stars, 'comment', r.comment, 'reply', r.reply)
                   from public.hire_ratings r
                  where r.engagement_id = engagement and r.rater_id = other and r.hidden_at is null)
              end
  );
end;
$$;

revoke all on function public.hire_rating_state(uuid) from public, anon;
grant execute on function public.hire_rating_state(uuid) to authenticated;
