-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_other uuid:=current_setting('qa.delivery.store_b')::uuid;
  v_owner uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_key uuid;
  v_first jsonb;
  v_repeat jsonb;
  v_rows jsonb:='[{"name":"Pneu API QA","sku":"API-SKU","price_cents":1200},{}]'::jsonb;
begin
  update private.store_api_runtime set environment='test';
  insert into private.api_rate_plans(code,per_key_minute,per_origin_minute,per_unit_day) values('qa',5,5,100);
  insert into private.api_keys(store_id,request_id,name,environment,prefix,key_hash,scopes,plan_code,created_by)
    values(v_store,gen_random_uuid(),'QA','test','cmp_test_abcdefgh',extensions.gen_random_bytes(32),array['produtos:gravar'],'qa',v_owner)
    returning id into v_key;
  insert into public.store_products(store_id,created_by,name,sku,price_cents)
    values(v_other,current_setting('qa.delivery.user_b')::uuid,'Outro catálogo QA','API-SKU',2300);
  if has_function_privilege('authenticated','public.import_store_api_products(uuid,text,jsonb,text)','EXECUTE') then
    raise exception 'browser role can bypass API authorization';
  end if;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_first:=public.import_store_api_products(v_key,'qa-retry',v_rows,'fill_missing');
  v_repeat:=public.import_store_api_products(v_key,'qa-retry',v_rows,'fill_missing');
  if v_first->'result' is distinct from v_repeat->'result' or v_first->>'replayed'<>'false' or v_repeat->>'replayed'<>'true'
    or v_first->'result'->>'created'<>'1' or v_first->'result'->>'rejected'<>'1'
    or v_first->'result'->'errors'->0->>'row'<>'2' then raise exception 'result or replay did not match the import'; end if;
  if public.import_store_api_products(v_key,'qa-retry',v_rows,'overwrite')->>'status'<>'conflict' then
    raise exception 'different payload accepted for the same idempotency key';
  end if;
  reset role;
  if (select count(*) from public.import_jobs where store_id=v_store and origin='api')<>1
    or (select price_cents from public.store_products where store_id=v_store and sku='API-SKU')<>1200
    or (select price_cents from public.store_products where store_id=v_other and sku='API-SKU')<>2300
    or not exists(select 1 from public.audit_events where store_id=v_store and actor_id=v_owner and event_type='import.products_applied' and details->>'origin'='api') then
    raise exception 'request lost tenant isolation or import provenance';
  end if;
  update private.store_api_idempotency set expires_at=now()-interval '1 minute';
  set local role service_role;
  perform public.purge_store_api_request_buckets();
  reset role;
  if exists(select 1 from private.store_api_idempotency where key_id=v_key) then raise exception 'expired reply retained'; end if;
  update private.api_keys set revoked_at=now() where id=v_key;
  set local role service_role;
  begin
    perform public.import_store_api_products(v_key,'revoke-qa',v_rows,'overwrite');
    raise exception 'revoked API key could import products';
  exception when insufficient_privilege then null; end;
  reset role;
end;
$$;
