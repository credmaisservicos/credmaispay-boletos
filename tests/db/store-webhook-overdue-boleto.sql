-- requires: store-delivery-isolation.sql

-- boleto.emitido fires when the boleto link arrives; parcela.vencida is queued once and only for units with a destination.
reset role;
do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_other uuid:=current_setting('qa.delivery.store_b')::uuid;
  v_sale uuid:=current_setting('qa.delivery.sale_a')::uuid;
  v_other_sale uuid:=current_setting('qa.delivery.sale_b')::uuid;
  v_installment uuid;
  v_queued integer;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  insert into private.store_webhook_endpoints(id,store_id,endpoint_url,secret_box)
    values(gen_random_uuid(),v_store,'https://erp-qa.example.invalid/hooks','v1.'||repeat('A',16)||'.'||repeat('B',86)||'.'||repeat('C',22));
  insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status)
    values(v_store,v_sale,1,v_today-7,10000,'sent')
    on conflict (sale_id,installment_number) do update set due_on=v_today-7,status='sent',boleto_url=null
    returning id into v_installment;
  insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status)
    values(v_other,v_other_sale,1,v_today-7,10000,'sent')
    on conflict (sale_id,installment_number) do update set due_on=v_today-7,status='sent';

  update public.installments set boleto_url='https://example.invalid/boleto' where id=v_installment;
  if not exists (select 1 from private.store_webhook_deliveries where store_id=v_store and event_type='boleto.emitido'
      and event->'data'->>'installment_id'=v_installment::text) then
    raise exception 'boleto.emitido was not queued';
  end if;

  insert into public.holidays(day,name) values(v_today-1,'QA vencimento prorrogado') on conflict(day) do nothing;
  update public.installments set due_on=v_today-1 where id=v_installment;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if public.enqueue_overdue_store_webhooks(100)<>0 then
    raise exception 'parcela.vencida emitted before effective due date';
  end if;
  reset role;
  update public.installments set due_on=v_today-7 where id=v_installment;
  set local role service_role;
  v_queued:=public.enqueue_overdue_store_webhooks(100);
  if v_queued<>1 or public.enqueue_overdue_store_webhooks(100)<>0 then
    raise exception 'overdue webhook queued % times or repeated', v_queued;
  end if;
  reset role;
  if (select count(*) from private.store_webhook_deliveries where event_type='parcela.vencida')<>1
    or exists (select 1 from private.store_webhook_deliveries where store_id=v_other) then
    raise exception 'overdue webhook went to the wrong unit';
  end if;
end $$;
