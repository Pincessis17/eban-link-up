-- 23. Exchange rate for showing prices in Mauritian rupees. EBAN still charges and stores US dollars.
-- jsonb so other currencies (e.g. GHS) can be added later: {"MUR": 47.4, "GHS": 11.2, "updated": "2026-12-21"}.
-- The admin Prices page edits it (admins already update platform_settings directly).
-- Safe to run more than once.

alter table public.platform_settings
  add column if not exists fx jsonb not null default '{"MUR": 47.4, "updated": "2026-12-21"}'::jsonb;

update public.platform_settings
   set fx = '{"MUR": 47.4, "updated": "2026-12-21"}'::jsonb
 where fx is null or not (fx ? 'MUR');

alter table public.platform_settings drop constraint if exists platform_settings_fx_check;
alter table public.platform_settings
  add constraint platform_settings_fx_check
  check (jsonb_typeof(fx) = 'object' and (fx->>'MUR') ~ '^[0-9]+(\.[0-9]+)?$' and (fx->>'MUR')::numeric > 0);

-- platform_settings uses column-level grants. Without these, select("*") breaks for everyone once fx exists.
grant select (fx) on public.platform_settings to authenticated;
-- The admin Prices page saves these in one update. Only fee_percent, fee_minimum and updated_at were
-- updatable before, so saving bands, route or the switch failed with "permission denied".
-- The platform_settings_update policy still limits every update to admins (is_admin()).
grant update (fx, pricing, route, allow_price_changes) on public.platform_settings to authenticated;
