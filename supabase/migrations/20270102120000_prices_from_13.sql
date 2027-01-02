-- New prices: the traveler gets $5 for 1 kg and $2 more for each kg, up to 23 kg; $3 on top when there is no EBAN agent.
-- EBAN's fee stays $5. With an agent: $17 for the agent and airport transport.
update public.platform_settings
set pricing = pricing || jsonb_build_object(
  'mode', 'smooth',
  'table', (select jsonb_agg(jsonb_build_object('kg', k, 'traveler', 3 + 2 * k, 'handling', 17, 'total', 3 + 2 * k + 17 + 5) order by k) from generate_series(1, 23) k),
  'direct', (pricing->'direct') || jsonb_build_object('bonus', 3));

-- What a traveler gets for a wasted trip (no agent): $3 for parcels up to 5 kg, $5 above. The sender also loses EBAN's fee.
create or replace function public.wasted_trip_pay(p_weight numeric)
returns numeric language sql immutable set search_path to 'public' as $$ select case when coalesce(p_weight, 0) <= 5 then 3 else 5 end::numeric $$;
revoke all on function public.wasted_trip_pay(numeric) from public, anon, authenticated;

do $do$
declare f regprocedure; v_def text; v_old text := '  select * into v_pay from public.payments where request_id = v_req.id for update;';
begin
  foreach f in array array['public.cancel_request(uuid)'::regprocedure, 'public.traveler_withdraw(uuid,text,text)'::regprocedure] loop
    v_def := pg_get_functiondef(f);
    if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) or position('v_trip numeric := 5' in v_def) = 0 then raise exception '% has changed: check it by hand', f; end if;
    execute replace(v_def, v_old, v_old || E'\n  v_trip := public.wasted_trip_pay(v_req.weight_kg);');
  end loop;
end $do$;
