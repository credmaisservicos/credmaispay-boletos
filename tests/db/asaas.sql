-- Run after migration 128 inside an enclosing transaction; never commit these fixtures.
select set_config('qa.asaas.store_a',gen_random_uuid()::text,true);
select set_config('qa.asaas.store_b',gen_random_uuid()::text,true);
select set_config('qa.asaas.owner',gen_random_uuid()::text,true);
select set_config('qa.asaas.customer',gen_random_uuid()::text,true);
select set_config('qa.asaas.app',gen_random_uuid()::text,true);
select set_config('qa.asaas.sale',gen_random_uuid()::text,true);
select set_config('qa.asaas.installment',gen_random_uuid()::text,true);
insert into auth.users(id,email) values(current_setting('qa.asaas.owner')::uuid,current_setting('qa.asaas.owner')||'@example.invalid');
insert into public.stores(id,name,slug) values
 (current_setting('qa.asaas.store_a')::uuid,'ASAAS TRANSACTION QA','qa-asaas-'||current_setting('qa.asaas.store_a')),
 (current_setting('qa.asaas.store_b')::uuid,'ASAAS TRANSACTION QA B','qa-asaas-'||current_setting('qa.asaas.store_b'));
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
values(current_setting('qa.asaas.customer')::uuid,current_setting('qa.asaas.store_a')::uuid,'Asaas Target QA','52998224725','','',current_setting('qa.asaas.owner')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values(current_setting('qa.asaas.app')::uuid,gen_random_uuid(),current_setting('qa.asaas.store_a')::uuid,current_setting('qa.asaas.customer')::uuid,40791,0,1,40791,current_date+30,current_setting('qa.asaas.owner')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
values(current_setting('qa.asaas.sale')::uuid,current_setting('qa.asaas.store_a')::uuid,current_setting('qa.asaas.app')::uuid,40791,0,1,40791,40791,current_setting('qa.asaas.owner')::uuid);
insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents)
values(current_setting('qa.asaas.installment')::uuid,current_setting('qa.asaas.store_a')::uuid,current_setting('qa.asaas.sale')::uuid,1,current_date+30,40791);
set constraints all immediate;
update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='Asaas Target QA',accepted_sha256=body_sha256,
  accepted_pdf_sha256=repeat('a',64),accepted_pdf_path=sale_id::text||'/'||gen_random_uuid()::text||'.pdf',accepted_channel='customer_session'
where sale_id=current_setting('qa.asaas.sale')::uuid and status='pending';
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$declare a jsonb;b jsonb;c jsonb;d jsonb;e jsonb;denied boolean:=false;begin
 a:=public.claim_asaas_operation(current_setting('qa.asaas.store_a')::uuid,'sandbox','charge','qa-operation-key','installment:'||current_setting('qa.asaas.installment'),repeat('a',64),40791,'PIX','qa_external_ref');
 if (a->>'owner')::boolean is not true then raise exception 'first operation was not claimed';end if;
 b:=public.claim_asaas_operation(current_setting('qa.asaas.store_a')::uuid,'sandbox','charge','another-operation-key','installment:'||current_setting('qa.asaas.installment'),repeat('a',64),40791,'PIX','other_external_ref');
 if (b->>'owner')::boolean is not false or b->>'id'<>a->>'id' then raise exception 'concurrent operation was not reused';end if;
 begin
  perform public.claim_asaas_operation(current_setting('qa.asaas.store_b')::uuid,'sandbox','charge','qa-operation-key','installment:'||current_setting('qa.asaas.installment'),repeat('a',64),40791,'PIX','qa_external_ref');
 exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'foreign store claimed an existing operation';end if;
 denied:=false;
 begin
  perform public.claim_asaas_operation(current_setting('qa.asaas.store_a')::uuid,'sandbox','charge','qa-operation-key','installment:'||current_setting('qa.asaas.installment'),repeat('b',64),50000,'PIX','qa_external_ref');
 exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'changed request bypassed active operation';end if;
 update public.asaas_operations set state='closed' where id=(a->>'id')::uuid;
 c:=public.claim_asaas_operation(current_setting('qa.asaas.store_a')::uuid,'sandbox','charge','qa-operation-key','installment:'||current_setting('qa.asaas.installment'),repeat('b',64),50000,'BOLETO','qa_external_ref');
 if (c->>'owner')::boolean is not true or c->>'id'=a->>'id' or c->>'external_reference'=a->>'external_reference' then raise exception 'cancelled operation did not allow a unique replacement';end if;
 update public.asaas_operations set state='rejected' where id=(c->>'id')::uuid;
 d:=public.claim_asaas_operation(current_setting('qa.asaas.store_a')::uuid,'sandbox','charge','qa-operation-key','installment:'||current_setting('qa.asaas.installment'),repeat('b',64),50000,'BOLETO','qa_external_ref');
 if d->>'id'<>c->>'id' or d->>'creator'=c->>'creator' then raise exception 'definitive rejection retry was not reserved';end if;
 insert into public.asaas_receipts(environment,payment_id,operation_id,gross_cents,net_cents,fee_cents,received_at)
 values('sandbox','pay_qa',(d->>'id')::uuid,40791,40300,491,now());
 denied:=false;
 begin
  insert into public.asaas_receipts(environment,payment_id,operation_id,gross_cents,net_cents,fee_cents,received_at) values('sandbox','pay_qa_wrong',(d->>'id')::uuid,40791,40300,1,now());
 exception when check_violation then denied:=true;end;
 if not denied then raise exception 'provider fee inconsistency accepted';end if;
 update public.asaas_operations set state='rejected' where id=(d->>'id')::uuid;
 e:=public.claim_asaas_operation(current_setting('qa.asaas.store_a')::uuid,'sandbox','charge','qa-operation-key','installment:'||current_setting('qa.asaas.installment'),repeat('c',64),51000,'BOLETO','qa_external_ref');
 if (e->>'owner')::boolean is not true or e->>'id'=d->>'id' or e->>'external_reference'=d->>'external_reference' then raise exception 'corrected request after definitive rejection did not get a new operation';end if;
end$$;
reset role;
select set_config('request.jwt.claims','{"role":"authenticated"}',true);
set local role authenticated;
do $$declare denied boolean:=false;begin
 begin perform public.claim_asaas_operation(gen_random_uuid(),'sandbox','charge','qa-denied','target',repeat('a',64),100,'PIX','qa_denied');
 exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'authenticated caller reached privileged claim';end if;
 denied:=false;
 begin perform 1 from public.asaas_operations;
 exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'authenticated caller read private financial operations';end if;
end$$;
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare
  first_event text := 'qa-card-lifecycle-confirmed-' || gen_random_uuid()::text;
  next_event text := 'qa-card-lifecycle-received-' || gen_random_uuid()::text;
  duplicate_first_event text := 'qa-duplicate-lifecycle-first-' || gen_random_uuid()::text;
  duplicate_next_event text := 'qa-duplicate-lifecycle-next-' || gen_random_uuid()::text;
  separate_event text := 'qa-card-new-payment-' || gen_random_uuid()::text;
  same_payment text := 'asaas:sandbox:pay_card_lifecycle';
  already_reviewed_payment text := 'asaas:sandbox:pay_duplicate_lifecycle';
  result text;
begin
  insert into public.provider_webhook_events(provider,event_id,charge_id,amount_cents,provider_paid_at,processed_at,outcome)
  values('asaas',first_event,same_payment,40791,now(),now(),'installment_paid');

  result := public.record_provider_payment('asaas',next_event,same_payment,40791,now());
  if result <> 'duplicate' then raise exception 'later event for an already settled Asaas payment was not acknowledged as the same payment: %', result; end if;
  if not exists(select 1 from public.provider_webhook_events where provider='asaas' and event_id=next_event and outcome='duplicate' and processed_at is not null) then
    raise exception 'same-payment lifecycle event was not recorded as processed';
  end if;

  insert into public.provider_webhook_events(provider,event_id,charge_id,amount_cents,provider_paid_at,processed_at,outcome)
  values('asaas',duplicate_first_event,already_reviewed_payment,40791,now(),now(),'already_paid');
  result := public.record_provider_payment('asaas',duplicate_next_event,already_reviewed_payment,40791,now());
  if result <> 'duplicate' then raise exception 'later event for an already reviewed duplicate payment reopened reconciliation: %', result; end if;

  result := public.record_provider_payment('asaas',separate_event,'asaas:sandbox:pay_card_new',40791,now());
  if result <> 'unknown_charge' then raise exception 'a separate provider payment was incorrectly deduplicated: %', result; end if;
end$$;
insert into public.asaas_webhook_anomalies(event_id,recorded_event_type,recorded_remote_id,received_event_type,received_remote_id,reason,details)
values('qa-stale-status-'||gen_random_uuid()::text,'PAYMENT_RECEIVED','pay_stale','PAYMENT_RECEIVED','pay_stale','payment_received_status_pending','{}'::jsonb);
insert into public.asaas_webhook_anomalies(event_id,recorded_event_type,recorded_remote_id,received_event_type,received_remote_id,reason,details)
values('qa-pix-auth-'||gen_random_uuid()::text,'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED','auth_unmatched','PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED','auth_unmatched','pix_automatic_authorization_unmatched','{"authorization_status":"ACTIVE"}'::jsonb);
reset role;
do $$begin
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('asaas_operations','asaas_receipts','asaas_webhook_log','asaas_webhook_anomalies') and not c.relrowsecurity) then raise exception 'RLS is not enabled';end if;
end$$;
select 'QA_ASAAS: reservation, concurrency reuse, isolation, changed requests, cancellation replacement, rejected retry, fees, webhook anomaly policy and RLS passed';
