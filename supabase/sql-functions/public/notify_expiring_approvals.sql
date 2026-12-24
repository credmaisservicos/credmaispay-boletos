CREATE OR REPLACE FUNCTION public.notify_expiring_approvals() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_count integer := 0; v_row record;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  for v_row in
    select a.id, a.store_id, a.protocol, d.valid_until
    from public.applications a
    cross join lateral (select x.valid_until from public.application_decisions x where x.application_id = a.id and x.action = 'approved' order by x.created_at desc limit 1) d
    where a.status = 'approved' and d.valid_until between v_today and v_today + 1
      and not exists (select 1 from public.approval_reminders r where r.application_id = a.id)
  loop
    insert into public.approval_reminders (application_id) values (v_row.id);
    perform private.notify_store(v_row.store_id, 'approval.expiring', '/loja/solicitacoes/' || v_row.id, v_row.id,
      jsonb_build_object('protocol', v_row.protocol, 'valid_until', v_row.valid_until));
    v_count := v_count + 1;
  end loop;
  return v_count;
end; $$;
