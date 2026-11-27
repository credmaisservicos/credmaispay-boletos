-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_other_store uuid:=current_setting('qa.delivery.store_b')::uuid;
  v_author uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_other uuid:=current_setting('qa.delivery.user_b')::uuid;
  v_job uuid:=gen_random_uuid(); v_partial uuid:=gen_random_uuid(); v_customer_job uuid:=gen_random_uuid(); v_stale uuid:=gen_random_uuid();
  v_staff uuid:=gen_random_uuid(); v_count integer; v_rows jsonb; v_result jsonb; v_cpf text; v_final_cpf text;
  v_worker_uid uuid;
  v_hdr text:=jsonb_build_object('x-active-store',v_store)::text;
begin
  update public.feature_flags set state='pilot' where key='metricas_de_uso';
  insert into public.feature_flag_stores(flag_key,store_id) values('metricas_de_uso',v_store);
  insert into auth.users(id,email) values(v_staff,v_staff||'@example.invalid');
  insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions)
    values(v_staff,v_store,'store_staff','gerente','{"produtos_importar":true}');

  perform set_config('request.headers',v_hdr,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_author,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  if public.start_store_bulk_import(v_job,'products','spreadsheet','fill_missing',20000,false)<>v_job then
    raise exception 'could not create the large import';
  end if;
  perform public.start_store_bulk_import(v_job,'products','spreadsheet','fill_missing',20000,false);
  begin
    perform public.process_store_bulk_import_batch();
    raise exception 'regular user ran the worker';
  exception when insufficient_privilege then null; end;
  begin
    perform public.prepare_store_bulk_import(v_job);
    raise exception 'incomplete upload became reviewable';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.append_store_bulk_import(v_job,500,'[{"name":"QA gap","price_cents":1000}]');
    raise exception 'gap admitted in upload';
  exception when invalid_parameter_value then null; end;

  for v_count in 0..39 loop
    select jsonb_agg(jsonb_build_object('line',n+1,'name','Produto importação QA '||n,
      'sku',case when n=501 then 'LARGE-QA-1' else 'LARGE-QA-'||n end,'price_cents',case when n<=19000 then 2500 end) order by n)
    into v_rows from generate_series(1+500*v_count,500+500*v_count) n;
    if public.append_store_bulk_import(v_job,500*v_count,v_rows)<>500*(v_count+1) then raise exception 'wrong rows received'; end if;
    if v_count=0 then
      if public.append_store_bulk_import(v_job,0,v_rows)<>500 then raise exception 'retry was duplicated'; end if;
      begin
        perform public.append_store_bulk_import(v_job,0,'[{"name":"QA mismatch","price_cents":1000}]');
        raise exception 'different payload overwrote the same offset';
      exception when invalid_parameter_value then null; end;
    end if;
  end loop;
  begin
    perform public.apply_store_product_import((select id from public.import_jobs where parent_job_id=v_job limit 1));
    raise exception 'ordinary apply bypassed the background confirmation';
  exception when insufficient_privilege then null; end;
  perform public.prepare_store_bulk_import(v_job);
  perform public.prepare_store_bulk_import(v_job);
  v_result:=public.read_store_bulk_import(v_job,0);
  if v_result->>'status'<>'staged' or (v_result->>'received_rows')::int<>20000 or (v_result->>'next_after')::int<>25
    or (v_result->>'rejected_rows')::int<>1002 or v_result#>>'{rows,0,error_codes,0}'<>'duplicate_in_batch'
    or (v_result#>>'{rows,0,source_line}')::int<>2 then raise exception 'invalid preview counts: %',v_result-'rows'; end if;
  if (select array_agg(e.source_line order by e.row_number) from public.export_store_import_errors(v_job) e
    where 'duplicate_in_batch'=any(e.error_codes)) is distinct from array[2,502] then
    raise exception 'global duplicate errors have the wrong source rows';
  end if;
  if jsonb_array_length(public.export_store_import_error_report(v_job))<>1002 then raise exception 'truncated error CSV data'; end if;

  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other_store)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_other,'role','authenticated','aal','aal2')::text,true);
  if exists(select from public.import_jobs where id=v_job or parent_job_id=v_job) then raise exception 'cross-store import data visible'; end if;
  begin
    perform public.queue_store_bulk_import(v_job);
    raise exception 'other unit confirmed the import';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.headers',v_hdr,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_staff,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  if exists(select from public.import_jobs where id=v_job or parent_job_id=v_job) then raise exception 'other author can see large preview'; end if;
  begin
    perform public.read_store_bulk_import(v_job,0);
    raise exception 'other author loaded the import';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
  set local role service_role;
  if public.process_store_bulk_import_batch()->>'status'<>'idle' then raise exception 'unconfirmed preview ran'; end if;
  reset role;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_author,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  perform public.queue_store_bulk_import(v_job);
  perform public.queue_store_bulk_import(v_job);
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
  set local role service_role;
  perform set_config('request.jwt.claim.role','service_role',true);
  perform set_config('request.jwt.claim.sub',v_other::text,true);
  v_worker_uid:=auth.uid();
  begin
    if public.process_store_bulk_import_batch()->>'status'<>'running' then raise exception 'could not simulate an interrupted transaction'; end if;
    raise sqlstate 'ZA123';
  exception when sqlstate 'ZA123' then null; end;
  for v_count in 1..40 loop
    v_result:=public.process_store_bulk_import_batch();
    if auth.role() is distinct from 'service_role' or current_setting('request.headers') is distinct from v_hdr
      or current_setting('request.jwt.claim.role') is distinct from 'service_role'
      or current_setting('request.jwt.claim.sub') is distinct from v_other::text then
      raise exception 'processing changed the worker identity or active-unit headers';
    end if;
    if v_result->>'status' is distinct from (case when v_count=40 then 'completed' else 'running' end)
      or v_result->>'job_id'<>v_job::text or (v_result->>'processed_rows')::int<>500 then raise exception 'invalid batch outcome: % at %',v_result,v_count; end if;
    if auth.uid() is distinct from v_worker_uid then raise exception 'worker leaked its DB actor'; end if;
  end loop;
  perform set_config('request.jwt.claim.role','',true);
  perform set_config('request.jwt.claim.sub','',true);
  if public.process_store_bulk_import_batch()->>'status'<>'idle' then raise exception 'finished import was attempted again'; end if;
  reset role;
  if (select count(*) from public.store_products where store_id=v_store and created_by=v_author and sku like 'LARGE-QA-%')<>18998
    or not exists(select from public.import_jobs where id=v_job and status='completed' and created_rows=18998 and rejected_rows=1002)
    or (select count(*) from public.user_notifications where user_id=v_author and event_type='import.completed'
       and href='/loja/importacoes/'||v_job)<>1 then raise exception 'outcome, provenance or notification was lost'; end if;
  select jsonb_object_agg(e.event,e.hits) into v_result from (
    select event,count(*) as hits from private.product_events where store_id=v_store
      and properties='{"kind":"products","origin":"spreadsheet"}' group by event
  ) e;
  if v_result is distinct from '{"import.started":1,"import.with_errors":1,"import.completed":1}'::jsonb then
    raise exception 'large file metrics counted individual batches: %',v_result;
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_staff,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  perform public.start_store_bulk_import(v_partial,'products','json','fill_missing',501,false);
  select jsonb_agg(jsonb_build_object('name','Produto revogação QA '||n,'sku','REVOKE-QA-'||n,'price_cents',1000)) into v_rows from generate_series(1,500) n;
  perform public.append_store_bulk_import(v_partial,0,v_rows);
  perform public.append_store_bulk_import(v_partial,500,'[{"name":"Produto revogação QA 501","sku":"REVOKE-QA-501","price_cents":1000}]');
  perform public.prepare_store_bulk_import(v_partial);
  perform public.queue_store_bulk_import(v_partial);
  reset role;
  perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
  set local role service_role;
  if public.process_store_bulk_import_batch()->>'status'<>'running' then raise exception 'first chunk was not applied'; end if;
  reset role;
  update public.user_memberships set staff_permissions='{"produtos_importar":false}' where user_id=v_staff;
  set local role service_role;
  if public.process_store_bulk_import_batch()->>'status'<>'failed' then raise exception 'revoked actor applied the next chunk'; end if;
  reset role;
  if not exists(select from public.import_jobs where id=v_partial and status='failed' and created_rows=500 and error_code='access_revoked')
     or exists(select from public.store_products where store_id=v_store and sku='REVOKE-QA-501') then raise exception 'partial progress or revocation was lost'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_author,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  perform public.start_store_bulk_import(v_stale,'products','json','fill_missing',501,false);
  select jsonb_agg(jsonb_build_object('name','Produto concorrência QA '||n,'sku','STALE-QA-'||n,'price_cents',1000)) into v_rows from generate_series(1,500) n;
  perform public.append_store_bulk_import(v_stale,0,v_rows);
  perform public.append_store_bulk_import(v_stale,500,'[{"name":"Produto concorrência QA 501","sku":"STALE-QA-501","price_cents":1000}]');
  perform public.prepare_store_bulk_import(v_stale);
  perform public.queue_store_bulk_import(v_stale);
  reset role;
  perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
  set local role service_role;
  if public.process_store_bulk_import_batch()->>'status'<>'running' then raise exception 'could not apply first stale test chunk'; end if;
  reset role;
  insert into public.store_products(store_id,created_by,name,sku,price_cents)
    values(v_store,v_author,'Alterado após a prévia QA','STALE-QA-501',1700);
  set local role service_role;
  if public.process_store_bulk_import_batch()->>'status'<>'failed' then raise exception 'stale preview was applied'; end if;
  reset role;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_author,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  v_result:=public.read_store_bulk_import(v_stale,0);
  if v_result->>'error_code'<>'preview_stale' or (v_result->>'created_rows')::int<>500
    or not exists(select from public.store_products where store_id=v_store and sku='STALE-QA-501' and price_cents=1700) then
    raise exception 'stale result or committed batches were lost';
  end if;
  reset role;

  select lpad(n::text,11,'0') into v_cpf from generate_series(900,1200) n where private.valid_cpf(lpad(n::text,11,'0')) limit 1;
  select lpad(n::text,11,'0') into v_final_cpf from generate_series(1300,1500) n where private.valid_cpf(lpad(n::text,11,'0')) limit 1;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_author,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  perform public.start_store_bulk_import(v_customer_job,'customers','spreadsheet','overwrite',502,true);
  select jsonb_agg(jsonb_build_object('line',n+1,'cpf',case when n=1 then v_cpf else '00000000000' end,
    'full_name','Cliente sintético QA','phone','11900000001') order by n) into v_rows from generate_series(1,500) n;
  perform public.append_store_bulk_import(v_customer_job,0,v_rows);
  perform public.append_store_bulk_import(v_customer_job,500,jsonb_build_array(
    jsonb_build_object('line',502,'cpf',v_cpf,'full_name','Mesmo CPF QA','phone','11900000003'),
    jsonb_build_object('line',503,'cpf',v_final_cpf,
      'full_name','Cliente final QA','phone','11900000002')));
  perform public.prepare_store_bulk_import(v_customer_job);
  v_result:=public.read_store_bulk_import(v_customer_job,500);
  if (v_result->>'rejected_rows')::int<>501 or v_result#>>'{rows,0,error_codes,0}'<>'duplicate_cpf' then raise exception 'customer duplicate across two batches was lost'; end if;
  perform public.queue_store_bulk_import(v_customer_job);
  reset role;
  perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
  set local role service_role;
  perform public.process_store_bulk_import_batch();
  if public.process_store_bulk_import_batch()->>'status'<>'completed' then raise exception 'customer batch did not complete'; end if;
  reset role;
  if not exists(select from public.import_jobs where id=v_customer_job and status='completed' and created_rows=1 and rejected_rows=501)
    or exists(select from public.customers where store_id=v_store and cpf=v_cpf)
    or not exists(select from public.customers where store_id=v_store and full_name='Cliente final QA' and created_by=v_author) then
    raise exception 'customer batch result or attribution is wrong';
  end if;
end;
$$;
