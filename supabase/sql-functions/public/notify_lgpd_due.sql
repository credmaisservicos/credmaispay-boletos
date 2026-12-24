CREATE OR REPLACE FUNCTION public.notify_lgpd_due() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  with due as (
    update public.lgpd_requests r set alerted_on = v_today
    where r.status = 'open' and r.due_on <= v_today + 3 and (r.alerted_on is null or r.alerted_on < v_today)
    returning r.kind, r.due_on
  )
  insert into public.user_notifications (user_id, store_id, event_type, href, details)
  select m.user_id, null, 'lgpd.due', '/operador/lgpd', jsonb_build_object('kind', d.kind, 'due_on', d.due_on, 'overdue', d.due_on < v_today)
  from due d cross join public.user_memberships m where m.role = 'operator' and m.active and m.operator_role = 'admin';
  get diagnostics v_count = row_count;
  return v_count;
end $$;
