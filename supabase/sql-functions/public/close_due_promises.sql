CREATE OR REPLACE FUNCTION public.close_due_promises() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_row record;
  v_unpaid boolean;
  v_count integer := 0;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  for v_row in
    select cc.id, cc.sale_id, cc.store_id, cc.promised_on, s.application_id
    from public.collection_contacts cc join public.sales s on s.id = cc.sale_id
    where cc.outcome = 'promised' and cc.promise_status = 'open' and cc.promised_on < v_today
    order by cc.created_at
    limit 500
    for update of cc skip locked
  loop
    v_unpaid := exists (
      select 1 from public.installments i join public.sales s on s.id = i.sale_id
      where i.sale_id = v_row.sale_id and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on <= v_row.promised_on);
    update public.collection_contacts
    set promise_status = case when v_unpaid then 'broken' else 'kept' end, promise_closed_at = now(),
        promise_close_reason = case when v_unpaid then 'Não pago até o fim do dia combinado' else 'Pago até o dia combinado' end,
        broken_notified_at = case when v_unpaid then broken_notified_at else coalesce(broken_notified_at, now()) end
    where id = v_row.id;
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_row.store_id, v_row.application_id, null, case when v_unpaid then 'collection.promise_broken' else 'collection.promise_kept' end,
      jsonb_build_object('contact_id', v_row.id, 'promised_on', v_row.promised_on));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
