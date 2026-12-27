-- Visitors who are not signed in (the landing page calculator and converter) can read the prices,
-- fees, route and exchange rates. Payment details, EBAN places and support hours stay signed-in only.
grant select (id, fee_percent, fee_minimum, pricing, route, allow_price_changes, fx, updated_at) on public.platform_settings to anon;
drop policy if exists platform_settings_public_select on public.platform_settings;
create policy platform_settings_public_select on public.platform_settings for select to anon using (true);
