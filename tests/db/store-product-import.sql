-- requires: store-network-catalog.sql

do $$
declare label text;
begin
  foreach label in array array['importer','editor','existing','barcode','fallback','ambiguous_a','ambiguous_b','service'] loop
    perform set_config('qa.prodimport.'||label,gen_random_uuid()::text,true);
  end loop;
end;
$$;

insert into auth.users(id,email)
select x::uuid,x||'@example.invalid' from unnest(array[current_setting('qa.prodimport.importer'),current_setting('qa.prodimport.editor')]) ids(x);
insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions) values
  (current_setting('qa.prodimport.importer')::uuid,current_setting('qa.net.branch')::uuid,'store_staff','vendedor','{"produtos_importar":true,"clientes_importar":false}'),
  (current_setting('qa.prodimport.editor')::uuid,current_setting('qa.net.branch')::uuid,'store_staff','gerente','{"produtos_editar":true}');
insert into public.store_products(id,store_id,name,sku,barcode,brand,price_cents,entry_cents,stock_qty,description,kind,track_stock) values
  (current_setting('qa.prodimport.existing')::uuid,current_setting('qa.net.branch')::uuid,'Item QA','QA-KEEP',null,null,10000,1000,3,'  texto preservado  ','product',true),
  (current_setting('qa.prodimport.barcode')::uuid,current_setting('qa.net.branch')::uuid,'EAN QA',null,'00001234',null,2000,0,0,null,'product',true),
  (current_setting('qa.prodimport.fallback')::uuid,current_setting('qa.net.branch')::uuid,'Nome QA',null,null,'Marca QA',3000,0,0,null,'product',true),
  (current_setting('qa.prodimport.ambiguous_a')::uuid,current_setting('qa.net.branch')::uuid,'Ambíguo 1 QA',null,'00005678',null,1000,0,0,null,'product',true),
  (current_setting('qa.prodimport.ambiguous_b')::uuid,current_setting('qa.net.branch')::uuid,'Ambíguo 2 QA',null,'00005678',null,1000,0,0,null,'product',true),
  (current_setting('qa.prodimport.service')::uuid,current_setting('qa.net.branch')::uuid,'Serviço QA','QA-SERVICE',null,null,1200,0,0,null,'service',false);

select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.branch'))::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.prodimport.editor'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
begin
  begin
    perform public.preview_store_product_import('[{"sku":"QA-KEEP"}]');
    raise exception 'ordinary catalog editing grants batch import';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.prodimport.importer'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_job uuid; v_report jsonb;
begin
  begin
    perform public.preview_store_product_import((select jsonb_agg('{}'::jsonb) from generate_series(1,501)));
    raise exception 'accepted more than 500 rows';
  exception when invalid_parameter_value then null;
  end;
  v_job:=public.preview_store_product_import('[
    {"sku":" qa-keep ","name":"Outro nome QA","brand":"Marca preenchida","price_cents":13000,"cost_cents":0},
    {"barcode":"00001234","sku":"QA-EAN"},
    {"name":" nome QA ","brand":"MARCA qa","description":"Por nome e marca"},
    {"name":"Novo QA","sku":"QANET-3","price_cents":5050},
    {"sku":"QA-KEEP","barcode":"00001234"},
    {"barcode":"00005678","price_cents":1000},
    {"sku":"QA-SERVICE","price_cents":1000},
    {"name":"Preço inválido QA","price_cents":"10"},
    {"name":"Duplicado QA","sku":"QA-DUP","price_cents":1000},
    {"name":"Duplicado 2 QA","sku":"qa-dup","price_cents":1000},
    {"sku":"QANET-2"},
    {"name":"Estoque fora do recorte QA","price_cents":1000,"stock_qty":20}
  ]');
  perform set_config('qa.prodimport.job',v_job::text,true);
  if exists(select 1 from public.store_products where sku='QA-EAN' or name='Novo QA') or not exists(
    select 1 from public.store_products where id=current_setting('qa.prodimport.existing')::uuid and brand is null
  ) then raise exception 'preview changed the catalog'; end if;
  if not exists(select 1 from public.import_jobs where id=v_job and kind='products' and status='staged' and mode='fill_missing' and rejected_rows=7)
    or not exists(select 1 from public.import_rows where job_id=v_job and row_number=4 and proposed_action='create')
    or not exists(select 1 from public.import_rows where job_id=v_job and row_number=5 and error_codes=array['ambiguous_identity'])
    or not exists(select 1 from public.import_rows where job_id=v_job and row_number=6 and error_codes=array['ambiguous_identity'])
    or not exists(select 1 from public.import_rows where job_id=v_job and row_number=7 and error_codes=array['inactive_or_service'])
    or (select count(*) from public.import_rows where job_id=v_job and error_codes=array['duplicate_in_batch'])<>2 then
    raise exception 'plan did not classify or isolate catalog identifiers';
  end if;
  v_report:=public.apply_store_product_import(v_job);
  if v_report is distinct from '{"created":1,"updated":3,"skipped":1,"rejected":7}'::jsonb
    or public.apply_store_product_import(v_job) is distinct from v_report then
    raise exception 'result or idempotent replay was wrong: %',v_report;
  end if;
  if not exists(select 1 from public.store_products where id=current_setting('qa.prodimport.existing')::uuid and name='Item QA'
      and price_cents=10000 and brand='Marca preenchida' and sku='QA-KEEP' and cost_cents=0 and stock_qty=3 and description='  texto preservado  ')
    or not exists(select 1 from public.store_products where id=current_setting('qa.prodimport.barcode')::uuid and sku='QA-EAN' and barcode='00001234')
    or not exists(select 1 from public.store_products where id=current_setting('qa.prodimport.fallback')::uuid and description='Por nome e marca' and brand='Marca QA')
    or not exists(select 1 from public.store_products where name='Novo QA' and sku='QANET-3' and niche='otica' and stock_qty=0 and price_cents=5050)
    or not exists(select 1 from public.import_rows where job_id=v_job and row_number=11 and status='skipped') then
    raise exception 'batch did not honor priority, fill-only mode or optical catalog defaults';
  end if;
  v_job:=public.preview_store_product_import('[
    {"sku":"QA-KEEP","name":"Nome atualizado QA","price_cents":12000},
    {"sku":"QANET-1","price_cents":25000},
    {"sku":"QA-EAN","price_cents":0}
  ]','overwrite');
  v_report:=public.apply_store_product_import(v_job);
  if not exists(select 1 from public.import_rows where job_id=v_job and row_number=2 and error_codes=array['network_price_locked'])
    or v_report is distinct from '{"created":0,"updated":1,"skipped":0,"rejected":2}'::jsonb
    or not exists(select 1 from public.store_products where sku='QA-KEEP' and price_cents=12000 and entry_cents=1000 and brand='Marca preenchida') then
    raise exception 'overwrite cleared unspecified data or changed an inherited price';
  end if;
  v_job:=public.preview_store_product_import('[{"sku":"QA-KEEP","price_cents":999},{"name":"Novo QA de conflito","sku":"QA-STALE","price_cents":7000},
    {"sku":"QA-EAN","price_cents":4000}]','overwrite');
  if not exists(select 1 from public.import_rows where job_id=v_job and row_number=1 and error_codes=array['price_below_entry']) then
    raise exception 'preview did not reject price below entry';
  end if;
  perform set_config('qa.prodimport.stale',v_job::text,true);
  perform set_config('qa.prodimport.expired',public.preview_store_product_import('[{"sku":"QA-KEEP"}]')::text,true);
end;
$$;
reset role;

insert into public.store_products(store_id,name,sku,price_cents) values(current_setting('qa.net.branch')::uuid,'Criado após prévia QA','QA-STALE',8000);
delete from public.import_rows where job_id=current_setting('qa.prodimport.expired')::uuid;
set local role authenticated;
do $$
begin
  begin
    perform public.apply_store_product_import(current_setting('qa.prodimport.stale')::uuid);
    raise exception 'stale catalog preview applied';
  exception when sqlstate 'P0D05' then null;
  end;
  begin
    perform public.apply_store_product_import(current_setting('qa.prodimport.expired')::uuid);
    raise exception 'deleted staging rows applied';
  exception when sqlstate 'P0D05' then null;
  end;
  if (select price_cents from public.store_products where sku='QA-STALE')<>8000
    or (select price_cents from public.store_products where sku='QA-EAN')<>2000
    or (select status from public.import_jobs where id=current_setting('qa.prodimport.stale')::uuid)<>'staged' then
    raise exception 'stale batch wrote side effects';
  end if;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.root'))::text,true);
set local role authenticated;
do $$
begin
  begin
    perform public.apply_store_product_import(current_setting('qa.prodimport.job')::uuid);
    raise exception 'replay leaked a job from another active unit';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

do $$
declare v_job uuid:=current_setting('qa.prodimport.job')::uuid;
begin
  if (select count(*) from public.audit_events where event_type='import.products_applied' and details->>'job_id'=v_job::text
      and store_id=current_setting('qa.net.branch')::uuid and actor_id=current_setting('qa.prodimport.importer')::uuid and details->>'created'='1')<>1
    or has_function_privilege('anon','public.preview_store_product_import(jsonb,text)','EXECUTE')
    or has_function_privilege('service_role','public.apply_store_product_import(uuid)','EXECUTE')
    or exists(select 1 from public.audit_events where details->>'job_id'=v_job::text and (details ? 'fields' or details::text like '%Novo QA%'))
    or not exists(select 1 from public.product_variants where id=current_setting('qa.net.catalog_variant_copy')::uuid and price_cents=18700) then
    raise exception 'audit, service isolation or inherited variant changed';
  end if;
end;
$$;
