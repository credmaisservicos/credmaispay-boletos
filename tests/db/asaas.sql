-- Run after migration 128 inside an enclosing transaction; never commit these fixtures.
select set_config('qa.asaas.store_a',gen_random_uuid()::text,true);
select set_config('qa.asaas.store_b',gen_random_uuid()::text,true);
insert into public.stores(id,name,slug) values
 (current_setting('qa.asaas.store_a')::uuid,'ASAAS TRANSACTION QA','qa-asaas-'||current_setting('qa.asaas.store_a')),
 (current_setting('qa.asaas.store_b')::uuid,'ASAAS TRANSACTION QA B','qa-asaas-'||current_setting('qa.asaas.store_b'));
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$declare a jsonb;b jsonb;c jsonb;d jsonb;denied boolean:=false;begin
 a:=public.claim_asaas_operation(current_setting('qa.asaas.store_a')::uuid,'sandbox','charge','qa-operation-key','installment:11111111-1111-4111-8111-111111111111',repeat('a',64),40791,'PIX','qa_external_ref');
 if (a->>'owner')::boolean is not true then raise exception 'first operation was not claimed';end if;
 b:=public.claim_asaas_operation(current_setting('qa.asaas.store_a')::uuid,'sandbox','charge','another-operation-key','installment:11111111-1111-4111-8111-111111111111',repeat('a',64),40791,'PIX','other_external_ref');
 if (b->>'owner')::boolean is not false or b->>'id'<>a->>'id' then raise exception 'concurrent operation was not reused';end if;
 begin
  perform public.claim_asaas_operation(current_setting('qa.asaas.store_b')::uuid,'sandbox','charge','qa-operation-key','installment:11111111-1111-4111-8111-111111111111',repeat('a',64),40791,'PIX','qa_external_ref');
 exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'foreign store claimed an existing operation';end if;
 denied:=false;
 begin
  perform public.claim_asaas_operation(current_setting('qa.asaas.store_a')::uuid,'sandbox','charge','qa-operation-key','installment:11111111-1111-4111-8111-111111111111',repeat('b',64),50000,'PIX','qa_external_ref');
 exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'changed request bypassed active operation';end if;
 update public.asaas_operations set state='closed' where id=(a->>'id')::uuid;
 c:=public.claim_asaas_operation(current_setting('qa.asaas.store_a')::uuid,'sandbox','charge','qa-operation-key','installment:11111111-1111-4111-8111-111111111111',repeat('b',64),50000,'BOLETO','qa_external_ref');
 if (c->>'owner')::boolean is not true or c->>'id'=a->>'id' or c->>'external_reference'=a->>'external_reference' then raise exception 'cancelled operation did not allow a unique replacement';end if;
 update public.asaas_operations set state='rejected' where id=(c->>'id')::uuid;
 d:=public.claim_asaas_operation(current_setting('qa.asaas.store_a')::uuid,'sandbox','charge','qa-operation-key','installment:11111111-1111-4111-8111-111111111111',repeat('b',64),50000,'BOLETO','qa_external_ref');
 if d->>'id'<>c->>'id' or d->>'creator'=c->>'creator' then raise exception 'definitive rejection retry was not reserved';end if;
 insert into public.asaas_receipts(environment,payment_id,operation_id,gross_cents,net_cents,fee_cents,received_at)
 values('sandbox','pay_qa',(d->>'id')::uuid,40791,40300,491,now());
 denied:=false;
 begin
  insert into public.asaas_receipts(environment,payment_id,operation_id,gross_cents,net_cents,fee_cents,received_at) values('sandbox','pay_qa_wrong',(d->>'id')::uuid,40791,40300,1,now());
 exception when check_violation then denied:=true;end;
 if not denied then raise exception 'provider fee inconsistency accepted';end if;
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
do $$begin
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('asaas_operations','asaas_receipts','asaas_webhook_log') and not c.relrowsecurity) then raise exception 'RLS is not enabled';end if;
end$$;
select 'QA_ASAAS: reservation, concurrency reuse, isolation, changed requests, cancellation replacement, rejected retry, fees, permissions and RLS passed';