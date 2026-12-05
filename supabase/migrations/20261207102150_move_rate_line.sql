-- Reordering a rate card: swap a line with its neighbour (design §5.1 in
-- docs/superpowers/specs/2026-12-03-rate-card-design.md). A swap is two updates
-- that must happen together, and PostgREST sends one statement at a time, so
-- it lives here. `position` is unique per creator but deferrable
-- (20261207101800), so the two rows can pass through the same number inside
-- one transaction.
--
-- Only the signed-in creator's own lines move. Anything else (not theirs, no
-- neighbour in that direction) changes nothing and says nothing.

create function public.move_rate_line(line uuid, dir text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  mine public.rate_card_lines;
  other public.rate_card_lines;
begin
  if me is null or dir not in ('up', 'down') then
    return;
  end if;

  select l.* into mine from public.rate_card_lines l
   where l.id = line and l.user_id = me for update;
  if mine.id is null then
    return;
  end if;

  -- The nearest line on the other side, whatever gaps removed lines left.
  if dir = 'up' then
    select l.* into other from public.rate_card_lines l
     where l.user_id = me and l.position < mine.position
     order by l.position desc limit 1 for update;
  else
    select l.* into other from public.rate_card_lines l
     where l.user_id = me and l.position > mine.position
     order by l.position asc limit 1 for update;
  end if;
  if other.id is null then
    return;
  end if;

  set constraints public.rate_card_lines_position_unique deferred;
  update public.rate_card_lines set position = other.position where id = mine.id;
  update public.rate_card_lines set position = mine.position where id = other.id;
end;
$$;

revoke all on function public.move_rate_line(uuid, text) from public, anon;
grant execute on function public.move_rate_line(uuid, text) to authenticated;
