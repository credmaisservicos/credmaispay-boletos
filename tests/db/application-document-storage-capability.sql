-- Run after all migrations in the isolated SQL test database; the runner rolls this fixture back.
do $$declare k text; begin
  for k in select unnest(array['store','staff','seller','staff_customer','seller_customer','staff_app','seller_app']) loop
    perform set_config('qa.adsc.'||k,gen_random_uuid()::text,true);
  end loop;
end$$;

insert into auth.users(id,email) values
  (current_setting('qa.adsc.staff')::uuid,current_setting('qa.adsc.staff')||'@example.invalid'),
  (current_setting('qa.adsc.seller')::uuid,current_setting('qa.adsc.seller')||'@example.invalid');
insert into public.stores(id,name,slug,staff_sees_own_only) values
  (current_setting('qa.adsc.store')::uuid,'Application docs QA','application-docs-'||current_setting('qa.adsc.store'),true);
insert into public.user_memberships(user_id,store_id,role,staff_profile) values
  (current_setting('qa.adsc.staff')::uuid,current_setting('qa.adsc.store')::uuid,'store_staff','caixa'),
  (current_setting('qa.adsc.seller')::uuid,current_setting('qa.adsc.store')::uuid,'store_staff','vendedor');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
  (current_setting('qa.adsc.staff_customer')::uuid,current_setting('qa.adsc.store')::uuid,'Application docs cashier','19100000146','','',current_setting('qa.adsc.staff')::uuid),
  (current_setting('qa.adsc.seller_customer')::uuid,current_setting('qa.adsc.store')::uuid,'Application docs seller','19100000272','','',current_setting('qa.adsc.seller')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at) values
  (current_setting('qa.adsc.staff_app')::uuid,gen_random_uuid(),current_setting('qa.adsc.store')::uuid,current_setting('qa.adsc.staff_customer')::uuid,10000,0,1,10000,current_date,current_setting('qa.adsc.staff')::uuid,now()),
  (current_setting('qa.adsc.seller_app')::uuid,gen_random_uuid(),current_setting('qa.adsc.store')::uuid,current_setting('qa.adsc.seller_customer')::uuid,10000,0,1,10000,current_date,current_setting('qa.adsc.seller')::uuid,now());

insert into storage.objects(bucket_id,name) values
  ('application-documents',current_setting('qa.adsc.store')||'/'||current_setting('qa.adsc.staff_app')||'/staff-read.pdf'),
  ('application-documents',current_setting('qa.adsc.store')||'/'||current_setting('qa.adsc.staff_app')||'/staff-delete.pdf'),
  ('application-documents',current_setting('qa.adsc.store')||'/'||current_setting('qa.adsc.seller_app')||'/seller-read.pdf'),
  ('application-documents',current_setting('qa.adsc.store')||'/'||current_setting('qa.adsc.seller_app')||'/seller-delete.pdf');

do $$declare v_delete_policy text; begin
  select qual into v_delete_policy from pg_policies
  where schemaname='storage' and tablename='objects' and policyname='application_documents_storage_delete';
  if v_delete_policy is null
    or position('unit_can' in v_delete_policy)=0
    or position('unit_application_open' in v_delete_policy)=0
    or position('application_document_registered' in v_delete_policy)=0 then
    raise exception 'Storage API delete policy must require vender, an open application and an unregistered document';
  end if;
end$$;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.adsc.staff'),'role','authenticated','aal','aal2')::text,true);
select set_config('request.headers','{}',true);
set local role authenticated;
do $$declare denied boolean:=false; begin
  if (select private.unit_can(current_setting('qa.adsc.store'),'vender')) then raise exception 'staff fixture unexpectedly has vender'; end if;
  if not (select private.unit_application_open(current_setting('qa.adsc.store'),current_setting('qa.adsc.staff_app'))) then raise exception 'staff fixture application must be open'; end if;
  if exists(select 1 from storage.objects where bucket_id='application-documents' and name=current_setting('qa.adsc.store')||'/'||current_setting('qa.adsc.staff_app')||'/staff-read.pdf') then
    raise exception 'staff without vender cannot read an open application upload';
  end if;
  begin
    insert into storage.objects(bucket_id,name) values('application-documents',current_setting('qa.adsc.store')||'/'||current_setting('qa.adsc.staff_app')||'/staff-insert.pdf');
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'staff without vender cannot insert an open application upload'; end if;
end$$;
reset role;
do $$begin
  if not exists(select 1 from storage.objects where bucket_id='application-documents' and name=current_setting('qa.adsc.store')||'/'||current_setting('qa.adsc.staff_app')||'/staff-delete.pdf') then
    raise exception 'staff without vender cannot delete an open application upload';
  end if;
end$$;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.adsc.seller'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$begin
  if not (select private.unit_can(current_setting('qa.adsc.store'),'vender')) then raise exception 'seller fixture must have vender'; end if;
  if not (select private.unit_application_open(current_setting('qa.adsc.store'),current_setting('qa.adsc.seller_app'))) then raise exception 'seller fixture application must be open'; end if;
  if not exists(select 1 from storage.objects where bucket_id='application-documents' and name=current_setting('qa.adsc.store')||'/'||current_setting('qa.adsc.seller_app')||'/seller-read.pdf') then
    raise exception 'seller can read own open application upload';
  end if;
  insert into storage.objects(bucket_id,name) values('application-documents',current_setting('qa.adsc.store')||'/'||current_setting('qa.adsc.seller_app')||'/seller-insert.pdf');
end$$;
reset role;
do $$begin
  if not exists(select 1 from storage.objects where bucket_id='application-documents' and name=current_setting('qa.adsc.store')||'/'||current_setting('qa.adsc.seller_app')||'/seller-insert.pdf') then
    raise exception 'seller can insert own open application upload';
  end if;
  if not exists(select 1 from storage.objects where bucket_id='application-documents' and name=current_setting('qa.adsc.store')||'/'||current_setting('qa.adsc.seller_app')||'/seller-delete.pdf') then
    raise exception 'Storage API delete fixture was not retained for policy verification';
  end if;
end$$;
