CREATE OR REPLACE FUNCTION public.enqueue_overdue_store_webhooks(p_limit integer DEFAULT 200) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_item record;
  v_count integer:=0;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_limit is null or p_limit not between 1 and 1000 then raise exception 'invalid limit' using errcode='22023'; end if;
  for v_item in
    select i.id,i.store_id,i.sale_id from public.installments i
    where i.due_on<v_today and private.collection_effective_due_on(i.due_on) between v_today-30 and v_today-1 and i.status not in ('paid','cancelled')
      and exists (select 1 from private.store_webhook_endpoints e where e.store_id=i.store_id and e.disabled_at is null)
      and not exists (select 1 from private.store_webhook_overdue_sent s where s.installment_id=i.id)
    order by i.due_on,i.id limit p_limit
    for update of i skip locked
  loop
    insert into private.store_webhook_overdue_sent(installment_id) values(v_item.id) on conflict do nothing;
    if found then
      perform private.enqueue_store_webhook(v_item.store_id,'parcela.vencida',
        jsonb_build_object('sale_id',v_item.sale_id,'installment_id',v_item.id));
      v_count:=v_count+1;
    end if;
  end loop;
  return v_count;
end;
$$;
