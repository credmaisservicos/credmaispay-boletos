-- requires: store-delivery-isolation.sql

-- A key issued without an explicit plan (as the panel does) receives the default plan and is authorized.
reset role;
do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_hash text:=repeat('e',64);
  v_plan text;
  v_result jsonb;
begin
  insert into private.api_keys(store_id,request_id,name,environment,prefix,key_hash,scopes)
    values(v_store,gen_random_uuid(),'QA plano padrão','test','cmp_test_qrstuvwx',decode(v_hash,'hex'),array['produtos:ler'])
    returning plan_code into v_plan;
  if v_plan is distinct from 'padrao' then
    raise exception 'new key did not receive the default plan: %', v_plan;
  end if;
  update private.store_api_runtime set environment='test';
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_result:=public.authorize_store_api_request(v_hash,repeat('f',64),'test','produtos:ler');
  if v_result->>'result' is distinct from 'ok' then
    raise exception 'key with the default plan was not authorized: %', v_result;
  end if;
  reset role;
end $$;
