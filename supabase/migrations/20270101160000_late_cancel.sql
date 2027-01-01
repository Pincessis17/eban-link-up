-- No agent: a sender who cancels on the day of the agreed drop-off, or later, gets everything back except $5 for the traveler's
-- wasted trip and EBAN's fee (the same as when the traveler has to refuse the parcel). Cancelling before that day is unchanged.
-- If the traveler didn't come, the sender reports an issue instead, and EBAN decides.
create or replace function public.cancel_request(p_request_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_req public.delivery_requests%rowtype; v_pay public.payments%rowtype; v_check text; v_back numeric; v_late boolean := false; v_trip numeric := 5;
begin
  select * into v_req from public.delivery_requests where id = p_request_id for update;
  if not found or v_req.sender_id <> auth.uid() then raise exception 'Request not found'; end if;
  select * into v_pay from public.payments where request_id = v_req.id for update;
  select status into v_check from public.parcel_checks where request_id = v_req.id;

  if v_pay.id is null then
    if v_req.status not in ('submitted', 'matched', 'accepted_by_traveller') then
      raise exception 'This request can no longer be cancelled. Report an issue instead.';
    end if;
  else
    if v_pay.status not in ('pending', 'paid', 'held') or v_req.status not in ('accepted_by_traveller', 'paid')
       or coalesce(v_check, 'awaiting_dropoff') <> 'awaiting_dropoff' then
      if v_req.handover_mode = 'direct' then raise exception 'The parcel is already on its way, so this can''t be cancelled here. Report an issue instead.'; end if;
      raise exception 'EBAN already has your parcel, so it can''t be cancelled here. Message your EBAN agent.';
    end if;
    v_late := v_req.handover_mode = 'direct' and v_req.status = 'paid'
      and exists (select 1 from public.request_meetings m
                  where m.request_id = v_req.id and m.leg = 'dropoff' and m.status = 'agreed'
                    and (now() at time zone public.meeting_tz('dropoff'))::date >= (m.meet_at at time zone public.meeting_tz('dropoff'))::date);
    if v_late then
      v_back := greatest(v_pay.amount - v_trip - coalesce(v_pay.service_fee, 0), 0);
      update public.payments set refund_amount = v_back, refund_reason = 'Sender cancelled on the drop-off day or later' where id = v_pay.id;
      insert into public.payouts (traveller_id, request_id, amount, status)
      values (v_req.matched_traveller_id, v_req.id, v_trip, 'pending') on conflict (request_id) do nothing;
      perform public.notify_admins('refund_needed', 'Refund needed',
        'The sender cancelled a paid ' || public.request_label(v_req) || ' on the drop-off day or later. Refund the sender $' || to_char(v_back, 'FM999990.00')
        || ' and pay the traveler $' || to_char(v_trip, 'FM999990.00') || '.', '/admin/payments', v_req.id);
      perform public.notify(v_req.sender_id, 'refunded', 'Booking cancelled',
        'EBAN will send back $' || to_char(v_back, 'FM999990.00') || ' of the $' || to_char(v_pay.amount, 'FM999990.00')
        || ' you paid. The rest pays the traveler for the wasted trip and covers EBAN''s fee.', '/sender/requests/' || v_req.id, v_req.id);
    else
      v_back := public.cancel_refund_amount(v_req.agreed_price, v_pay.amount);
      update public.payments set refund_amount = v_back, refund_reason = 'Sender cancelled after paying: traveler''s part + $5' where id = v_pay.id;
      perform public.notify_admins('refund_needed', 'Refund needed',
        'The sender cancelled a paid ' || public.request_label(v_req) || '. Refund $' || to_char(v_back, 'FM999990.00') || ' (paid $'
        || to_char(v_pay.amount, 'FM999990.00') || ', traveler''s part + $5).', '/admin/payments', v_req.id);
      perform public.notify(v_req.sender_id, 'refunded', 'Booking cancelled',
        'EBAN will send back $' || to_char(v_back, 'FM999990.00') || ': the traveler''s part plus $5.', '/sender/requests/' || v_req.id, v_req.id);
    end if;
    if v_check is not null then
      update public.parcel_checks set status = 'refused', refused_reason = 'Cancelled by the sender' where request_id = v_req.id;
    end if;
  end if;

  if v_req.trip_id is not null and v_req.status in ('matched', 'accepted_by_traveller', 'paid') then
    update public.trips set available_kg = least(capacity_kg, available_kg + v_req.weight_kg) where id = v_req.trip_id;
  end if;
  update public.matches set status = 'rejected' where request_id = v_req.id and status in ('pending', 'accepted');
  update public.delivery_requests set status = 'cancelled' where id = v_req.id;
  if v_req.matched_traveller_id is not null and v_req.status in ('accepted_by_traveller', 'paid') then
    perform public.notify(public.traveller_user(v_req.matched_traveller_id), 'request_cancelled', 'A booking was cancelled',
      'The sender cancelled the ' || public.request_label(v_req) || '. Your space is free again.'
      || case when v_late then ' EBAN will send you $' || to_char(v_trip, 'FM999990.00') || ' for your trip.' else '' end,
      public.traveller_request_link(v_req.id, v_req.matched_traveller_id), v_req.id);
  end if;
end $$;
