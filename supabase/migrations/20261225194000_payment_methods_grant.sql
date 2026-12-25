-- Admins save payment details from the Team page (row policy still allows admins only).
grant update (payment_methods) on public.platform_settings to authenticated;
