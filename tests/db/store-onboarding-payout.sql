do $$
declare
  v_owner uuid:=gen_random_uuid(); v_staff uuid:=gen_random_uuid();
  v_matrix uuid:=gen_random_uuid(); v_branch uuid:=gen_random_uuid(); v_legacy uuid:=gen_random_uuid();
  v_customer uuid:=gen_random_uuid(); v_legacy_customer uuid:=gen_random_uuid();
  v_application uuid:=gen_random_uuid(); v_legacy_application uuid:=gen_random_uuid();
  v_sale uuid:=gen_random_uuid(); v_checklist jsonb; v_claims jsonb;
begin
  insert into auth.users(id,email) values(v_owner,v_owner||'@example.invalid'),(v_staff,v_staff||'@example.invalid');
  insert into public.stores(id,name,slug,person_type,cnpj,payout_method,payout_destination,payout_pix_key_type)
  values(v_matrix,'Matriz QA',v_matrix::text,'pj','11222333000181','pix','11222333000181','CNPJ'),
    (v_legacy,'Loja anterior QA',v_legacy::text,'pj',null,null,null,null);
  insert into public.stores(id,name,slug,parent_store_id,person_type,cnpj,payout_method,payout_destination,payout_pix_key_type)
  values(v_branch,'Filial QA',v_branch::text,v_matrix,'pj','11444777000161','pix','11444777000161','CNPJ');
  insert into public.user_memberships(user_id,store_id,role) values(v_owner,v_branch,'store_admin'),(v_staff,v_branch,'store_staff');
  insert into public.store_terms_pilot(store_id,enabled) values(v_branch,true);
  insert into public.store_onboarding(store_id,items,notes)
  values(v_branch,'{"contrato":true,"documentos":true,"dados_bancarios":true,"treinamento":false}','Observação privada QA.');
  insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
  values(v_customer,v_branch,'Cliente QA','19100000146','','',v_owner),(v_legacy_customer,v_legacy,'Cliente anterior QA','52998224725','','',v_owner);
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,
    proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(v_application,gen_random_uuid(),v_branch,v_customer,10000,1,10000,current_date,v_owner,now()),
    (v_legacy_application,gen_random_uuid(),v_legacy,v_legacy_customer,10000,1,10000,current_date,v_owner,now());
  v_claims:=jsonb_build_object('role','authenticated','aal','aal2','sub',v_owner);
  perform set_config('request.jwt.claims',v_claims::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_branch)::text,true);
  set local role authenticated;
  v_checklist:=public.store_onboarding_status();
  if v_checklist->>'payout_status' is distinct from 'unverified' or v_checklist->>'documentos' is distinct from 'true'
    or v_checklist->>'contrato' is distinct from 'false'
    or v_checklist ? 'notes' or v_checklist::text like '%11444777000161%'
    or not public.store_payout_verification_required() then raise exception 'the checklist leaked private data or accepted a stale/ineligible destination'; end if;
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_legacy)::text,true);
  if public.store_onboarding_status() is not null then raise exception 'the checklist crossed active units'; end if;
  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{sub}',to_jsonb(v_staff::text))::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_branch)::text,true);
  if public.store_onboarding_status() is not null or not public.store_payout_verification_required() then
    raise exception 'staff could inspect the checklist or could not see the sales restriction';
  end if;
  reset role;
  begin
    insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
    values(v_sale,v_branch,v_application,10000,0,1,10000,10000,v_owner);
    raise exception 'a pilot store sold without a verified receiving account';
  exception when sqlstate 'P0D02' then null; end;
  update public.stores set payout_destination='11222333000181' where id=v_branch;
  insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
  values(v_sale,v_branch,v_application,10000,0,1,10000,10000,v_owner),
    (gen_random_uuid(),v_legacy,v_legacy_application,10000,0,1,10000,10000,v_owner);
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  if public.store_payout_verification_required() or public.store_onboarding_status()->>'payout_status' is distinct from 'verified' then
    raise exception 'verified head office destination did not unlock its branch';
  end if;
  reset role;
  if (select count(*) from public.sales where store_id in (v_branch,v_legacy))<>2 then
    raise exception 'eligible and legacy stores could not record ordinary sales';
  end if;
end;
$$;
