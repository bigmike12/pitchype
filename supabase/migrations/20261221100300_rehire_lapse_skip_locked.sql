-- Rehire offers: the lapse never waits on an offer someone else is holding.
--
-- lapse_due_rehire_offers() runs inside send_rehire_offer() (after it locks the
-- business's `users` row) and in the daily job. accept_rehire_offer() and the
-- decline and withdraw functions lock one offer row, and accepting then takes a
-- share-style lock on the business's `users` row through a foreign key. An
-- offer being accepted at the moment it expires, while the business sends a new
-- offer to the same creator, let those two wait on each other and the database
-- aborted one. With `for update skip locked` the lapse passes over an offer
-- that is being decided: that offer is handled by the person deciding it (they
-- see it is still open until its time has run out, and every function re-reads
-- it under its lock), and the next lapse picks up whatever is left. The same
-- offer is never lapsed twice, so the business is still told exactly once.
-- Only the row selection changes; the status change, the notice and the
-- grants are those of 20261221100100.

create or replace function public.lapse_due_rehire_offers(who uuid default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r record;
  lapsed integer := 0;
begin
  for r in
    with due as (
      update public.rehire_offers o
         set status = 'lapsed', decided_at = now()
       where o.id in (
               select d.id
                 from public.rehire_offers d
                where d.status = 'pending'
                  and d.expires_at <= now()
                  and (who is null or d.business_id = who or d.creator_id = who)
                  for update skip locked
             )
      returning o.id, o.business_id, o.creator_id, o.title, o.price_kobo
    )
    select * from due
  loop
    perform public.notify(r.business_id, 'rehire_offer_lapsed', jsonb_build_object(
      'offer_id', r.id,
      'name', public.display_name_of(r.creator_id),
      'title', r.title,
      'price_kobo', r.price_kobo));
    lapsed := lapsed + 1;
  end loop;
  return lapsed;
end;
$$;

-- create or replace keeps the grants, but state them so a reader need not look.
revoke all on function public.lapse_due_rehire_offers(uuid) from public, anon, authenticated, service_role;
