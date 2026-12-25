-- Price table can work in steps: every weight up to a row's kg pays that row's price (1-3 kg one price, 4-6 kg the next...).
create or replace function public.price_point(p_weight numeric)
returns table (pay numeric, handling numeric, total numeric)
language plpgsql stable security definer set search_path = public as $$
declare t jsonb; a jsonb; b jsonb; w numeric := coalesce(p_weight, 0); f numeric; i int; steps boolean;
begin
  select pricing->'table', coalesce(pricing->>'mode', 'smooth') = 'steps' into t, steps from public.platform_settings where id;
  if w <= 0 or t is null or jsonb_typeof(t) <> 'array' or jsonb_array_length(t) = 0 then return; end if;
  select jsonb_agg(e order by (e->>'kg')::numeric) into t from jsonb_array_elements(t) e;
  if steps then
    for i in 0 .. jsonb_array_length(t) - 1 loop
      a := t->i;
      if w <= (a->>'kg')::numeric then
        pay := (a->>'traveler')::numeric; handling := (a->>'handling')::numeric; total := (a->>'total')::numeric;
        return next; return;
      end if;
    end loop;
    pay := (a->>'traveler')::numeric; handling := (a->>'handling')::numeric; total := (a->>'total')::numeric;
    return next; return;
  end if;
  a := t->0;
  if w <= (a->>'kg')::numeric then
    pay := (a->>'traveler')::numeric; handling := (a->>'handling')::numeric; total := (a->>'total')::numeric;
    return next; return;
  end if;
  for i in 1 .. jsonb_array_length(t) - 1 loop
    b := t->i;
    if w <= (b->>'kg')::numeric then
      f := coalesce((w - (a->>'kg')::numeric) / nullif((b->>'kg')::numeric - (a->>'kg')::numeric, 0), 1);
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

update public.platform_settings
set pricing = pricing || jsonb_build_object('mode', 'steps', 'table', '[
  {"kg": 3,  "traveler": 16, "handling": 4, "total": 28},
  {"kg": 6,  "traveler": 28, "handling": 5, "total": 46},
  {"kg": 9,  "traveler": 40, "handling": 6, "total": 64},
  {"kg": 12, "traveler": 52, "handling": 6, "total": 80},
  {"kg": 15, "traveler": 63, "handling": 7, "total": 96},
  {"kg": 18, "traveler": 74, "handling": 7, "total": 112},
  {"kg": 21, "traveler": 85, "handling": 8, "total": 128},
  {"kg": 23, "traveler": 94, "handling": 8, "total": 140}
]'::jsonb)
where id;
