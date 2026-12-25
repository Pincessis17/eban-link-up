-- Editable price table: one row per weight (traveler gets, handling, sender pays). Weights in between are
-- worked out smoothly between the two nearest rows. EBAN's fee is what's left: sender pays - traveler - handling.

-- 1. Seed the table from today's prices (old functions still in place here).
update public.platform_settings s
set pricing = s.pricing || jsonb_build_object('table', (
  select jsonb_agg(jsonb_build_object('kg', k, 'traveler', q.traveler_pay, 'handling', q.handling, 'total', q.total) order by k)
  from unnest(array[1, 2, 3, 5, 8, 10, 15, 23]::numeric[]) k
  cross join lateral public.quote_parcel(k, true) q
  where k <= coalesce((s.pricing->>'max_kg')::numeric, 23)))
where s.id and not (s.pricing ? 'table');

-- 2. The price at any weight, from the table. No rows when there is no table.
create or replace function public.price_point(p_weight numeric)
returns table (pay numeric, handling numeric, total numeric)
language plpgsql stable security definer set search_path = public as $$
declare t jsonb; a jsonb; b jsonb; w numeric := coalesce(p_weight, 0); f numeric; i int;
begin
  select pricing->'table' into t from public.platform_settings where id;
  if w <= 0 or t is null or jsonb_typeof(t) <> 'array' or jsonb_array_length(t) = 0 then return; end if;
  select jsonb_agg(e order by (e->>'kg')::numeric) into t from jsonb_array_elements(t) e;
  a := t->0;
  if w <= (a->>'kg')::numeric then
    pay := (a->>'traveler')::numeric; handling := (a->>'handling')::numeric; total := (a->>'total')::numeric;
    return next; return;
  end if;
  for i in 1 .. jsonb_array_length(t) - 1 loop
    b := t->i;
    if w <= (b->>'kg')::numeric then
      f := (w - (a->>'kg')::numeric) / nullif((b->>'kg')::numeric - (a->>'kg')::numeric, 0);
      f := coalesce(f, 1);
      pay := (a->>'traveler')::numeric + f * ((b->>'traveler')::numeric - (a->>'traveler')::numeric);
      handling := (a->>'handling')::numeric + f * ((b->>'handling')::numeric - (a->>'handling')::numeric);
      total := (a->>'total')::numeric + f * ((b->>'total')::numeric - (a->>'total')::numeric);
      return next; return;
    end if;
    a := b;
  end loop;
  pay := (a->>'traveler')::numeric; handling := (a->>'handling')::numeric; total := (a->>'total')::numeric;
  return next;
end $$;

create or replace function public.traveler_pay_for(p_weight numeric)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  b jsonb; v numeric; prev numeric := 1; band jsonb; w numeric := coalesce(p_weight, 0); pp record;
begin
  if w <= 0 then return 0; end if;
  select * into pp from public.price_point(w);
  if found then return round(pp.pay, 2); end if;
  select pricing into b from public.platform_settings where id;
  v := coalesce((b->'traveler'->>'first_kg')::numeric, 0);
  for band in select * from jsonb_array_elements(coalesce(b->'traveler'->'bands', '[]'::jsonb)) loop
    exit when w <= prev;
    v := v + (least(w, (band->>'upto')::numeric) - prev) * (band->>'per_kg')::numeric;
    prev := (band->>'upto')::numeric;
  end loop;
  return round(v, 2);
end $$;

create or replace function public.handling_fee_for(p_weight numeric)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare b jsonb; band jsonb; last numeric := 0; pp record;
begin
  if coalesce(p_weight, 0) <= 0 then return 0; end if;
  select * into pp from public.price_point(p_weight);
  if found then return round(pp.handling, 2); end if;
  select pricing into b from public.platform_settings where id;
  for band in select * from jsonb_array_elements(coalesce(b->'handling', '[]'::jsonb)) loop
    last := (band->>'fee')::numeric;
    if p_weight <= (band->>'upto')::numeric then return last; end if;
  end loop;
  return last;
end $$;

-- EBAN's fee for a weight: sender pays (rounded to whole dollars) minus traveler and handling.
create or replace function public.eban_fee_for_weight(p_weight numeric, p_eban_checked boolean default true)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare pp record; v_pay numeric; v_h numeric; v_total numeric;
begin
  if coalesce(p_weight, 0) <= 0 then return 0; end if;
  select * into pp from public.price_point(p_weight);
  if not found then
    return public.eban_fee_for(public.traveler_pay_for(p_weight), case when p_eban_checked then public.handling_fee_for(p_weight) else 0 end);
  end if;
  v_pay := round(pp.pay, 2);
  v_h := case when p_eban_checked then round(pp.handling, 2) else 0 end;
  v_total := case when p_eban_checked then round(pp.total) else round(pp.total - pp.handling) end;
  return greatest(round(v_total - v_pay - v_h, 2), 0);
end $$;

create or replace function public.quote_parcel(p_weight numeric, p_eban_checked boolean default true)
returns table (traveler_pay numeric, eban_fee numeric, handling numeric, total numeric)
language sql stable security definer set search_path = public as $$
  with t as (
    select public.traveler_pay_for(p_weight) as pay,
           case when p_eban_checked then public.handling_fee_for(p_weight) else 0 end as h,
           public.eban_fee_for_weight(p_weight, p_eban_checked) as f
  )
  select t.pay, t.f, t.h, t.pay + t.f + t.h from t;
$$;

-- 3. Each parcel keeps the fee worked out for its weight, so the payment matches what the sender saw.
alter table public.delivery_requests add column if not exists eban_fee numeric;

create or replace function public.price_parcel()
returns trigger language plpgsql security definer set search_path = public as $$
declare s public.platform_settings%rowtype; v_max numeric;
begin
  select * into s from public.platform_settings where id;
  v_max := coalesce((s.pricing->>'max_kg')::numeric, 1000);
  if (tg_op = 'INSERT' or new.weight_kg is distinct from old.weight_kg) and coalesce(new.weight_kg, 0) > v_max then
    raise exception 'EBAN takes parcels up to % kg', v_max;
  end if;
  if new.status in ('paid', 'dropped_off', 'handed_to_traveller', 'in_transit', 'delivered', 'completed', 'disputed', 'cancelled') then
    return new;
  end if;
  if tg_op = 'UPDATE' and exists (select 1 from public.payments where request_id = new.id) then
    return new;
  end if;
  if not s.allow_price_changes or new.agreed_price is null then
    new.agreed_price := public.traveler_pay_for(new.weight_kg);
    new.eban_fee := public.eban_fee_for_weight(new.weight_kg, new.handover_mode = 'eban_checked');
  else
    new.eban_fee := null;
  end if;
  new.handling_fee := case when new.handover_mode = 'eban_checked' then public.handling_fee_for(new.weight_kg) else 0 end;
  return new;
end $$;

create or replace function public.report_payment_sent(p_request_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_req public.delivery_requests%rowtype; v_amount numeric; v_fee numeric; v_handling numeric;
begin
  select * into v_req from public.delivery_requests where id = p_request_id for update;
  if not found or v_req.sender_id <> auth.uid() then raise exception 'Request not found'; end if;
  if v_req.status <> 'accepted_by_traveller' or v_req.matched_traveller_id is null then
    raise exception 'The traveler must accept before you can pay';
  end if;
  if exists (select 1 from public.price_changes where request_id = v_req.id and status = 'pending') then
    raise exception 'Your traveler suggested a new price. Accept or decline it first';
  end if;
  if not public.has_evidence(v_req.id, 'payment_proof') then
    raise exception 'Please attach a screenshot or receipt of your payment first';
  end if;
  v_amount := coalesce(v_req.agreed_price, v_req.offered_price);
  if v_amount is null or v_amount <= 0 then raise exception 'No price has been agreed yet'; end if;
  if exists (select 1 from public.payments where request_id = v_req.id) then
    raise exception 'A payment has already been reported for this request';
  end if;
  v_handling := case when v_req.handover_mode = 'eban_checked' then coalesce(v_req.handling_fee, 0) else 0 end;
  v_fee := coalesce(v_req.eban_fee, public.eban_fee_for(v_amount, v_handling));
  insert into public.payments (request_id, sender_id, amount, service_fee, handling_fee, status)
  values (v_req.id, v_req.sender_id, v_amount + v_fee + v_handling, v_fee, v_handling, 'pending');
end $$;

grant execute on function public.eban_fee_for_weight(numeric, boolean) to anon, authenticated;
