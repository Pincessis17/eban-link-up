-- Posting a parcel request: always EBAN-checked, and the sender's ID and face check must be sent in
-- (approved or waiting for review). Same rule book_trip already applies.
create or replace function public.guard_new_request()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.sender_id = auth.uid() then
    new.handover_mode := 'eban_checked';
    if not public.sender_checks_sent(auth.uid()) then
      raise exception 'Send in your ID and face check first. It takes about 2 minutes.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists guard_new_request on public.delivery_requests;
create trigger guard_new_request before insert on public.delivery_requests
  for each row execute function public.guard_new_request();
