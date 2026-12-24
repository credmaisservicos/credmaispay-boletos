CREATE OR REPLACE FUNCTION public.expire_application_approvals(p_limit integer DEFAULT 250) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_row record;
  v_valid_until date;
  v_count integer := 0;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  for v_row in
    select a.id,a.store_id,a.protocol
    from public.applications a
    cross join lateral (
      select d.valid_until from public.application_decisions d where d.application_id=a.id and d.action='approved'
      order by d.created_at desc,d.id desc limit 1
    ) approval
    where a.status='approved' and approval.valid_until<v_today
      and not exists(select 1 from public.sales s where s.application_id=a.id)
    order by approval.valid_until,a.id
    limit least(500,greatest(1,coalesce(p_limit,250))) for update of a skip locked
  loop
    select d.valid_until into v_valid_until from public.application_decisions d
    where d.application_id=v_row.id and d.action='approved' order by d.created_at desc,d.id desc limit 1;
    if v_valid_until is null or v_valid_until>=v_today then continue; end if;
    update public.applications set status='expired',updated_at=now(),customer_waiting=false where id=v_row.id;
    perform private.notify_store(v_row.store_id,'approval.expired','/loja/solicitacoes/'||v_row.id,v_row.id,
      jsonb_build_object('protocol',v_row.protocol,'valid_until',v_valid_until));
    insert into public.audit_events(store_id,application_id,event_type,details)
    values(v_row.store_id,v_row.id,'application.expired',jsonb_build_object('valid_until',v_valid_until));
    v_count:=v_count+1;
  end loop;
  return v_count;
end;
$$;
