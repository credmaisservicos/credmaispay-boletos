-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid; v_owner uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_other_store uuid:=current_setting('qa.delivery.store_b')::uuid; v_other uuid:=current_setting('qa.delivery.user_b')::uuid;
  v_importer uuid:=gen_random_uuid(); v_rows jsonb; v_job uuid; v_replay uuid; v_no_stock uuid; v_product uuid;
  v_hash text:=repeat('a',64); v_other_hash text:=repeat('b',64); v_result jsonb;
begin
  insert into auth.users(id,email) values(v_importer,v_importer||'@example.test');
  insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions)
    values(v_importer,v_store,'store_staff','gerente','{"produtos_importar":true,"estoque_movimentar":false}');
  v_rows:=jsonb_build_array(
    jsonb_build_object('name','Caixa comprada QA','supplier_code','COD-FORN-7','barcode','0000000000001','ncm','90031100',
      'unit','CX','quantity','3.0000','unit_cost','10.0050000000','key_hash',v_hash,'item',1),
    jsonb_build_object('name','Unidade comprada QA','supplier_code','COD-FORN-7','barcode',null,'ncm','90031910',
      'unit','UN','quantity','2','unit_cost','9.1200','key_hash',v_other_hash,'item',1),
    jsonb_build_object('name','Fracionado QA','ncm','90031100','unit','KG','quantity','1.2500','unit_cost','6.0000','key_hash',v_hash,'item',2)
  );
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;
  begin
    perform public.preview_store_product_import('[{"name":"Produto QA","price_cents":1200}]','fill_missing','nfe');
    raise exception 'ordinary product import could forge an NF-e job';
  exception when invalid_parameter_value then null;
  end;
  v_job:=public.preview_store_nfe_import(v_rows,2500,true);
  if exists(select 1 from public.store_products where name='Caixa comprada QA')
    or not exists(select 1 from public.import_jobs where id=v_job and origin='nfe' and nfe_margin_bps=2500 and rejected_rows=1)
    or not exists(select 1 from public.import_rows where job_id=v_job and row_number=1 and (fields->>'price_cents')::bigint=1335
      and nfe_data->>'unit'='caixa' and nfe_data->>'stock_pending'='true' and not (fields ? 'key_hash'))
    or not exists(select 1 from public.import_rows where job_id=v_job and row_number=3 and error_codes=array['nfe_stock_quantity']) then
    raise exception 'NF-e preview staged incorrect prices, unsupported stock or applied before confirmation';
  end if;
  begin
    perform public.apply_store_product_import(v_job);
    raise exception 'ordinary apply skipped NF-e data and receipt controls';
  exception when insufficient_privilege then null;
  end;
  v_result:=public.apply_store_nfe_import(v_job);
  if v_result is distinct from '{"created":2,"updated":0,"skipped":0,"rejected":1,"stock_entries":2,"classified":2}'::jsonb
    or public.apply_store_nfe_import(v_job) is distinct from v_result then raise exception 'NF-e apply or replay totals differ: %',v_result; end if;
  select id into v_product from public.store_products where store_id=v_store and name='Caixa comprada QA';
  if not exists(select 1 from public.store_products where id=v_product and unit='caixa' and ncm='90031100' and barcode='0000000000001'
    and sku is null and price_cents=1335 and cost_cents=1001 and stock_qty=3)
    or (select count(*) from public.stock_movements where product_id=v_product and delta=3 and reason='entrada')<>1 then
    raise exception 'catalog and stock did not preserve exact amount, GTIN, supplier-code isolation or movement';
  end if;
  v_replay:=public.preview_store_nfe_import(v_rows,2500,true);
  if public.apply_store_nfe_import(v_replay) is distinct from '{"created":0,"updated":0,"skipped":2,"rejected":1,"stock_entries":0,"classified":0}'::jsonb then
    raise exception 'same actual invoice was received twice through a new job';
  end if;
  v_replay:=public.preview_store_nfe_import(jsonb_build_array(v_rows->0,v_rows->0),2500,true);
  if (select count(*) from public.import_rows where job_id=v_replay and error_codes=array['nfe_duplicate_item'])<>2 then
    raise exception 'the same invoice/item could be entered twice within a batch';
  end if;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_importer,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  begin
    perform public.preview_store_nfe_import(v_rows,2500,true);
    raise exception 'import-only staff planned an inventory movement';
  exception when insufficient_privilege then null;
  end;
  v_no_stock:=public.preview_store_nfe_import(jsonb_build_array(v_rows->2),0,false);
  if public.apply_store_nfe_import(v_no_stock) is distinct from '{"created":1,"updated":0,"skipped":0,"rejected":0,"stock_entries":0,"classified":1}'::jsonb
    then raise exception 'fractional commercial quantity could not be read without adding stock'; end if;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_other,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other_store)::text,true);
  set local role authenticated;
  begin
    perform public.apply_store_nfe_import(v_job);
    raise exception 'another store could read or apply NF-e job';
  exception when insufficient_privilege then null;
  end;
  if has_function_privilege('authenticated','private.preview_store_product_import(jsonb,text,text)','EXECUTE')
    or has_function_privilege('anon','public.preview_store_nfe_import(jsonb,integer,boolean)','EXECUTE') then
    raise exception 'internal or anonymous routine is accessible';
  end if;
  reset role;

  if (select count(*) from private.nfe_catalog_receipts where store_id=v_store and received_at is not null)<>2
    or not exists(select 1 from public.audit_events where store_id=v_store and actor_id=v_owner and event_type='import.nfe_applied'
      and details->>'job_id'=v_job::text and details->>'margin_bps'='2500' and details->>'stock_entries'='2' and details::text not like '%'||v_hash||'%') then
    raise exception 'NF-e idempotence ledger or redacted audit is incorrect';
  end if;
end;
$$;
