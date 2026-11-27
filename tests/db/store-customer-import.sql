-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_owner uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_customer uuid:=gen_random_uuid();
  v_cpf text:=(select lpad(n::text,11,'0') from generate_series(100,199) n where private.valid_cpf(lpad(n::text,11,'0')) limit 1);
  v_new text:=(select lpad(n::text,11,'0') from generate_series(200,299) n where private.valid_cpf(lpad(n::text,11,'0')) limit 1);
  v_dup text:=(select lpad(n::text,11,'0') from generate_series(300,399) n where private.valid_cpf(lpad(n::text,11,'0')) limit 1);
  v_worker uuid:=gen_random_uuid(); v_job uuid; v_out jsonb; v_rows jsonb; v_stale uuid;
begin
  insert into auth.users(id,email) values(v_worker,v_worker||'@example.test');
  insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions)
    values(v_worker,v_store,'store_staff','vendedor','{"clientes_importar":true,"propostas_unidade":false}');
  insert into public.customers(id,store_id,full_name,cpf,phone,email,occupation,created_by)
    values(v_customer,v_store,'Cliente anterior QA',v_cpf,'11990000100',null,'Original QA',v_owner);
  v_rows:=jsonb_build_array(
    jsonb_build_object('line',2,'cpf',v_cpf,'full_name','Novo nome QA','phone','11990000155','city','Cidade importada','occupation','Proposta QA','monthly_income_cents',10005),
    jsonb_build_object('line',3,'cpf',v_new,'full_name','Cliente novo QA','phone','11990000101','email','','birth_date','03/04/1998','postal_code','00000-123','neighborhood','Bairro QA'),
    jsonb_build_object('line',4,'cpf',v_dup,'full_name','Duplicado QA','phone','11990000102'),
    jsonb_build_object('line',5,'cpf',v_dup,'full_name','Duplicado QA','phone','11990000103'),
    jsonb_build_object('line',6,'person_type','pj','cnpj','00000000000000','cpf',v_dup),
    jsonb_build_object('line',7,'cpf',v_dup,'full_name','Data inválida QA','phone','11990000103','birth_date','31/02/1998'),
    jsonb_build_object('line',8,'cpf',v_cpf,'full_name','Titular anonimizado')
  );

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;
  begin
    perform public.preview_store_customer_import(v_rows,false);
    raise exception 'customer data entered staging without confirmation';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.preview_store_customer_import((select jsonb_agg('{}'::jsonb) from generate_series(1,501)),true);
    raise exception 'oversize customer batch accepted';
  exception when invalid_parameter_value then null;
  end;
  v_job:=public.preview_store_customer_import(v_rows,true);
  if not exists(select 1 from public.import_jobs where id=v_job and legal_basis_code='declared_by_store' and legal_basis_confirmed_at=created_at and rejected_rows=5) then
    raise exception 'basis or rejected count missing. Rows: %', (select jsonb_agg(jsonb_build_array(row_number,proposed_action,error_codes) order by row_number) from public.import_rows where job_id=v_job);
  end if;
  if not exists(select 1 from public.import_rows where job_id=v_job and row_number=5 and error_codes=array['pf_only'])
    or not exists(select 1 from public.import_rows where job_id=v_job and row_number=6 and error_codes=array['invalid_birth_date'])
    or not exists(select 1 from public.import_rows where job_id=v_job and row_number=7 and error_codes=array['invalid_fields']) then
    raise exception 'preview misclassified rejected records. Rows: %', (select jsonb_agg(jsonb_build_array(row_number,proposed_action,error_codes) order by row_number) from public.import_rows where job_id=v_job);
  end if;
  if exists(select 1 from public.customers where cpf=v_new or (id=v_customer and city='Cidade importada')) then
    raise exception 'preview mutated customers';
  end if;
  v_out:=public.apply_store_customer_import(v_job);
  if v_out is distinct from '{"created":1,"updated":1,"skipped":0,"rejected":5}'::jsonb
    or public.apply_store_customer_import(v_job) is distinct from v_out then raise exception 'batch result was not idempotent: %',v_out; end if;
  if not exists(select 1 from public.customers where cpf=v_new and email is null and birth_date=date '1998-04-03' and postal_code='00000123')
    or not exists(select 1 from public.customers where id=v_customer and full_name='Cliente anterior QA' and occupation='Original QA'
      and city='Cidade importada' and monthly_income_cents=10005 and phone='11990000100') then
    raise exception 'batch did not fill only empty fields or fabricated email';
  end if;
  v_stale:=public.preview_store_customer_import(jsonb_build_array(jsonb_build_object('cpf',v_cpf,'full_name','Atualização QA','city','Nova cidade','phone','11990000156')),true,'overwrite');
  reset role;

  insert into public.customer_sessions(cpf,token_hash) values(v_cpf,encode(extensions.digest(repeat('H',43),'sha256'),'hex'));
  set local role authenticated;
  begin
    perform public.apply_store_customer_import(v_stale);
    raise exception 'stale batch acquired a now-protected contact';
  exception when sqlstate 'P0D05' then null;
  end;
  if (select city from public.customers where id=v_customer) is distinct from 'Cidade importada' then
    raise exception 'stale import changed non-contact fields';
  end if;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_worker,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  if exists(select 1 from public.import_rows where job_id=v_job) then raise exception 'own-only worker reads a colleague''s staging'; end if;
  begin
    perform public.apply_store_customer_import(v_job);
    raise exception 'colleague applied another actor''s batch';
  exception when insufficient_privilege then null;
  end;
  v_stale:=public.preview_store_customer_import(jsonb_build_array(jsonb_build_object('cpf',v_cpf,'full_name','Sem acesso QA','city','Outra cidade')),true);
  if (select error_codes from public.import_rows where job_id=v_stale and row_number=1) is distinct from array['record_unavailable'] then
    raise exception 'own-only worker could see or overwrite another customer';
  end if;
  reset role;

  if (select count(*) from public.audit_events where actor_id=v_owner and store_id=v_store and details->>'job_id'=v_job::text
    and event_type in('import.legal_basis_confirmed','import.customers_applied') and not (details ? 'fields'))<>2
    or exists(select 1 from private.customer_repurchase_consent_events e join public.customers c on c.id=e.customer_id where c.cpf=v_new)
    or has_function_privilege('anon','public.preview_store_customer_import(jsonb,boolean,text)','EXECUTE') then
    raise exception 'customer import omitted audit, granted marketing or accepted anonymous calls';
  end if;
end;
$$;
