-- Keep the terms publication events installed by migration 391.
do $$
declare v_condition text;
begin
  select pg_get_expr(conbin,conrelid) into strict v_condition from pg_constraint
  where conrelid='public.user_notifications'::regclass and conname='user_notifications_event_type_check';
  alter table public.user_notifications drop constraint user_notifications_event_type_check;
  execute format('alter table public.user_notifications add constraint user_notifications_event_type_check check ((%s) or event_type in (%L,%L))',
    v_condition,'fee.tariff_scheduled','fee.tariff_blocked');
end;
$$;
