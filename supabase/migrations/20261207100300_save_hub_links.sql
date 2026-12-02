-- The editor saves a creator's whole link list in one call (Creator Hub
-- design §8), so a reorder, an edit and a delete land together or not at all.
-- Security invoker: the hub_links policies decide what the caller may touch,
-- so a link id that isn't theirs can only become a new link of their own.
-- A kept link keeps its id, so its click counts follow it.

create function public.save_hub_links(links jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  item jsonb;
  n integer;
  kept uuid;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(links) <> 'array' then
    raise exception 'links must be a list' using errcode = '22023';
  end if;
  if jsonb_array_length(links) > 20 then
    raise exception 'a hub has at most 20 links' using errcode = '23514';
  end if;
  if (select count(*) from jsonb_array_elements(links) e
       where coalesce((e ->> 'featured')::boolean, false)) > 1 then
    raise exception 'a hub has at most one featured link' using errcode = '23514';
  end if;

  -- Positions move around while the list is rewritten.
  set constraints public.hub_links_position_unique deferred;

  delete from public.hub_links
   where user_id = me
     and id not in (
       select (e ->> 'id')::uuid from jsonb_array_elements(links) e
        where e ? 'id' and e ->> 'id' is not null
     );
  update public.hub_links set featured = false where user_id = me and featured;

  for item, n in
    select e.value, e.ordinality::integer
      from jsonb_array_elements(links) with ordinality as e (value, ordinality)
  loop
    kept := null;
    if item ? 'id' and item ->> 'id' is not null then
      update public.hub_links
         set title = item ->> 'title',
             url = item ->> 'url',
             featured = coalesce((item ->> 'featured')::boolean, false),
             position = n
       where id = (item ->> 'id')::uuid and user_id = me
      returning id into kept;
    end if;
    if kept is null then
      insert into public.hub_links (user_id, title, url, featured, position)
      values (me, item ->> 'title', item ->> 'url',
              coalesce((item ->> 'featured')::boolean, false), n);
    end if;
  end loop;
end;
$$;

revoke all on function public.save_hub_links(jsonb) from public, anon;
grant execute on function public.save_hub_links(jsonb) to authenticated;
