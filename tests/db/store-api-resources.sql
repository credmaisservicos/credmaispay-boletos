-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_other uuid:=current_setting('qa.delivery.store_b')::uuid;
  v_key uuid;
  v_result jsonb;
  v_position jsonb;
  v_sale uuid:=current_setting('qa.delivery.sale_a')::uuid;
  v_other_sale uuid:=current_setting('qa.delivery.sale_b')::uuid;
  v_owner uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_app uuid:=current_setting('qa.delivery.app_a')::uuid;
  v_customer uuid:=gen_random_uuid();
  v_protocol text;
  v_protocol_other text;
begin
  update private.store_api_runtime set environment='test';
  insert into private.api_rate_plans(code,per_key_minute,per_origin_minute,per_unit_day) values('qa',5,5,100);
  insert into private.api_keys(store_id,request_id,name,environment,prefix,key_hash,scopes,plan_code)
    values(v_store,gen_random_uuid(),'QA','test','cmp_test_abcdefgh',extensions.gen_random_bytes(32),
      array['clientes:ler','solicitacoes:ler','vendas:ler','antecipacoes:ler'],'qa') returning id into v_key;
  insert into public.customers(id,store_id,created_by,cpf,email,full_name,phone)
    values(v_customer,v_store,v_owner,'19100000191','sem-email+19100000191@cliente.invalid','Cliente API QA','');
  update public.applications set status='submitted',submitted_at=now() where id in (v_app,current_setting('qa.delivery.app_b')::uuid);
  select protocol into strict v_protocol from public.applications where id=v_app;
  select protocol into strict v_protocol_other from public.applications where id=current_setting('qa.delivery.app_b')::uuid;
  insert into public.store_payouts(store_id,sale_id,source,status,gross_cents,commission_cents,amount_cents)
    values(v_store,v_sale,'advance','pending',10000,500,9500),(v_other,v_other_sale,'advance','pending',10000,500,9500);

  -- Two pages in the authorized unit, including equal timestamps.
  insert into public.applications(request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,
    proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(gen_random_uuid(),v_store,current_setting('qa.delivery.customer_a')::uuid,12000,0,1,12000,current_date,v_owner,now());
  insert into public.sales(store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
  select v_store,a.id,12000,0,1,12000,12000,v_owner from public.applications a where a.store_id=v_store and a.id<>v_app;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_result:=public.lookup_store_api_resource(v_key,'clientes','19100000191');
  if v_result->>'full_name' is distinct from 'Cliente API QA' or v_result->>'email' is not null
    or v_result ?| array['cpf','monthly_income_cents','store_id']
    or public.lookup_store_api_resource(v_key,'clientes','19100000272') is not null then raise exception 'customer projection widened'; end if;
  v_result:=public.lookup_store_api_resource(v_key,'solicitacoes',lower(v_protocol));
  if v_result->>'status' is distinct from 'submitted' or v_result ?| array['customer_id','proposed_sale_amount_cents','store_notes']
    or public.lookup_store_api_resource(v_key,'solicitacoes',v_protocol_other) is not null then raise exception 'protocol projection widened'; end if;
  v_result:=public.list_store_api_resources(v_key,'vendas',now()-interval '1 day',1,null,null);
  v_position:=v_result->'next_position';
  if jsonb_array_length(v_result->'data')<>1 or v_position is null or v_position='null'::jsonb
    or v_result->'data'->0 ?| array['entry_charge_id','commission_cents','store_id'] then raise exception 'first sales page is invalid'; end if;
  v_result:=public.list_store_api_resources(v_key,'vendas',now()-interval '1 day',1,(v_position->>'created_at')::timestamptz,(v_position->>'id')::uuid);
  if jsonb_array_length(v_result->'data')<>1 or v_result->'next_position'<>'null'::jsonb
    or v_result->'data'->0->>'id' in (v_position->>'id',v_other_sale::text) then raise exception 'keyset skipped or widened a sale'; end if;
  v_result:=public.list_store_api_resources(v_key,'antecipacoes',now()-interval '1 day',25,null,null);
  if jsonb_array_length(v_result->'data')<>1 or v_result->'data'->0->>'amount_cents' is distinct from '9500'
    or v_result->'data'->0 ?| array['provider_transfer_id','last_error_code'] then raise exception 'advance projection widened'; end if;
  reset role;
end;
$$;
