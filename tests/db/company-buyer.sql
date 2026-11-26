do $$
declare
  v_operator uuid := gen_random_uuid();
  v_store uuid := gen_random_uuid();
  v_customer uuid := gen_random_uuid();
  v_application uuid;
  v_sale uuid;
  v_buyer jsonb := '{"cnpj":"12ABC34501DE35","legal_name":"Empresa Compradora QA Ltda","address":"Rua QA, 1, São Paulo/SP"}';
  v_denied boolean;
begin
  insert into auth.users(id,email) values (v_operator, v_operator || '@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values (v_operator,'operator','admin');
  insert into public.stores(id,name,slug,segment) values (v_store,'Pneus QA','pneus-qa-' || v_store,'pneus');
  insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
  values (v_customer,v_store,'Representante QA','19100000146','','',v_operator);

  insert into public.applications(store_id,customer_id,request_key,consent_at,created_by,
    proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,
    buyer_company,company_rep_verification)
  values(v_store,v_customer,gen_random_uuid(),now(),v_operator,100000,2,50000,current_date+15,
    v_buyer,'{"verified_by":"forjado"}') returning id into v_application;
  if exists(select 1 from public.applications where id=v_application and company_rep_verification is not null) then
    raise exception 'draft accepted client-supplied verification';
  end if;
  update public.applications set status='in_review',submitted_at=now() where id=v_application;
  v_denied := false;
  begin update public.applications set buyer_company=null where id=v_application;
  exception when object_not_in_prerequisite_state then v_denied:=true; end;
  if not v_denied then raise exception 'submitted company changed'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_operator,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  v_denied := false;
  begin perform public.review_application(v_application,'approved',null,100000,0,2,0,current_date+7,'{}'::text[]);
  exception when insufficient_privilege then v_denied:=true; end;
  if not v_denied then raise exception 'legacy approval skipped the company representative'; end if;
  v_denied := false;
  begin perform public.review_company_application(v_application,'approved',null,100000,0,2,0,current_date+7,'{}'::text[]);
  exception when invalid_parameter_value then v_denied:=true; end;
  if not v_denied then raise exception 'company approval accepted missing authority evidence'; end if;
  reset role;

  insert into public.application_documents(store_id,application_id,document_type,file_name,mime_type,file_size_bytes,object_path,uploaded_by)
  values(v_store,v_application,'other_income','representacao.pdf','application/pdf',100,v_store || '/' || v_application || '/representacao.pdf',v_operator);
  set local role authenticated;
  v_denied := false;
  begin perform public.review_company_application(v_application,'approved',null,100000,0,2,0,current_date+7,'{}'::text[]);
  exception when invalid_parameter_value then v_denied:=true; end;
  if not v_denied then raise exception 'company approval accepted a missing storage object'; end if;
  reset role;
  insert into storage.objects(bucket_id,name)
  values('application-documents', v_store || '/' || v_application || '/representacao.pdf');
  set local role authenticated;
  perform public.review_company_application(v_application,'approved',null,100000,0,2,0,current_date+7,'{}'::text[]);
  reset role;
  insert into public.sales(store_id,application_id,created_by,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents)
  values(v_store,v_application,v_operator,100000,0,2,50000,100000) returning id into v_sale;
  if (select buyer_company from public.sales where id=v_sale) is distinct from
    (v_buyer || '{"representative_name":"Representante QA","representative_cpf":"19100000146"}'::jsonb) then
    raise exception 'wrong immutable company debtor on sale';
  end if;
end $$;
