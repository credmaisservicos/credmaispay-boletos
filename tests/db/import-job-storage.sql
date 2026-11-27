do $$
declare label text;
begin
  foreach label in array array['a','b','owner','customers','products','job_a','job_b','job_products'] loop
    perform set_config('qa.import.'||label,gen_random_uuid()::text,true);
  end loop;
end;
$$;

insert into public.stores(id,name,slug)
select id::uuid,'QA Import Unit',id from unnest(array[current_setting('qa.import.a'),current_setting('qa.import.b')]) cities(id);
insert into auth.users(id,email)
select id::uuid,id||'@example.invalid' from unnest(array[current_setting('qa.import.owner'),current_setting('qa.import.customers'),
  current_setting('qa.import.products')]) people(id);
insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions) values
  (current_setting('qa.import.owner')::uuid,current_setting('qa.import.a')::uuid,'store_admin',null,'{}'),
  (current_setting('qa.import.customers')::uuid,current_setting('qa.import.a')::uuid,'store_staff','vendedor','{"clientes_importar":true,"produtos_editar":false}'),
  (current_setting('qa.import.products')::uuid,current_setting('qa.import.a')::uuid,'store_staff','vendedor',
    case when private.valid_staff_permissions('{"produtos_importar":true}') then '{"clientes_importar":false,"produtos_importar":true}'::jsonb
      else '{"clientes_importar":false,"produtos_editar":true}'::jsonb end);
insert into public.store_branch_access(user_id,store_id,role) values
  (current_setting('qa.import.owner')::uuid,current_setting('qa.import.b')::uuid,'store_admin');

insert into public.import_jobs(id,store_id,kind,origin,total_rows,created_by,created_at,legal_basis_code,legal_basis_confirmed_at) values
  (current_setting('qa.import.job_a')::uuid,current_setting('qa.import.a')::uuid,'customers','spreadsheet',3,current_setting('qa.import.owner')::uuid,
    now()-interval '740 hours','qa_declaration',now()-interval '741 hours'),
  (current_setting('qa.import.job_b')::uuid,current_setting('qa.import.b')::uuid,'customers','json',2,current_setting('qa.import.owner')::uuid,
    now()-interval '740 hours','qa_declaration',now()-interval '741 hours');
insert into public.import_jobs(id,store_id,kind,origin,total_rows,created_by) values
  (current_setting('qa.import.job_products')::uuid,current_setting('qa.import.a')::uuid,'products','nfe',1,current_setting('qa.import.owner')::uuid);

insert into public.import_rows(job_id,store_id,row_number,fields,created_at) values
  (current_setting('qa.import.job_a')::uuid,current_setting('qa.import.a')::uuid,1,'{"person_type":"pf","name":"QA Pessoa","unexpected_source_field":"retained"}',now()-interval '719 hours'),
  (current_setting('qa.import.job_a')::uuid,current_setting('qa.import.a')::uuid,2,'{"person_type":"pj","legal_name":"QA Empresa"}',now()),
  (current_setting('qa.import.job_a')::uuid,current_setting('qa.import.a')::uuid,3,'{"name":"QA Remover no limite"}',now()-interval '720 hours'),
  (current_setting('qa.import.job_b')::uuid,current_setting('qa.import.b')::uuid,1,'{"person_type":"pj","legal_name":"QA Outra Unidade"}',now()-interval '721 hours'),
  (current_setting('qa.import.job_b')::uuid,current_setting('qa.import.b')::uuid,2,'{"person_type":"pf","name":"QA Unidade B"}',now()),
  (current_setting('qa.import.job_products')::uuid,current_setting('qa.import.a')::uuid,1,'{"sku":"QA-001"}',now());

update public.import_rows set normalized_fields='{"person_type":"pf","name":"QA Pessoa"}',proposed_action='create'
where job_id=current_setting('qa.import.job_a')::uuid and row_number=1;
update public.import_rows set status='rejected',error_codes=array['missing_document','bad_phone']
where job_id=current_setting('qa.import.job_a')::uuid and row_number=2;
update public.import_jobs set status='running',rejected_rows=1 where id=current_setting('qa.import.job_a')::uuid;

do $$
declare v_a uuid:=current_setting('qa.import.a')::uuid; v_b uuid:=current_setting('qa.import.b')::uuid;
  v_owner uuid:=current_setting('qa.import.owner')::uuid; v_job uuid:=current_setting('qa.import.job_a')::uuid;
begin
  begin
    insert into public.import_jobs(store_id,kind,origin,created_by) values(v_a,'customers','spreadsheet',v_owner);
    raise exception 'customer import without declared basis';
  exception when check_violation then null;
  end;
  begin
    insert into public.import_jobs(store_id,kind,origin,created_by,legal_basis_code,legal_basis_confirmed_at)
    values(v_a,'customers','spreadsheet',v_owner,'qa_basis',now()+interval '1 second');
    raise exception 'customer import could attest after creation';
  exception when check_violation then null;
  end;
  begin
    insert into public.import_rows(job_id,store_id,row_number,fields) values(v_job,v_b,5,'{}');
    raise exception 'row and job can belong to different units';
  exception when foreign_key_violation then null;
  end;
  begin
    update public.import_jobs set legal_basis_code='forged' where id=v_job;
    raise exception 'legal provenance was overwritten';
  exception when invalid_parameter_value then null;
  end;
  begin
    update public.import_rows set created_at=now() where job_id=v_job and row_number=3;
    raise exception 'expired row can extend its retention';
  exception when invalid_parameter_value then null;
  end;
  begin
    update public.import_jobs set created_rows=3 where id=v_job;
    raise exception 'row result counters exceed original total';
  exception when check_violation then null;
  end;
  if (select count(*) from public.audit_events where store_id in(v_a,v_b) and actor_id=v_owner and event_type='import.legal_basis_confirmed')<>2
    or not exists(select 1 from public.audit_events where store_id=v_a and event_type='import.legal_basis_confirmed'
      and details @> jsonb_build_object('job_id',v_job,'legal_basis_code','qa_declaration','kind','customers','origin','spreadsheet') and details ? 'confirmed_at')
    or exists(select 1 from public.audit_events where store_id in(v_a,v_b) and event_type='import.legal_basis_confirmed'
      and (details ? 'fields' or details::text like '%QA Pessoa%')) then raise exception 'legal basis audit missing or contains import fields'; end if;
end;
$$;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.import.customers'),'role','authenticated','aal','aal2')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.import.a'))::text,true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.import_jobs)<>1 or (select count(*) from public.import_rows)<>2
    or not exists(select 1 from public.import_rows where fields->>'person_type'='pj' and error_codes=array['missing_document','bad_phone'])
    or not exists(select 1 from public.import_rows where fields->>'person_type'='pf' and fields ? 'unexpected_source_field'
      and normalized_fields->>'name'='QA Pessoa' and proposed_action='create') then
    raise exception 'customer import read is not isolated or the staging schema rewrites PF/PJ';
  end if;
  if has_table_privilege('authenticated','public.import_jobs','INSERT') or has_table_privilege('authenticated','public.import_rows','UPDATE')
    or has_function_privilege('authenticated','public.purge_expired_import_rows(integer)','EXECUTE')
    or has_table_privilege('anon','public.import_rows','SELECT') then raise exception 'staged data has excess grants'; end if;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.import.products'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.import_jobs)<>1 or (select kind from public.import_jobs) is distinct from 'products'
    or (select fields->>'sku' from public.import_rows) is distinct from 'QA-001' then raise exception 'product capability can read personal import rows'; end if;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.import.owner'),'role','authenticated','aal','aal2')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.import.b'))::text,true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.import_jobs)<>1 or (select fields->>'name' from public.import_rows) is distinct from 'QA Unidade B'
    or exists(select 1 from public.import_rows where job_id=current_setting('qa.import.job_a')::uuid) then
    raise exception 'multi-unit account read beyond the selected unit';
  end if;
end;
$$;
reset role;

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare v_first integer; v_second integer; v_replay integer;
begin
  v_first:=public.purge_expired_import_rows(1);
  v_second:=public.purge_expired_import_rows();
  v_replay:=public.purge_expired_import_rows();
  if v_first<>1 or v_second<>1 or v_replay<>0 then
    raise exception 'service purge did not honor expired cutoff, batch size or replay';
  end if;
end;
$$;
reset role;

do $$
begin
  if (select count(*) from public.import_rows where store_id in(current_setting('qa.import.a')::uuid,current_setting('qa.import.b')::uuid))<>4
    or (select count(*) from public.import_jobs where store_id in(current_setting('qa.import.a')::uuid,current_setting('qa.import.b')::uuid))<>3
    or exists(select 1 from public.customers where store_id in(current_setting('qa.import.a')::uuid,current_setting('qa.import.b')::uuid)) then
    raise exception 'retention destroyed job metadata, left expired records or wrote real customer tables';
  end if;
end;
$$;
