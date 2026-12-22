-- Who's flying: show how full each trip is ("8 kg of 12 kg left") and the traveler's last initial ("Kwame A.").
drop function if exists public.browse_open_trips();
create function public.browse_open_trips()
returns table(id uuid, origin_country text, origin_city text, destination_country text, destination_city text,
  departure_date date, arrival_date date, available_kg numeric, price_per_kg numeric, restricted_item_preferences text,
  traveller_first_name text, traveller_rating numeric, traveller_deliveries integer, traveller_verified boolean,
  is_mine boolean, eban_checked_only boolean, capacity_kg numeric, traveller_last_initial text)
language sql stable security definer set search_path to 'public' as $function$
  select t.id, t.origin_country, t.origin_city, t.destination_country, t.destination_city,
         t.departure_date, t.arrival_date, t.available_kg, t.price_per_kg, t.restricted_item_preferences,
         split_part(coalesce(tp.name, 'Traveler'), ' ', 1), tp.rating, tp.total_deliveries,
         (tp.verification_status = 'approved'), (tp.user_id = auth.uid()), t.eban_checked_only,
         t.capacity_kg,
         nullif(upper(left(split_part(trim(coalesce(tp.name, '')), ' ', 2), 1)), '')
  from public.trips t join public.traveller_profiles tp on tp.id = t.traveller_id
  where t.status = 'open' and t.departure_date >= current_date and t.available_kg > 0
  order by t.departure_date asc;
$function$;
revoke all on function public.browse_open_trips() from public, anon;
grant execute on function public.browse_open_trips() to authenticated;
