-- Where senders send their money, edited by admins on the Team page (was hard-coded in the app).
-- Each item: {"label": "MCB Juice", "on": true, "details": ["Juice number: ...", "Name: ..."]}
alter table public.platform_settings add column if not exists payment_methods jsonb not null default '[]'::jsonb;

update public.platform_settings
set payment_methods = '[
  {"label": "MCB Juice (Mauritius)", "on": false, "details": []},
  {"label": "MTN MoMo (Ghana)", "on": false, "details": []},
  {"label": "Bank transfer (MCB, Mauritius)", "on": true, "details": ["Account name: Princess Nhyira Addai", "Account number: 000455659117"]}
]'::jsonb
where id and payment_methods = '[]'::jsonb;
