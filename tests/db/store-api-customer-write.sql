-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_other uuid:=current_setting('qa.delivery.store_b')::uuid;
  v_owner uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_key uuid;
  v_first jsonb;
  v_result jsonb;
  v_rows jsonb:='[{"cpf":"19100000191","full_name":"Cliente API QA","phone":"11900000000","observation":"Nota QA"},{}]'::jsonb;
begin
  update private.store_api_runtime set environment='test';
  insert into private.api_rate_plans(code,per_key_minute,per_origin_minute,per_unit_day) values('qa',5,5,100);
  insert into private.api_keys(store_id,request_id,name,environment,prefix,key_hash,scopes,plan_code,created_by)
    values(v_store,gen_random_uuid(),'QA','test','cmp_test_abcdefgh',extensions.gen_random_bytes(32),
      array['clientes:gravar','clientes:ler','produtos:gravar'],'qa',v_owner) returning id into v_key;
  insert into public.customers(store_id,created_by,cpf,full_name,phone)
    values(v_other,current_setting('qa.delivery.user_b')::uuid,'19100000191','Outra unidade QA','11910000000');
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  begin
    perform public.import_store_api_customers(v_key,'qa-import',v_rows,'fill_missing',false);
    raise exception 'API wrote customers without legal basis confirmation';
  exception when invalid_parameter_value then null; end;
  v_first:=public.import_store_api_customers(v_key,'qa-import',v_rows,'fill_missing',true);
  v_result:=public.import_store_api_customers(v_key,'qa-import',v_rows,'fill_missing',true);
  if v_first->'result' is distinct from v_result->'result' or v_first->>'replayed'<>'false' or v_result->>'replayed'<>'true'
    or v_result->'result'->>'created'<>'1' or v_result->'result'->>'rejected'<>'1'
    or v_result->'result'->'errors'->0->>'row'<>'2' or v_result::text like '%19100000191%' then
    raise exception 'customer idempotency, counts or private result projection incorrect';
  end if;
  if public.import_store_api_products(v_key,'qa-import','[{"name":"Produto QA","price_cents":1000}]','fill_missing')->'result'->>'created'<>'1' then
    raise exception 'idempotency should be distinct by operation';
  end if;
  reset role;
  if (select count(*) from public.import_jobs where store_id=v_store and kind='customers' and origin='api'
      and legal_basis_confirmed_at is not null)<>1
    or (select count(*) from public.store_customer_notes where store_id=v_store and body='Nota QA')<>1
    or (select full_name from public.customers where store_id=v_other and cpf='19100000191')<>'Outra unidade QA'
    or exists(select 1 from public.customers where store_id=v_store and cpf='19100000191' and email is not null)
    or not exists(select 1 from public.audit_events where store_id=v_store and event_type='import.customers_applied'
      and details->>'origin'='api' and actor_id=v_owner) then
    raise exception 'customer provenance or tenant isolation failed';
  end if;

  update private.api_keys set scopes=array['clientes:gravar'] where id=v_key;
  set local role service_role;
  v_result:=public.import_store_api_customers(v_key,'qa-write-only',v_rows,'overwrite',true);
  if v_result->'result'->>'rejected'<>'2' or v_result->'result'->>'updated'<>'0' then
    raise exception 'API write-only token accessed an existing customer profile';
  end if;
  reset role;
end;
$$;
