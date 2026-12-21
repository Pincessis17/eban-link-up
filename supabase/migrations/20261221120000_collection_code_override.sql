-- 22. When the collection code locks (5 wrong tries), an EBAN admin can
--     (a) reset it: new 4-digit code, tries back to 0, the sender is told the new code, or
--     (b) hand the parcel over after checking the recipient's ID.
-- Both are logged in admin_audit_log. Only the last 4 ID digits are ever stored.
-- Safe to run more than once.

create or replace function public.admin_reset_collection_code(p_request uuid)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare r public.delivery_requests; c public.parcel_checks; v_code text; v_sender text;
begin
  if not public.is_admin() then raise exception 'EBAN admins only'; end if;
  select * into r from public.delivery_requests where id = p_request for update;
  if not found then raise exception 'Request not found'; end if;
  select * into c from public.parcel_checks where request_id = p_request for update;
  if c.request_id is null or c.status <> 'at_arrivals' then raise exception 'This parcel is not waiting for collection'; end if;
  if not exists (select 1 from public.request_handover where request_id = p_request) then
    raise exception 'This parcel has no collection code';
  end if;
  v_code := public.new_code4();
  update public.request_handover
     set delivery_code = v_code, code_attempts = 0, updated_at = now()
   where request_id = p_request;
  insert into public.admin_audit_log (at, actor_id, actor_email, actor_kind, action, table_name, row_id, changes)
  values (now(), auth.uid(), (select email from auth.users where id = auth.uid()), 'admin',
          'reset_collection_code', 'request_handover', p_request::text, jsonb_build_object('code_attempts', 0));
  perform public.notify(r.sender_id, 'eban_code_reset', 'New collection code',
    'Your new collection code is ' || v_code || '. Give it to the person collecting.',
    '/sender/requests/' || r.id || '?step=collect', r.id);
  -- Returns the sender's first name, for the "New code sent to ..." message.
  select split_part(coalesce(nullif(full_name, ''), 'the sender'), ' ', 1) into v_sender from public.profiles where id = r.sender_id;
  return coalesce(v_sender, 'the sender');
end $$;

create or replace function public.admin_handover_with_id(p_request uuid, p_name text, p_id_last4 text, p_note text default null)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare r public.delivery_requests; c public.parcel_checks; v_name text := btrim(coalesce(p_name, ''));
begin
  if not public.is_admin() then raise exception 'EBAN admins only'; end if;
  if length(v_name) < 3 then raise exception 'Enter the recipient''s full name'; end if;
  if coalesce(p_id_last4, '') !~ '^\d{4}$' then raise exception 'Enter the last 4 digits of the ID'; end if;
  select * into r from public.delivery_requests where id = p_request for update;
  if not found then raise exception 'Request not found'; end if;
  select * into c from public.parcel_checks where request_id = p_request for update;
  if c.request_id is null or c.status <> 'at_arrivals' then raise exception 'This parcel is not waiting for collection'; end if;

  -- Same end state as a correct code in agent_hand_to_recipient.
  update public.request_handover set code_confirmed_at = now(), updated_at = now() where request_id = p_request;
  update public.parcel_checks set status = 'collected', collected_by = auth.uid(), collected_at = now() where request_id = p_request;
  update public.delivery_requests set status = 'completed', pickup_confirmed_at = now() where id = p_request;
  update public.payments set status = 'released' where request_id = p_request and status = 'held';

  insert into public.admin_audit_log (at, actor_id, actor_email, actor_kind, action, table_name, row_id, changes)
  values (now(), auth.uid(), (select email from auth.users where id = auth.uid()), 'admin',
          'handover_with_id', 'parcel_checks', p_request::text,
          jsonb_build_object('recipient_name', left(v_name, 120), 'id_last4', p_id_last4, 'note', left(nullif(btrim(coalesce(p_note, '')), ''), 500)));
  perform public.notify(r.sender_id, 'eban_collected', 'Collected!',
    'Your recipient has the ' || public.request_label(r) || '. EBAN checked ' || split_part(v_name, ' ', 1) || '''s ID at collection.',
    '/sender/requests/' || r.id, r.id);
  return 'ok';
end $$;

revoke all on function public.admin_reset_collection_code(uuid) from public, anon;
revoke all on function public.admin_handover_with_id(uuid, text, text, text) from public, anon;
grant execute on function public.admin_reset_collection_code(uuid) to authenticated;
grant execute on function public.admin_handover_with_id(uuid, text, text, text) to authenticated;

-- Agents see how many code tries are left (0 = locked), so the agent page can show "Code locked".
create or replace function public.get_parcel_check(p_request uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $$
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
    'points', v_pts);
end $$;

-- The agent desk flags parcels whose code is locked. The return type changes, so drop first.
drop function if exists public.agent_jobs();
create function public.agent_jobs()
returns table(request_id uuid, check_status text, request_status text, item_type text, item_description text, weight_kg numeric,
              sender_name text, traveler_name text, traveler_phone text, departure_date date, dropoff_slot text, seal_number text,
              created_at timestamptz, code_locked boolean)
language plpgsql
stable security definer
set search_path to 'public'
as $$
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  return query
  select c.request_id, c.status, r.status, r.item_type, r.item_description, r.weight_kg,
         split_part(coalesce(nullif(p.full_name, ''), 'Sender'), ' ', 1), split_part(coalesce(tp.name, 'Traveler'), ' ', 1), tp.phone,
         t.departure_date, c.dropoff_slot, c.seal_number, c.created_at,
         coalesce(h.code_attempts, 0) >= 5
  from public.parcel_checks c
  join public.delivery_requests r on r.id = c.request_id
  left join public.profiles p on p.id = r.sender_id
  left join public.traveller_profiles tp on tp.id = r.matched_traveller_id
  left join public.trips t on t.id = r.trip_id
  left join public.request_handover h on h.request_id = c.request_id
  where c.status in ('awaiting_dropoff', 'checked', 'with_traveler', 'at_arrivals', 'seal_problem')
  order by coalesce(t.departure_date, current_date + 365), c.created_at;
end $$;
revoke all on function public.agent_jobs() from public, anon;
grant execute on function public.agent_jobs() to authenticated;
