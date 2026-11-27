-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_other uuid:=current_setting('qa.delivery.store_b')::uuid;
  v_owner uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_app uuid:=current_setting('qa.delivery.app_a')::uuid;
  v_sale uuid:=current_setting('qa.delivery.sale_a')::uuid;
  v_installment uuid:=gen_random_uuid();
  v_request uuid:=gen_random_uuid();
  v_box text:='v1.'||repeat('A',16)||'.'||repeat('B',86)||'.'||repeat('C',22);
  v_now bigint:=floor(extract(epoch from now()));
  v_claims jsonb:=jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2',
    'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',v_now)));
  v_url text:='https://erp-qa.example.invalid/hooks/crediario';
  v_count integer;
  v_failed uuid;
  v_previous uuid;
  v_batch record;
begin
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_owner,'verified','totp',now(),now());
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  perform set_config('request.jwt.claims',(v_claims-'amr')::text,true);
  set local role authenticated;
  begin
    perform public.install_store_webhook(v_store,v_request,v_url,v_box,true);
    raise exception 'a stale session registered a webhook';
  exception when sqlstate '28000' then null; end;
  perform set_config('request.jwt.claims',v_claims::text,true);
  begin
    perform public.install_store_webhook(v_other,v_request,v_url,v_box,true);
    raise exception 'the active unit did not guard webhook registration';
  exception when insufficient_privilege then null; end;
  begin
    perform public.install_store_webhook(v_store,v_request,v_url,v_box,false);
    raise exception 'registration succeeded without confirming the destination';
  exception when invalid_parameter_value then null; end;
  if public.install_store_webhook(v_store,v_request,v_url,v_box,true) is distinct from true
    or public.install_store_webhook(v_store,v_request,v_url,v_box,true) is distinct from false then
    raise exception 'registration is not safe to retry';
  end if;
  if not exists(select 1 from public.list_store_webhooks(v_store) where enabled and endpoint_url=v_url)
    or exists(select 1 from public.list_store_webhooks(v_store) w where to_jsonb(w) ? 'secret_box') then
    raise exception 'destination is unavailable or exposed secret material';
  end if;
  reset role;

  update public.applications set status='approved' where id=v_app;
  update public.applications set status='approved' where id=v_app;
  update public.applications set status='rejected' where id=v_app;
  update public.applications set status='approved' where id=current_setting('qa.delivery.app_b')::uuid;
  update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='Pessoa QA',accepted_sha256=body_sha256 where sale_id=v_sale;
  insert into public.installments(id,store_id,sale_id,amount_cents,due_on,installment_number)
  values(v_installment,v_store,v_sale,10000,current_date,1);
  update public.installments set status='paid',paid_at=now(),paid_amount_cents=10000 where id=v_installment;
  update public.store_payouts set status='completed',completed_at=now() where sale_id=v_sale and store_id=v_store and source='advance';

  if (select count(*) from private.store_webhook_deliveries where store_id=v_store)<>5
    or exists(select 1 from private.store_webhook_deliveries where store_id=v_other) then
    raise exception 'transitions enqueued missing, duplicate, or cross-unit events';
  end if;
  if (select array_agg(event_type order by event_type) from private.store_webhook_deliveries where store_id=v_store)
    is distinct from array['antecipacao.enviada','contrato.aceito','parcela.paga','solicitacao.aprovada','solicitacao.recusada']
    or exists(select 1 from private.store_webhook_deliveries where store_id=v_store and event::text ~ 'Pessoa QA|19100000146|cpf|secret|email') then
    raise exception 'webhook event types or data minimization changed';
  end if;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  select * into strict v_batch from public.claim_store_webhooks(1);
  v_failed:=v_batch.delivery_id;
  v_previous:=v_batch.lease_id;
  if v_batch.secret_box is distinct from v_box or (v_batch.event->>'id')::uuid is distinct from v_failed then
    raise exception 'claim omitted the signed event identity';
  end if;
  if public.finish_store_webhook(v_failed,gen_random_uuid(),null,'timeout') is distinct from false
    or public.finish_store_webhook(v_failed,v_previous,null,'timeout') is distinct from true then
    raise exception 'webhook delivery ignored the lease fence';
  end if;
  select count(*) into v_count from public.claim_store_webhooks(10) c
    where public.finish_store_webhook(c.delivery_id,c.lease_id,204,null);
  if v_count<>4 then raise exception 'retry did not respect increasing delays'; end if;
  reset role;

  update private.store_webhook_deliveries set expires_at=now()-interval '1 minute',next_attempt_at=now()-interval '2 minutes' where id=v_failed;
  set local role service_role;
  if exists(select 1 from public.claim_store_webhooks(1)) then raise exception 'expired delivery was claimed'; end if;
  reset role;
  if (select status from private.store_webhook_deliveries where id=v_failed) is distinct from 'failed' then
    raise exception 'an expired event stayed in the active claim index';
  end if;
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  if public.retry_store_webhook(v_store,v_failed) is distinct from true then raise exception 'manual retry failed'; end if;
  if not exists(select 1 from public.list_store_webhook_deliveries(v_store) where delivery_id=v_failed and status='pending') then
    raise exception 'retry did not preserve the event ID in the delivery history';
  end if;
  if (select count(*) from public.list_store_webhook_deliveries(v_store) where status='delivered' and not can_retry and last_status=204)<>4 then
    raise exception 'successful acknowledgments remained eligible for delivery';
  end if;
  if public.disable_store_webhook(v_store,v_request) is distinct from true then raise exception 'disabling destination failed'; end if;
  reset role;
  if has_table_privilege('authenticated','private.store_webhook_endpoints','SELECT')
    or has_table_privilege('service_role','private.store_webhook_endpoints','SELECT')
    or has_function_privilege('authenticated','public.claim_store_webhooks(integer)','EXECUTE') then
    raise exception 'secret/worker access opened outside its gated surface';
  end if;
end;
$$;
