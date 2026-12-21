-- 20. EBAN-checked parcels: EBAN agents check, seal and hand over parcels (Accra -> Mauritius).
--     Needs 19-fixed-pricing.sql first (handover_mode).

-- Agents. Admins are agents too.
create table if not exists public.eban_agents (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  base text check (base in ('accra', 'mauritius')),
  added_at timestamptz not null default now()
);
alter table public.eban_agents enable row level security;
drop policy if exists eban_agents_select on public.eban_agents;
create policy eban_agents_select on public.eban_agents for select to authenticated using (public.is_admin() or user_id = auth.uid());
drop policy if exists eban_agents_admin on public.eban_agents;
create policy eban_agents_admin on public.eban_agents for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.is_agent() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.eban_agents where user_id = auth.uid());
$$;
grant execute on function public.is_agent() to authenticated;

-- Admin: add or remove an agent by email.
create or replace function public.admin_set_agent(p_email text, p_base text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_admin() then raise exception 'Only admins can change agents'; end if;
  select id into v_id from public.profiles where lower(email) = lower(trim(p_email));
  if v_id is null then raise exception 'No EBAN account with that email'; end if;
  if p_on then
    insert into public.eban_agents (user_id, base) values (v_id, nullif(p_base, ''))
    on conflict (user_id) do update set base = excluded.base;
  else
    delete from public.eban_agents where user_id = v_id;
  end if;
end $$;
revoke all on function public.admin_set_agent(text, text, boolean) from public, anon;
grant execute on function public.admin_set_agent(text, text, boolean) to authenticated;

-- Where EBAN meets people. Editable on the admin side.
alter table public.platform_settings add column if not exists eban_points jsonb default '{
  "dropoff": {"name": "EBAN point, Accra", "address": "[Address to confirm]", "slots": ["Weekdays 10:00-12:00", "Weekdays 16:00-18:00", "Saturday 10:00-13:00"]},
  "departure": {"place": "Kotoka Airport (ACC), Terminal 3, departures entrance", "note": "2 and a half hours before your flight"},
  "arrival": {"place": "SSR Airport (MRU), arrivals hall", "note": "Right after you land"},
  "collection": {"place": "SSR Airport arrivals hall, or the EBAN point in Mauritius", "note": "EBAN messages you a time"}
}'::jsonb;

create table if not exists public.parcel_checks (
  request_id uuid primary key references public.delivery_requests(id) on delete cascade,
  status text not null default 'awaiting_dropoff'
    check (status in ('awaiting_dropoff', 'checked', 'refused', 'with_traveler', 'at_arrivals', 'collected', 'seal_problem')),
  dropoff_code text not null,
  traveler_code text not null,
  dropoff_slot text,
  checked_by uuid references public.profiles(id) on delete set null,
  checked_at timestamptz,
  weight_kg numeric,
  contents_match boolean,
  seal_number text,
  refused_reason text,
  handed_by uuid references public.profiles(id) on delete set null,
  handed_at timestamptz,
  arrival_by uuid references public.profiles(id) on delete set null,
  arrival_at timestamptz,
  arrival_weight_kg numeric,
  seal_intact boolean,
  collected_by uuid references public.profiles(id) on delete set null,
  collected_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.parcel_checks enable row level security;
drop policy if exists parcel_checks_agent_select on public.parcel_checks;
create policy parcel_checks_agent_select on public.parcel_checks for select to authenticated using (public.is_agent());
revoke insert, update, delete on public.parcel_checks from anon, authenticated;

-- Agents can see the parcels they handle, and their photos.
drop policy if exists delivery_requests_agent_select on public.delivery_requests;
create policy delivery_requests_agent_select on public.delivery_requests for select to authenticated using (public.is_agent());
drop policy if exists request_evidence_agent_select on public.request_evidence;
create policy request_evidence_agent_select on public.request_evidence for select to authenticated using (public.is_agent());
drop policy if exists request_evidence_agent_insert on storage.objects;
create policy request_evidence_agent_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'request-evidence' and (storage.foldername(name))[1] = auth.uid()::text and public.is_agent());
drop policy if exists request_evidence_agent_read on storage.objects;
create policy request_evidence_agent_read on storage.objects for select to authenticated
  using (bucket_id = 'request-evidence' and public.is_agent());

-- New photo kinds: the agent's check-in photos and the arrival photo.
alter table public.request_evidence drop constraint if exists request_evidence_kind_check;
alter table public.request_evidence add constraint request_evidence_kind_check
  check (kind in ('payment_proof', 'handover_photo', 'delivery_photo', 'check_inside', 'check_items', 'check_sealed', 'arrival_photo'));

create or replace function public.add_request_evidence(p_request uuid, p_kind text, p_path text, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.delivery_requests; v_trav uuid; v_id uuid;
begin
  select * into r from public.delivery_requests where id = p_request;
  if not found then raise exception 'Request not found'; end if;
  v_trav := (select user_id from public.traveller_profiles where id = r.matched_traveller_id);
  if p_path is null or p_path not like auth.uid()::text || '/' || p_request::text || '/' || p_kind || '-%' then
    raise exception 'That file does not belong to this request';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'request-evidence' and name = p_path and owner_id = auth.uid()::text) then
    raise exception 'Upload the file first';
  end if;

  if p_kind = 'payment_proof' then
    if auth.uid() <> r.sender_id then raise exception 'Only the sender can add proof of payment'; end if;
    if r.status <> 'accepted_by_traveller' then raise exception 'This request is not waiting for payment'; end if;
  elsif p_kind = 'handover_photo' then
    if auth.uid() is distinct from v_trav then raise exception 'Only the traveler can add the collection photo'; end if;
    if r.status not in ('paid', 'dropped_off') then raise exception 'You can add the collection photo once the request is paid'; end if;
  elsif p_kind = 'delivery_photo' then
    if auth.uid() is distinct from v_trav then raise exception 'Only the traveler can add the delivery photo'; end if;
    if r.status not in ('handed_to_traveller', 'in_transit') then raise exception 'You can add the delivery photo once you have the parcel'; end if;
  elsif p_kind in ('check_inside', 'check_items', 'check_sealed') then
    if not public.is_agent() then raise exception 'Only EBAN agents can add check-in photos'; end if;
    if r.status not in ('paid', 'dropped_off') then raise exception 'This parcel is not waiting to be checked'; end if;
  elsif p_kind = 'arrival_photo' then
    if not public.is_agent() then raise exception 'Only EBAN agents can add the arrival photo'; end if;
    if r.status not in ('handed_to_traveller', 'in_transit') then raise exception 'This parcel is not on its way'; end if;
  else
    raise exception 'Unknown kind of file';
  end if;

  insert into public.request_evidence (request_id, kind, file_path, uploaded_by, note)
  values (p_request, p_kind, p_path, auth.uid(), nullif(trim(p_note), ''))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.new_code4() returns text language sql volatile as $$
  select lpad(floor(random() * 10000)::int::text, 4, '0');
$$;

-- When an EBAN-checked parcel is paid, it waits for drop-off.
create or replace function public.start_parcel_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.handover_mode = 'eban_checked' and new.status = 'paid' and old.status is distinct from 'paid' then
    insert into public.parcel_checks (request_id, dropoff_code, traveler_code)
    values (new.id, public.new_code4(), public.new_code4())
    on conflict (request_id) do nothing;
    perform public.notify(new.sender_id, 'eban_dropoff', 'Drop your parcel at EBAN',
      'Payment confirmed. Bring the ' || public.request_label(new) || ' open to the EBAN point so we can check and seal it.',
      '/sender/requests/' || new.id || '?step=dropoff', new.id);
  end if;
  return new;
end $$;
drop trigger if exists start_parcel_check on public.delivery_requests;
create trigger start_parcel_check after update of status on public.delivery_requests
  for each row execute function public.start_parcel_check();

-- What the sender, traveler or an agent may see about a parcel's check. Each side sees only its own code.
create or replace function public.get_parcel_check(p_request uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r public.delivery_requests; c public.parcel_checks; v_sender boolean; v_trav boolean; v_agent boolean; v_name text; v_pts jsonb;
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
  return jsonb_build_object(
    'status', c.status,
    'dropoff_code', case when v_sender or v_agent then c.dropoff_code end,
    'traveler_code', case when v_trav or v_agent then c.traveler_code end,
    'dropoff_slot', c.dropoff_slot, 'checked_at', c.checked_at, 'checked_by', v_name,
    'weight_kg', c.weight_kg, 'contents_match', c.contents_match, 'seal_number', c.seal_number,
    'refused_reason', c.refused_reason, 'handed_at', c.handed_at, 'arrival_at', c.arrival_at,
    'arrival_weight_kg', c.arrival_weight_kg, 'seal_intact', c.seal_intact, 'collected_at', c.collected_at,
    'points', v_pts);
end $$;
revoke all on function public.get_parcel_check(uuid) from public, anon;
grant execute on function public.get_parcel_check(uuid) to authenticated;

create or replace function public.choose_dropoff_slot(p_request uuid, p_slot text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.delivery_requests where id = p_request and sender_id = auth.uid()) then
    raise exception 'Request not found';
  end if;
  update public.parcel_checks set dropoff_slot = left(p_slot, 80) where request_id = p_request and status = 'awaiting_dropoff';
  if not found then raise exception 'This parcel is not waiting for drop-off'; end if;
end $$;
revoke all on function public.choose_dropoff_slot(uuid, text) from public, anon;
grant execute on function public.choose_dropoff_slot(uuid, text) to authenticated;

-- The agent's list of jobs.
create or replace function public.agent_jobs()
returns table(request_id uuid, check_status text, request_status text, item_type text, item_description text, weight_kg numeric,
  sender_name text, traveler_name text, traveler_phone text, departure_date date, dropoff_slot text, seal_number text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  return query
  select c.request_id, c.status, r.status, r.item_type, r.item_description, r.weight_kg,
         split_part(coalesce(nullif(p.full_name, ''), 'Sender'), ' ', 1), split_part(coalesce(tp.name, 'Traveler'), ' ', 1), tp.phone,
         t.departure_date, c.dropoff_slot, c.seal_number, c.created_at
  from public.parcel_checks c
  join public.delivery_requests r on r.id = c.request_id
  left join public.profiles p on p.id = r.sender_id
  left join public.traveller_profiles tp on tp.id = r.matched_traveller_id
  left join public.trips t on t.id = r.trip_id
  where c.status in ('awaiting_dropoff', 'checked', 'with_traveler', 'at_arrivals', 'seal_problem')
  order by coalesce(t.departure_date, current_date + 365), c.created_at;
end $$;
revoke all on function public.agent_jobs() from public, anon;
grant execute on function public.agent_jobs() to authenticated;

create or replace function public.agent_find_by_code(p_code text)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare v uuid; d text := regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  select request_id into v from public.parcel_checks where dropoff_code = d and status = 'awaiting_dropoff' order by created_at desc limit 1;
  if v is null then
    select request_id into v from public.parcel_checks where traveler_code = d and status = 'checked' order by created_at desc limit 1;
  end if;
  return v;
end $$;
revoke all on function public.agent_find_by_code(text) from public, anon;
grant execute on function public.agent_find_by_code(text) to authenticated;

-- 1. Drop-off: check, weigh, photograph and seal.
create or replace function public.agent_check_in(p_request uuid, p_code text, p_weight numeric, p_contents_match boolean, p_seal text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.delivery_requests; c public.parcel_checks;
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  select * into r from public.delivery_requests where id = p_request for update;
  select * into c from public.parcel_checks where request_id = p_request for update;
  if c.request_id is null or c.status <> 'awaiting_dropoff' or r.status not in ('paid', 'dropped_off') then
    raise exception 'This parcel is not waiting to be checked';
  end if;
  if regexp_replace(coalesce(p_code, ''), '\D', '', 'g') <> c.dropoff_code then raise exception 'That drop-off code is wrong'; end if;
  if not (public.has_evidence(p_request, 'check_inside') and public.has_evidence(p_request, 'check_items') and public.has_evidence(p_request, 'check_sealed')) then
    raise exception 'Take all three photos first';
  end if;
  if not coalesce(p_contents_match, false) then raise exception 'The contents don''t match. Refuse the parcel instead'; end if;
  if p_weight is null or p_weight <= 0 then raise exception 'Enter the weight'; end if;
  if p_weight > r.weight_kg * 1.1 + 0.2 then
    raise exception 'It weighs % kg but % kg was booked. Refuse it, or ask the sender to rebook', p_weight, r.weight_kg;
  end if;
  if length(trim(coalesce(p_seal, ''))) < 3 then raise exception 'Enter the seal number'; end if;

  update public.parcel_checks
     set status = 'checked', checked_by = auth.uid(), checked_at = now(), weight_kg = p_weight,
         contents_match = true, seal_number = upper(trim(p_seal))
   where request_id = p_request;
  update public.delivery_requests set status = 'dropped_off', dropped_off_at = now() where id = p_request;

  perform public.notify(r.sender_id, 'eban_checked', 'EBAN checked your parcel',
    'Your ' || public.request_label(r) || ' is checked and sealed (seal ' || upper(trim(p_seal)) || ').',
    '/sender/requests/' || r.id || '?step=checked', r.id);
  if r.matched_traveller_id is not null then
    perform public.notify(public.traveller_user(r.matched_traveller_id), 'eban_checked', 'Parcel checked and sealed',
      'EBAN checked the ' || public.request_label(r) || '. Collect it from your EBAN agent at the airport.',
      public.traveller_request_link(r.id, r.matched_traveller_id), r.id);
  end if;
end $$;
revoke all on function public.agent_check_in(uuid, text, numeric, boolean, text) from public, anon;
grant execute on function public.agent_check_in(uuid, text, numeric, boolean, text) to authenticated;

-- Refuse at drop-off: the booking is cancelled and the sender is refunded.
create or replace function public.agent_refuse(p_request uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.delivery_requests; c public.parcel_checks;
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why'; end if;
  select * into r from public.delivery_requests where id = p_request for update;
  select * into c from public.parcel_checks where request_id = p_request for update;
  if c.request_id is null or c.status not in ('awaiting_dropoff', 'checked') then raise exception 'This parcel can''t be refused now'; end if;
  update public.parcel_checks set status = 'refused', refused_reason = trim(p_reason), checked_by = auth.uid(), checked_at = now()
   where request_id = p_request;
  if r.trip_id is not null then
    update public.trips set available_kg = least(capacity_kg, available_kg + r.weight_kg) where id = r.trip_id;
  end if;
  update public.matches set status = 'rejected' where request_id = r.id and status in ('pending', 'accepted');
  update public.delivery_requests set status = 'cancelled' where id = r.id;
  perform public.notify(r.sender_id, 'eban_refused', 'EBAN couldn''t take your parcel',
    'Reason: ' || trim(p_reason) || '. EBAN will refund your payment.', '/sender/requests/' || r.id, r.id);
  if r.matched_traveller_id is not null then
    perform public.notify(public.traveller_user(r.matched_traveller_id), 'eban_refused', 'A parcel was cancelled',
      'EBAN didn''t accept the ' || public.request_label(r) || ', so you won''t carry it. Your space is free again.',
      public.traveller_request_link(r.id, r.matched_traveller_id), r.id);
  end if;
  perform public.notify_admins('refund_needed', 'Refund needed',
    'EBAN refused a paid ' || public.request_label(r) || ' at drop-off (' || trim(p_reason) || '). Refund the sender.', '/admin/payments', r.id);
end $$;
revoke all on function public.agent_refuse(uuid, text) from public, anon;
grant execute on function public.agent_refuse(uuid, text) to authenticated;

-- 2. Departure airport: hand the sealed parcel to the traveler, who shows their code.
create or replace function public.agent_hand_to_traveler(p_request uuid, p_code text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.delivery_requests; c public.parcel_checks;
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  select * into r from public.delivery_requests where id = p_request for update;
  select * into c from public.parcel_checks where request_id = p_request for update;
  if c.request_id is null or c.status <> 'checked' or r.status not in ('paid', 'dropped_off') then
    raise exception 'This parcel is not ready for the traveler';
  end if;
  if regexp_replace(coalesce(p_code, ''), '\D', '', 'g') <> c.traveler_code then raise exception 'That traveler code is wrong'; end if;
  update public.parcel_checks set status = 'with_traveler', handed_by = auth.uid(), handed_at = now() where request_id = p_request;
  update public.delivery_requests set status = 'handed_to_traveller', handed_to_traveller_at = now() where id = p_request;
  perform public.notify(r.sender_id, 'eban_handed', 'Your parcel is with the traveler',
    'EBAN handed the sealed ' || public.request_label(r) || ' to your traveler at the airport.', '/sender/requests/' || r.id || '?step=flight', r.id);
end $$;
revoke all on function public.agent_hand_to_traveler(uuid, text) from public, anon;
grant execute on function public.agent_hand_to_traveler(uuid, text) to authenticated;

-- 3. Arrival airport: seal intact -> EBAN has it, the traveler is paid. Seal broken -> dispute.
create or replace function public.agent_receive_at_arrivals(p_request uuid, p_seal_intact boolean, p_weight numeric)
returns text language plpgsql security definer set search_path = public as $$
declare r public.delivery_requests; c public.parcel_checks;
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  select * into r from public.delivery_requests where id = p_request for update;
  select * into c from public.parcel_checks where request_id = p_request for update;
  if c.request_id is null or c.status <> 'with_traveler' or r.status not in ('handed_to_traveller', 'in_transit') then
    raise exception 'This parcel is not on its way to you';
  end if;
  if not public.has_evidence(p_request, 'arrival_photo') then raise exception 'Take the arrival photo first'; end if;

  if not coalesce(p_seal_intact, false) then
    update public.parcel_checks set status = 'seal_problem', seal_intact = false, arrival_by = auth.uid(), arrival_at = now(),
           arrival_weight_kg = p_weight where request_id = p_request;
    update public.delivery_requests set status = 'disputed' where id = p_request;
    insert into public.disputes (request_id, raised_by, reason, status, kind)
    values (p_request, auth.uid(), 'Seal broken or different at arrival', 'open', 'seal');
    perform public.notify_admins('seal_problem', 'Seal problem at arrivals',
      'The seal on the ' || public.request_label(r) || ' was broken or different. EBAN keeps the payment while you look into it.', '/admin/disputes', r.id);
    perform public.notify(r.sender_id, 'seal_problem', 'We''re checking your parcel',
      'The seal looked different at arrival. EBAN is holding your payment and looking into it.', '/sender/requests/' || r.id, r.id);
    return 'dispute';
  end if;

  update public.parcel_checks set status = 'at_arrivals', seal_intact = true, arrival_by = auth.uid(), arrival_at = now(),
         arrival_weight_kg = p_weight where request_id = p_request;
  update public.delivery_requests set status = 'delivered', delivered_at = now() where id = p_request;
  if not exists (select 1 from public.payouts where request_id = r.id) then
    insert into public.payouts (traveller_id, request_id, amount, status)
    values (r.matched_traveller_id, r.id, greatest(coalesce(r.agreed_price, 0), 0), 'pending');
    update public.traveller_profiles set total_deliveries = total_deliveries + 1 where id = r.matched_traveller_id;
  end if;
  perform public.notify(public.traveller_user(r.matched_traveller_id), 'eban_received', 'EBAN has the parcel',
    'Thanks for carrying! Your $' || to_char(coalesce(r.agreed_price, 0), 'FM999990.00') || ' is on its way.',
    public.traveller_request_link(r.id, r.matched_traveller_id), r.id);
  perform public.notify(r.sender_id, 'eban_arrived', 'Your parcel is in Mauritius',
    'Seal intact. Your recipient collects it with the 4-digit code.', '/sender/requests/' || r.id || '?step=collect', r.id);
  return 'ok';
end $$;
revoke all on function public.agent_receive_at_arrivals(uuid, boolean, numeric) from public, anon;
grant execute on function public.agent_receive_at_arrivals(uuid, boolean, numeric) to authenticated;

-- 4. Collection: the recipient gives the sender's 4-digit code.
create or replace function public.agent_hand_to_recipient(p_request uuid, p_code text)
returns text language plpgsql security definer set search_path = public as $$
declare r public.delivery_requests; c public.parcel_checks; h public.request_handover;
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  select * into r from public.delivery_requests where id = p_request for update;
  select * into c from public.parcel_checks where request_id = p_request for update;
  if c.request_id is null or c.status <> 'at_arrivals' then raise exception 'This parcel is not waiting for collection'; end if;
  select * into h from public.request_handover where request_id = p_request for update;
  if h.request_id is null then raise exception 'This parcel has no collection code'; end if;
  if h.code_attempts >= 5 then return 'locked'; end if;
  if regexp_replace(coalesce(p_code, ''), '\D', '', 'g') is distinct from h.delivery_code then
    update public.request_handover set code_attempts = code_attempts + 1, updated_at = now() where request_id = p_request;
    return case when h.code_attempts + 1 >= 5 then 'locked' else 'wrong' end;
  end if;
  update public.request_handover set code_confirmed_at = now(), updated_at = now() where request_id = p_request;
  update public.parcel_checks set status = 'collected', collected_by = auth.uid(), collected_at = now() where request_id = p_request;
  update public.delivery_requests set status = 'completed', pickup_confirmed_at = now() where id = p_request;
  update public.payments set status = 'released' where request_id = p_request and status = 'held';
  perform public.notify(r.sender_id, 'eban_collected', 'Collected!',
    'Your recipient has the ' || public.request_label(r) || '. Thanks for sending with EBAN.', '/sender/requests/' || r.id, r.id);
  return 'ok';
end $$;
revoke all on function public.agent_hand_to_recipient(uuid, text) from public, anon;
grant execute on function public.agent_hand_to_recipient(uuid, text) to authenticated;

-- EBAN-checked parcels wait at EBAN for collection: they don't auto-complete after 72 hours.
create or replace function public.auto_release_delivered(p_hours integer default 72)
returns integer language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in
    select * from public.delivery_requests dr
    where dr.status = 'delivered' and dr.delivered_at is not null
      and dr.delivered_at < now() - make_interval(hours => p_hours)
      and dr.handover_mode <> 'eban_checked'
      and not exists (select 1 from public.disputes d where d.request_id = dr.id and d.status in ('open', 'under_review'))
    for update
  loop
    update public.delivery_requests set status = 'completed', pickup_confirmed_at = now() where id = r.id;
    update public.payments set status = 'released' where request_id = r.id and status = 'held';
    if not exists (select 1 from public.payouts where request_id = r.id) then
      insert into public.payouts (traveller_id, request_id, amount, status)
      values (r.matched_traveller_id, r.id, greatest(coalesce(r.agreed_price, 0), 0), 'pending');
      update public.traveller_profiles set total_deliveries = total_deliveries + 1 where id = r.matched_traveller_id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
