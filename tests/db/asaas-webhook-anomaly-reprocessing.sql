-- requires: asaas-charge-recovery.sql
insert into public.asaas_webhook_log(event_id,event_type,remote_id,processed_at,outcome)
values ('sandbox:evt_retry_qa','PAYMENT_RECEIVED','pay_retry_qa',now(),'operator_review_status_pending');
insert into public.asaas_webhook_anomalies(event_id,recorded_event_type,recorded_remote_id,received_event_type,received_remote_id,reason)
values ('sandbox:evt_retry_qa','PAYMENT_RECEIVED','pay_retry_qa','PAYMENT_RECEIVED','pay_other_qa','event_id_payload_mismatch');
select set_config('qa.webhook.anomaly',(select id::text from public.asaas_webhook_anomalies where event_id='sandbox:evt_retry_qa'),true);

insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
values(gen_random_uuid(),current_setting('qa.asaas.finance')::uuid,'verified','totp',now(),now());
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.asaas.finance'),
  'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
set local role authenticated;
do $$
declare v_id uuid:=current_setting('qa.webhook.anomaly')::uuid; v_claim jsonb;
begin
  if not exists(select 1 from public.asaas_webhook_anomalies where id=v_id and resolved_at is null) then
    raise exception 'finance cannot see the open provider anomaly';
  end if;
  if public.claim_asaas_webhook_retry(v_id,'production') is not null then raise exception 'cross-environment retry accepted'; end if;
  v_claim:=public.claim_asaas_webhook_retry(v_id,'sandbox');
  if v_claim->>'remote_id' is distinct from 'pay_retry_qa' or v_claim->>'retry_id' is null then
    raise exception 'retry must use the recorded remote ID';
  end if;
  if public.claim_asaas_webhook_retry(v_id,'sandbox') is not null then raise exception 'concurrent retry accepted'; end if;
  if has_function_privilege('authenticated','public.finish_asaas_webhook_retry(uuid,uuid,text,boolean)','EXECUTE') then
    raise exception 'clients may not attest the result from Asaas';
  end if;
  perform set_config('qa.webhook.retry',v_claim->>'retry_id',true);
end;
$$;
reset role;

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare v_id uuid:=current_setting('qa.webhook.anomaly')::uuid; v_retry uuid:=current_setting('qa.webhook.retry')::uuid;
begin
  if public.finish_asaas_webhook_retry(v_id,gen_random_uuid(),'installment_paid',true) then
    raise exception 'stale retry changed the anomaly';
  end if;
  if not public.finish_asaas_webhook_retry(v_id,v_retry,'installment_paid',true) then
    raise exception 'confirmed result did not resolve the anomaly';
  end if;
end;
$$;
reset role;
do $$
begin
  if not exists(select 1 from public.asaas_webhook_anomalies where id=current_setting('qa.webhook.anomaly')::uuid and resolved_at is not null)
    or not exists(select 1 from public.audit_events where event_type='asaas.webhook_reprocessed'
      and actor_id=current_setting('qa.asaas.finance')::uuid and details->>'event_id'='sandbox:evt_retry_qa') then
    raise exception 'reprocessed event did not leave a result and an audit entry';
  end if;
end;
$$;
