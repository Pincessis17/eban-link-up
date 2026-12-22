-- EBAN-checked parcels: the sender and the traveler talk only to EBAN, never to each other.
--   * support_messages: one thread per parcel per customer (sender or traveler) with the EBAN team
--   * sender <-> traveler chat and calls stay only for old "direct" parcels
--   * the agent in Mauritius sets the pick-up time and place, and the sender sees it
--   * the sender sees who drops off / who collects (me or someone else)

-- 1. Chat with EBAN
create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.delivery_requests(id) on delete cascade,
  user_id uuid not null,          -- the customer this thread belongs to
  author_id uuid not null default auth.uid(),
  from_eban boolean not null default false,
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists support_messages_thread on public.support_messages (request_id, user_id, created_at);
alter table public.support_messages enable row level security;

drop policy if exists support_select on public.support_messages;
create policy support_select on public.support_messages for select to authenticated
  using (user_id = auth.uid() or public.is_agent());
drop policy if exists support_insert on public.support_messages;
create policy support_insert on public.support_messages for insert to authenticated
  with check (
    author_id = auth.uid()
    and ((user_id = auth.uid() and public.is_request_participant(request_id)) or public.is_agent())
  );

create or replace function public.support_message_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.from_eban := new.author_id <> new.user_id and public.is_agent();
  return new;
end $$;
drop trigger if exists support_message_stamp on public.support_messages;
create trigger support_message_stamp before insert on public.support_messages
  for each row execute function public.support_message_stamp();

create or replace function public.notify_support_message()
returns trigger language plpgsql security definer set search_path = public as $$
declare r public.delivery_requests; v_link text; v_agent uuid; v_name text;
begin
  select * into r from public.delivery_requests where id = new.request_id;
  if new.from_eban then
    v_link := case when new.user_id = r.sender_id then '/sender/requests/' || r.id || '?chat=eban'
                   else public.traveller_request_link(r.id, r.matched_traveller_id) end;
    if not exists (select 1 from public.notifications n where n.user_id = new.user_id and n.request_id = r.id
                   and n.type = 'eban_message' and not n.read_status) then
      perform public.notify(new.user_id, 'eban_message', 'New message from EBAN', left(new.body, 140), v_link, r.id);
    end if;
  else
    select coalesce(nullif(split_part(full_name, ' ', 1), ''), 'A customer') into v_name from public.profiles where id = new.author_id;
    for v_agent in
      select user_id from public.eban_agents
      union select id from public.profiles where role = 'Admin'
    loop
      if not exists (select 1 from public.notifications n where n.user_id = v_agent and n.request_id = r.id
                     and n.type = 'customer_message' and not n.read_status) then
        perform public.notify(v_agent, 'customer_message', v_name || ' sent EBAN a message', left(new.body, 140),
          '/agent/parcels/' || r.id, r.id);
      end if;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists notify_support_message on public.support_messages;
create trigger notify_support_message after insert on public.support_messages
  for each row execute function public.notify_support_message();

do $$ begin
  alter publication supabase_realtime add table public.support_messages;
exception when duplicate_object then null; end $$;

-- 2. Sender <-> traveler chat and calls only for old direct parcels
create or replace function public.request_chat_open(p_request_id uuid)
returns boolean language sql stable security definer set search_path to 'public' as $function$
  select public.is_admin() or exists (
    select 1 from public.delivery_requests dr
    where dr.id = p_request_id
      and dr.matched_traveller_id is not null
      and coalesce(dr.handover_mode, 'direct') = 'direct'
      and dr.status in ('matched', 'accepted_by_traveller', 'paid', 'dropped_off', 'handed_to_traveller',
                        'in_transit', 'delivered', 'completed', 'disputed')
  );
$function$;

create or replace function public.calls_open(p_request_id uuid)
returns boolean language sql stable security definer set search_path to 'public' as $function$
  select exists (select 1 from public.delivery_requests r where r.id = p_request_id
    and coalesce(r.handover_mode, 'direct') = 'direct'
    and r.status in ('paid', 'dropped_off', 'handed_to_traveller', 'in_transit', 'delivered', 'disputed'))
$function$;

-- 3. Pick-up in Mauritius, set by the agent
alter table public.parcel_checks
  add column if not exists pickup_at timestamptz,
  add column if not exists pickup_place text,
  add column if not exists pickup_note text;

create or replace function public.agent_set_pickup(p_request uuid, p_when timestamptz, p_place text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.delivery_requests; c public.parcel_checks;
  v_place text := left(nullif(btrim(coalesce(p_place, '')), ''), 200);
  v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 200);
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  if p_when is null then raise exception 'Pick a date and time'; end if;
  if v_place is null then raise exception 'Say where to collect it'; end if;
  if p_when < now() - interval '1 hour' then raise exception 'That time has passed'; end if;
  select * into r from public.delivery_requests where id = p_request;
  if not found then raise exception 'Request not found'; end if;
  select * into c from public.parcel_checks where request_id = p_request for update;
  if c.request_id is null or c.status not in ('with_traveler', 'at_arrivals') then
    raise exception 'This parcel is not waiting for pick-up';
  end if;
  update public.parcel_checks set pickup_at = p_when, pickup_place = v_place, pickup_note = v_note where request_id = p_request;
  perform public.notify(r.sender_id, 'eban_pickup_booked',
    case when c.pickup_at is null then 'Pick-up booked' else 'Pick-up time changed' end,
    'Pick-up: ' || to_char(p_when at time zone 'Indian/Mauritius', 'Dy FMDD Mon, HH24:MI') || ' at ' || v_place || '.' || coalesce(' ' || v_note, ''),
    '/sender/requests/' || r.id || '?step=collect', r.id);
end $$;
revoke all on function public.agent_set_pickup(uuid, timestamptz, text, text) from public, anon;
grant execute on function public.agent_set_pickup(uuid, timestamptz, text, text) to authenticated;

create or replace function public.get_parcel_check(p_request uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare r public.delivery_requests; c public.parcel_checks; v_sender boolean; v_trav boolean; v_agent boolean; v_name text; v_pts jsonb; v_left int;
begin
  select * into r from public.delivery_requests where id = p_request;
  if not found then return null; end if;
  v_sender := r.sender_id = auth.uid();
  v_trav := r.matched_traveller_id is not null and public.traveller_user(r.matched_traveller_id) = auth.uid();
  v_agent := public.is_agent();
  if not (v_sender or v_trav or v_agent) then return null; end if;
  select eban_points into v_pts from public.platform_settings where id;
  select * into c from public.parcel_checks where request_id = p_request;
  if not found then return jsonb_build_object('status', null, 'points', v_pts); end if;
  select split_part(coalesce(nullif(full_name, ''), 'EBAN'), ' ', 1) into v_name from public.profiles where id = c.checked_by;
  if v_agent then
    select greatest(5 - coalesce(code_attempts, 0), 0) into v_left from public.request_handover where request_id = p_request;
  end if;
  return jsonb_build_object(
    'status', c.status,
    'dropoff_code', case when v_sender or v_agent then c.dropoff_code end,
    'traveler_code', case when v_trav or v_agent then c.traveler_code end,
    'dropoff_slot', c.dropoff_slot, 'checked_at', c.checked_at, 'checked_by', v_name,
    'weight_kg', c.weight_kg, 'contents_match', c.contents_match, 'seal_number', c.seal_number,
    'refused_reason', c.refused_reason, 'handed_at', c.handed_at, 'arrival_at', c.arrival_at,
    'arrival_weight_kg', c.arrival_weight_kg, 'seal_intact', c.seal_intact, 'collected_at', c.collected_at,
    'code_attempts_left', v_left,
    'dropoff_at', c.dropoff_at, 'dropoff_note', c.dropoff_note,
    'pickup_at', case when v_sender or v_agent then c.pickup_at end,
    'pickup_place', case when v_sender or v_agent then c.pickup_place end,
    'pickup_note', case when v_sender or v_agent then c.pickup_note end,
    'points', v_pts);
end $function$;

-- 4. Who drops off / who collects, for the sender (and EBAN)
create or replace function public.get_handover_people(p_request_id uuid)
returns table(dropoff_by text, dropoff_name text, dropoff_phone text, pickup_by text, recipient_name text, recipient_phone text)
language sql stable security definer set search_path = public as $$
  select h.dropoff_by, h.dropoff_name, h.dropoff_phone, h.pickup_by, h.recipient_name, h.recipient_phone
  from public.request_handover h join public.delivery_requests r on r.id = h.request_id
  where h.request_id = p_request_id and (r.sender_id = auth.uid() or public.is_agent());
$$;
revoke all on function public.get_handover_people(uuid) from public, anon;
grant execute on function public.get_handover_people(uuid) to authenticated;
