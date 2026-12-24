do $$
declare
  v_analyst uuid:=gen_random_uuid();
  v_admin uuid:=gen_random_uuid();
  v_admin_two uuid:=gen_random_uuid();
  v_finance uuid:=gen_random_uuid();
  v_store_a uuid:=gen_random_uuid();
  v_store_b uuid:=gen_random_uuid();
  v_customer_a uuid:=gen_random_uuid();
  v_customer_b uuid:=gen_random_uuid();
  v_cpf text:='19100000272';
  v_active uuid:=gen_random_uuid();
  v_reserved uuid:=gen_random_uuid();
  v_new uuid:=gen_random_uuid();
  v_sale uuid:=gen_random_uuid();
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_result text;
  v_claims jsonb;
begin
  insert into auth.users(id,email) values(v_analyst,v_analyst||'@example.invalid'),(v_admin,v_admin||'@example.invalid'),(v_admin_two,v_admin_two||'@example.invalid'),(v_finance,v_finance||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_analyst,'operator','analyst'),(v_admin,'operator','admin'),(v_admin_two,'operator','admin'),(v_finance,'operator','finance');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at) values(gen_random_uuid(),v_admin,'verified','totp',now(),now());
  insert into public.stores(id,slug,name) values
    (v_store_a,'credito-qa-'||v_store_a,'Loja A QA'),(v_store_b,'credito-qa-'||v_store_b,'Loja B QA');
  insert into public.customers(id,store_id,created_by,cpf,full_name,phone,email) values
    (v_customer_a,v_store_a,v_analyst,v_cpf,'Cliente QA','11900000000',''),
    (v_customer_b,v_store_b,v_analyst,v_cpf,'Cliente QA','11900000000','');
  insert into public.applications(id,request_key,store_id,customer_id,created_by,consent_at,status,
    proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on)
  values
    (v_active,gen_random_uuid(),v_store_a,v_customer_a,v_analyst,now(),'approved',10000,0,2,6000,v_today+30),
    (v_reserved,gen_random_uuid(),v_store_a,v_customer_a,v_analyst,now(),'submitted',2000,0,1,2000,v_today+30),
    (v_new,gen_random_uuid(),v_store_b,v_customer_b,v_analyst,now(),'submitted',10000,2000,2,4000,v_today+30);
  perform private.apply_decision(v_reserved,'approved',null,2000,0,1,0,v_today+7,v_analyst,false);

  insert into public.sales(id,store_id,application_id,created_by,sale_amount_cents,entry_cents,
    installment_count,installment_cents,total_installments_cents,commission_rate_bps,commission_cents)
  values(v_sale,v_store_a,v_active,v_analyst,10000,0,2,6000,12000,500,500);
  insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status,paid_at,paid_amount_cents)
  values(v_store_a,v_sale,1,v_today+30,6000,'paid',now(),6000),
    (v_store_a,v_sale,2,v_today+60,6000,'scheduled',null,null);
  set constraints sales_create_contract,sales_zz_require_contract immediate;
  insert into public.cpf_credit_limits(cpf,limit_cents,reason,set_by) values(v_cpf,14000,'Limite QA',v_analyst);

  insert into public.application_documents(store_id,application_id,document_type,file_name,mime_type,file_size_bytes,object_path,statement_month,uploaded_by)
  select v_store_b,v_new,doc,tipo,'application/pdf',100,v_store_b||'/'||v_new||'/'||tipo,mes,v_analyst
  from (values
    ('identity','identity.pdf',null::date),('address','address.pdf',null::date),('payslip','income.pdf',null::date),
    ('bank_statement','month1.pdf',(date_trunc('month',now())-interval '1 month')::date),
    ('bank_statement','month2.pdf',(date_trunc('month',now())-interval '2 months')::date),
    ('bank_statement','month3.pdf',(date_trunc('month',now())-interval '3 months')::date)
  ) docs(doc,tipo,mes);
  insert into public.application_ai_reviews(application_id,store_id,recommendation,summary,model,documents_ok,documents_read_complete)
  values(v_new,v_store_b,'approve','Evidências sintéticas QA','qa',true,true);
  update public.platform_settings set auto_approve_enabled=true,auto_approve_max_cents=1000000,auto_approve_min_paid=1 where singleton;

  -- Payment capacity: without a complete analysis, or when the installment does not fit 30% of the surplus, it waits.
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if public.auto_approve_application(v_new) is distinct from 'capacidade' then raise exception 'approved without capacity analysis'; end if;
  perform public.save_capacity_snapshot(v_new,'qa','ready','{}',200000,199000,1000,300,'{}');
  if public.auto_approve_application(v_new) is distinct from 'capacidade' then raise exception 'approved an installment above the capacity'; end if;
  perform public.save_capacity_snapshot(v_new,'qa','partial','{}',2000000,0,2000000,600000,'{}');
  if public.auto_approve_application(v_new) is distinct from 'capacidade' then raise exception 'approved with a partial capacity analysis'; end if;
  perform public.save_capacity_snapshot(v_new,'qa','ready','{}',2000000,0,2000000,600000,'{}');
  v_result:=public.auto_approve_application(v_new);
  reset role;
  if v_result is distinct from 'limite_cpf' or (select status from public.applications where id=v_new)<>'submitted' then
    raise exception 'automatic decision did not keep an over-limit proposal in the queue: %',v_result;
  end if;

  update public.cpf_credit_limits set limit_cents=16000 where cpf=v_cpf;
  v_claims:=jsonb_build_object('sub',v_admin,'role','authenticated','aal','aal2',
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now()))-301)));
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  begin
    perform public.set_store_credit_portfolio(v_store_b,7000);
    raise exception 'an old MFA claim changed the store ceiling';
  exception when invalid_authorization_specification then null; end;
  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))))::text,true);
  perform public.set_store_credit_portfolio(v_store_b,7000);
  reset role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_result:=public.auto_approve_application(v_new);
  reset role;
  if v_result is distinct from 'limite_loja' or (select status from public.applications where id=v_new)<>'submitted' then
    raise exception 'automatic decision did not respect the store portfolio ceiling: %',v_result;
  end if;
  update public.cpf_credit_limits set limit_cents=14000 where cpf=v_cpf;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_analyst,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  begin
    perform public.set_store_credit_portfolio(v_store_b,null);
    raise exception 'a credit analyst changed the store ceiling';
  exception when insufficient_privilege then null; end;
  begin
    perform public.review_application(v_new,'approved',null,10000,2000,2,0,v_today+7,'{}');
    raise exception 'a manual over-limit decision did not require a justification';
  exception when sqlstate 'P0L01' then null; end;
  perform public.review_application(v_new,'approved','Exceção revisada no caso QA.',10000,2000,2,0,v_today+7,'{}');
  if (select open_cents from public.store_credit_portfolios(array[v_store_b])) is distinct from 8000 then
    raise exception 'store balance does not include the approved operation';
  end if;
  if public.operator_cpf_principal(v_cpf) is distinct from 15000 then
    raise exception 'CPF overview did not include the outstanding principal and both live reservations';
  end if;
  begin
    perform public.operator_cpf_principal('00000000000');
    raise exception 'CPF overview accepted an invalid document';
  exception when invalid_parameter_value then null; end;
  reset role;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_finance,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  begin
    perform public.operator_cpf_principal(v_cpf);
    raise exception 'a finance operator queried the credit exposure by document';
  exception when insufficient_privilege then null; end;
  reset role;
  if not exists(select from public.audit_events where application_id=v_new and event_type='application.approved'
    and details->'cpf_limit' @> '{"limit_cents":14000,"open_cents":7000,"new_cents":8000,"reason":"Exceção revisada no caso QA."}'::jsonb) then
    raise exception 'missing limit, open balance, new principal and justification in approval audit';
  end if;
end;
$$;
