-- requires: store-delivery-isolation.sql

reset role;
do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_key uuid;
  v_other uuid;
  v_result jsonb;
  v_origin text:=repeat('a',64);
  v_second text:=repeat('b',64);
  v_hash text:=repeat('c',64);
  v_other_hash text:=repeat('d',64);
begin
  insert into private.api_rate_plans(code,per_key_minute,per_origin_minute,per_unit_day) values('qa',2,1,3);
  insert into private.api_keys(store_id,request_id,name,environment,prefix,key_hash,scopes,plan_code)
    values(v_store,gen_random_uuid(),'QA','test','cmp_test_abcdefgh',decode(v_hash,'hex'),array['produtos:ler'],'qa') returning id into v_key;
  insert into private.api_keys(store_id,request_id,name,environment,prefix,key_hash,scopes,plan_code)
    values(v_store,gen_random_uuid(),'Outra chave QA','test','cmp_test_ijklmnop',decode(v_other_hash,'hex'),array['produtos:ler'],'qa') returning id into v_other;

  if has_function_privilege('authenticated','public.authorize_store_api_request(text,text,text,text)','execute') then
    raise exception 'browser role may call authentication gate';
  end if;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if public.authorize_store_api_request(v_hash,v_origin,'test','produtos:ler')->>'result' is distinct from 'unavailable' then
    raise exception 'API authorized requests while disabled';
  end if;
  reset role;
  update private.store_api_runtime set environment='test';
  set local role service_role;
  if public.authorize_store_api_request(v_hash,v_origin,'live','produtos:ler')->>'result' is distinct from 'unavailable'
    or public.authorize_store_api_request(v_hash,v_origin,'test','clientes:ler')->>'result' is distinct from 'forbidden' then
    raise exception 'the gate widened credentials across environments or scopes';
  end if;
  v_result:=public.authorize_store_api_request(v_hash,v_origin,'test','produtos:ler');
  if v_result->>'store_id' is distinct from v_store::text or v_result->>'key_id' is distinct from v_key::text then
    raise exception 'unit or key was not bound to the credential';
  end if;
  if public.authorize_store_api_request(v_other_hash,v_origin,'test','produtos:ler')->>'result' is distinct from 'limited'
    or public.authorize_store_api_request(v_hash,v_second,'test','produtos:ler')->>'result' is distinct from 'ok'
    or public.authorize_store_api_request(v_hash,repeat('e',64),'test','produtos:ler')->>'result' is distinct from 'limited'
    or public.authorize_store_api_request(v_other_hash,repeat('e',64),'test','produtos:ler')->>'result' is distinct from 'ok'
    or public.authorize_store_api_request(v_other_hash,repeat('f',64),'test','produtos:ler')->>'result' is distinct from 'limited' then
    raise exception 'a per-origin, per-key or daily quota was not applied atomically';
  end if;
  reset role;
  if (select sum(hits) from private.api_request_buckets where kind='unit')<>3
    or (select count(*) from private.api_keys where id in (v_key,v_other) and last_used_at is not null)<>2 then
    raise exception 'accepted requests were not measured exactly';
  end if;
  insert into public.store_products(store_id,created_by,name,sku,price_cents,cost_cents)
  values(v_store,current_setting('qa.delivery.user_a')::uuid,'Produto da unidade QA','Sku-Api-Qa',9900,5000),
    (current_setting('qa.delivery.store_b')::uuid,current_setting('qa.delivery.user_b')::uuid,'Produto de outra unidade QA','Sku-Api-Qa',11000,7000),
    (current_setting('qa.delivery.store_b')::uuid,current_setting('qa.delivery.user_b')::uuid,'SKU só da outra unidade QA','Sku-Outra-Qa',12000,8000);
  insert into private.api_request_buckets(kind,subject,bucket_started) values
    ('origin','old-origin',now()-interval '49 hours'),('unit','old-unit',now()-interval '63 days'),('unit','recent-unit',now()-interval '1 month');
  set local role service_role;
  v_result:=public.read_store_api_product(v_key,'sku-api-qa');
  if v_result->>'name' is distinct from 'Produto da unidade QA' or v_result->>'price_cents' is distinct from '9900'
    or v_result ?| array['cost_cents','store_id','created_by'] or public.read_store_api_product(v_key,'sku-outra-qa') is not null then
    raise exception 'product projection was unsafe, failed SKU normalization, or read another unit';
  end if;
  if public.purge_store_api_request_buckets()<>2 then raise exception 'incorrect quota data retention'; end if;
  reset role;
  if not exists (select 1 from private.api_request_buckets where subject='recent-unit') then raise exception 'premature quota removal'; end if;
  update private.api_keys set revoked_at=now() where id=v_key;
  update private.api_keys set plan_code=null where id=v_other;
  set local role service_role;
  if public.authorize_store_api_request(v_hash,v_origin,'test','produtos:ler')->>'result' is distinct from 'unauthorized'
    or public.authorize_store_api_request(v_other_hash,v_origin,'test','produtos:ler')->>'result' is distinct from 'unavailable' then
    raise exception 'revoked or commercially unconfigured keys can authorize';
  end if;
  begin
    perform public.read_store_api_product(v_key,'sku-api-qa');
    raise exception 'revoked key could query products after the gate';
  exception when insufficient_privilege then null; end;
  reset role;
end;
$$;
