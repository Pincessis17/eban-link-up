-- "Kwame A." on the sender's parcel page: the traveler's last initial, for the sender and EBAN only.
create or replace function public.request_traveler_initial(p_request_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select nullif(upper(left(split_part(trim(coalesce(tp.name, '')), ' ', 2), 1)), '')
  from public.delivery_requests r join public.traveller_profiles tp on tp.id = r.matched_traveller_id
  where r.id = p_request_id and (r.sender_id = auth.uid() or public.is_agent());
$$;
revoke all on function public.request_traveler_initial(uuid) from public, anon;
grant execute on function public.request_traveler_initial(uuid) to authenticated;
