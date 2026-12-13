-- 14: Notification and error wording uses "EBAN" and "traveler".
-- Only words people read change (sentences in notifications, reminders and error messages).
-- Code names such as traveller_id, traveller_profiles, accepted_by_traveller and the
-- 'Traveller' role value are deliberately left alone: renaming those would break the app.
do $$
declare
  f record;
  d text;
  nd text;
  n int := 0;
begin
  for f in
    select p.oid, p.proname
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.prokind = 'f'
  loop
    d := pg_get_functiondef(f.oid);
    nd := regexp_replace(d,  '\mEban\M', 'EBAN', 'g');
    nd := regexp_replace(nd, '\m([Tt]he|[Yy]our|[Aa]|[Aa]ny|[Ee]ach) traveller\M', '\1 traveler', 'g');
    nd := regexp_replace(nd, '\mTraveller (accepted|found|unavailable|declined)', 'Traveler \1', 'g');
    if nd <> d then
      execute nd;
      n := n + 1;
    end if;
  end loop;
  raise notice 'reworded % functions', n;
end $$;
